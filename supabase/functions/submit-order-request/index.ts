// Edge Function: submit-order-request
// Creates an order_request (NO payment, NO checkout). Validates with zod,
// honeypot, rate limit; verifies items belong to the business and are
// available; computes totals server-side from the database; never trusts
// client prices. Notifies the owner through MessagingProvider.

import { z } from "https://esm.sh/zod@3.24.1";
import { createServiceRoleClient } from "../_shared/service-role.ts";
import { messagingProvider } from "../_shared/messaging.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const itemSchema = z.object({
  item_id: z.string().uuid(),
  name: z.string().min(1).max(200).optional(),
  qty: z.number().int().min(1).max(99),
});

const schema = z.object({
  business_slug: z.string().min(1).max(120),
  business_id: z.string().uuid().optional(),
  session_id: z.string().max(100).optional(),
  customer_token: z.string().max(200).optional(),
  items: z.array(itemSchema).min(1).max(50),
  note: z.string().max(1000).optional().nullable(),
  // honeypot: real users leave empty
  honeypot: z.string().max(0).optional().default(""),
});

const RATE_LIMIT = 5; // per hour per IP

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const db = createServiceRoleClient();

  // rate limit 5/hour/IP
  const ip = clientIp(req);
  if (!(await checkRate(db, `order:${await hashKey(ip)}`, RATE_LIMIT, 60 * 60_000))) {
    return json({ error: "rate_limited", message: "Too many requests. Please try again shortly." }, 429);
  }

  let parsed;
  try {
    parsed = schema.parse(await req.json());
  } catch {
    return json({ error: "invalid_input", message: "Please check your order." }, 400);
  }

  // honeypot: silently accept without writing
  if (parsed.honeypot && parsed.honeypot.length > 0) {
    return json({ ok: true, honeypot: true });
  }

  // resolve business
  const { data: business } = await db
    .from("businesses")
    .select("id, name, slug, business_type")
    .eq("slug", parsed.business_slug)
    .limit(1)
    .maybeSingle();
  if (!business) {
    return json({ error: "business_not_found" }, 404);
  }

  // verify items belong to this business + are available; compute totals from DB
  const itemIds = parsed.items.map((i) => i.item_id);
  const { data: dbItems } = await db
    .from("catalog_items")
    .select("id, name, price_cents, currency, available")
    .eq("business_id", business.id)
    .in("id", itemIds);

  const byId = new Map((dbItems ?? []).map((row) => [row.id, row]));
  const lineItems = [];
  let totalCents = 0;
  let currency = "USD";

  for (const requested of parsed.items) {
    const row = byId.get(requested.item_id);
    if (!row || row.available === false) {
      return json({ error: "item_unavailable", message: "An item is no longer available.", item_id: requested.item_id }, 400);
    }
    const qty = requested.qty;
    const priceCents = typeof row.price_cents === "number" ? row.price_cents : 0;
    currency = row.currency ?? currency;
    totalCents += priceCents * qty;
    lineItems.push({
      item_id: row.id,
      name: row.name,
      qty,
      price_cents: typeof row.price_cents === "number" ? row.price_cents : null,
    });
  }

  const customerId = await resolveCustomerId(db, business.id, parsed.customer_token);

  const { data: created, error } = await db
    .from("order_requests")
    .insert({
      business_id: business.id,
      customer_id: customerId,
      session_id: parsed.session_id ?? null,
      items: lineItems,
      note: parsed.note ?? null,
      status: "new",
      created_at: new Date().toISOString(),
    })
    .select("id, created_at")
    .single();

  if (error) {
    return json({ error: "create_failed", message: "Couldn't send your order. Please try again." }, 500);
  }

  // Notify owner through MessagingProvider (best-effort).
  await notifyOwner(db, business, `New order request #${created.id}: ${lineItems.map((i) => `${i.qty}x ${i.name}`).join(", ")}`);

  return json({
    ok: true,
    id: created.id,
    // server-calculated totals (not from client)
    total_cents: totalCents,
    currency,
    items: lineItems,
    confirmation: "Show this to our team.",
  });
});

async function notifyOwner(db: any, business: any, text: string): Promise<void> {
  try {
    const { data: settings } = await db.from("businesses").select("owner_email").eq("id", business.id).maybeSingle();
    const ownerEmail = settings?.owner_email;
    if (ownerEmail) {
      await messagingProvider.sendEmail(ownerEmail, `New order request for ${business.name ?? "your business"}`, text);
    }
  } catch { /* notification is best-effort */ }
}
async function resolveCustomerId(
  // deno-lint-ignore no-explicit-any
  db: any,
  businessId: string,
  customerToken: string | undefined,
): Promise<string | null> {
  if (!customerToken) {
    return null;
  }
  // customer_token maps to a customer via a secure lookup; do not trust client ids.
  try {
    const { data } = await db
      .from("customers")
      .select("id")
      .eq("business_id", businessId)
      .eq("phone", customerToken)
      .limit(1)
      .maybeSingle();
    return data?.id ?? null;
  } catch {
    return null;
  }
}

async function checkRate(
  // deno-lint-ignore no-explicit-any
  db: any,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  try {
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count } = await db.from("function_rate_attempts").select("*", { count: "exact", head: true }).eq("scope", scope).gte("created_at", since);
    if (typeof count === "number" && count >= limit) {
      return false;
    }
    await db.from("function_rate_attempts").insert({ scope, key_hash: scope, success: true, created_at: new Date().toISOString() });
  } catch {
    return true;
  }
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
