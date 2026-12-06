// Edge Function: submit-booking-request
// Service-business booking request. Validates with zod, honeypot, rate
// limit 5/hour/IP; verifies item belongs to business; creates
// booking_request (no payment); notifies owner via MessagingProvider.

import { z } from "https://esm.sh/zod@3.24.1";
import { createServiceRoleClient } from "../_shared/service-role.ts";
import { messagingProvider } from "../_shared/messaging.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const schema = z.object({
  business_slug: z.string().min(1).max(120),
  session_id: z.string().max(100).optional(),
  customer_token: z.string().max(200).optional(),
  item_id: z.string().uuid().optional().nullable(),
  preferred_time: z.string().max(200).optional().nullable(),
  contact_name: z.string().min(1).max(200),
  contact_phone: z.string().max(40).optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
  honeypot: z.string().max(0).optional().default(""),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const db = createServiceRoleClient();
  const ip = clientIp(req);
  if (!(await checkRate(db, `booking:${await hashKey(ip)}`, 5, 60 * 60_000))) {
    return json({ error: "rate_limited", message: "Too many requests. Please try again shortly." }, 429);
  }

  let parsed;
  try {
    parsed = schema.parse(await req.json());
  } catch {
    return json({ error: "invalid_input", message: "Please check your details." }, 400);
  }

  if (parsed.honeypot && parsed.honeypot.length > 0) {
    return json({ ok: true, honeypot: true });
  }

  const { data: business } = await db.from("businesses").select("id, name, slug").eq("slug", parsed.business_slug).limit(1).maybeSingle();
  if (!business) return json({ error: "business_not_found" }, 404);

  // verify item belongs to this business (if provided)
  let itemId: string | null = parsed.item_id ?? null;
  if (itemId) {
    const { data: item } = await db.from("catalog_items").select("id").eq("business_id", business.id).eq("id", itemId).maybeSingle();
    if (!item) {
      return json({ error: "item_not_found", message: "That service isn't available." }, 400);
    }
  }

  // Resolve the guest from their dashboard token when provided, so the
  // reservation shows up in their app and status notifications reach them.
  let customerId: string | null = null;
  if (parsed.customer_token) {
    try {
      const { data: customer } = await db
        .from("customers")
        .select("id")
        .eq("business_id", business.id)
        .eq("dashboard_token", parsed.customer_token)
        .limit(1)
        .maybeSingle();
      customerId = customer?.id ?? null;
    } catch { /* anonymous booking still allowed */ }
  }

  const { data: created, error } = await db
    .from("booking_requests")
    .insert({
      business_id: business.id,
      customer_id: customerId,
      item_id: itemId,
      preferred_time: parsed.preferred_time ?? null,
      contact_name: parsed.contact_name,
      contact_phone: parsed.contact_phone ?? null,
      note: parsed.note ?? null,
      status: "new",
      created_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) return json({ error: "create_failed", message: "Couldn't send your request. Please try again." }, 500);

  // notify owner through MessagingProvider (best-effort)
  try {
    const { data: settings } = await db.from("businesses").select("owner_email").eq("id", business.id).maybeSingle();
    if (settings?.owner_email) {
      await messagingProvider.sendEmail(settings.owner_email, `New booking request for ${business.name ?? "your business"}`, `${parsed.contact_name}${parsed.contact_phone ? " " + parsed.contact_phone : ""}${parsed.preferred_time ? " · " + parsed.preferred_time : ""}${parsed.note ? " · " + parsed.note : ""}`);
    }
  } catch { /* best-effort */ }

  return json({ ok: true, id: created.id, status: "new", message: "We will contact you to confirm." });
});

async function checkRate(db: any, scope: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count } = await db.from("function_rate_attempts").select("*", { count: "exact", head: true }).eq("scope", scope).gte("created_at", since);
    if (typeof count === "number" && count >= limit) return false;
    await db.from("function_rate_attempts").insert({ scope, key_hash: scope, success: true, created_at: new Date().toISOString() });
  } catch { return true; }
  return true;
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "unknown";
}

async function hashKey(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
