// Edge Function: pos-simulate (dashboard-authenticated, owners only)
//
// Actions:
//   connect    -> create/refresh the mock connection + webhook secret
//   disconnect -> mark the mock connection disconnected
//   simulate   -> insert a normalized event and run the exact POS pipeline
//
// Credentials are encrypted at rest and never returned to the browser. The
// webhook secret is generated per connection and only used server-side.

import { z } from "npm:zod@3.24.1";

import { createServiceRoleClient } from "../_shared/service-role.ts";
import { getAuthUserId } from "../_shared/member-auth.ts";
import { mockPosProvider } from "../_shared/pos/registry.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import { encryptSecret } from "../_shared/pos/crypto.ts";
import type { NormalizedPosEvent } from "../_shared/pos/types.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  action: z.enum(["connect", "disconnect", "simulate"]),
  business_id: z.string().uuid(),
  customer_id: z.string().uuid().optional(),
  type: z.enum(["purchase", "refund"]).optional(),
  amount_cents: z.number().int().min(0).max(100_000_000).optional(),
  reward_code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/)
    .optional()
    .nullable(),
  external_id: z.string().trim().min(1).max(200).optional(),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function isOwnerOrAdmin(
  // deno-lint-ignore no-explicit-any
  db: any,
  userId: string,
  businessId: string,
): Promise<boolean> {
  const { data: member } = await db
    .from("business_members")
    .select("role")
    .eq("user_id", userId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (member?.role === "owner") return true;

  const { data: profile } = await db
    .from("profiles")
    .select("is_platform_admin")
    .eq("id", userId)
    .maybeSingle();
  return profile?.is_platform_admin === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey =
    Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_ANON_PUBLIC_KEY") ??
    "";

  const userId = await getAuthUserId(req.headers.get("authorization"), supabaseUrl, anonKey);
  if (!userId) {
    return json({ error: "unauthorized" }, 401);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", message: parsed.error.issues[0]?.message }, 400);
  }
  const input = parsed.data;

  const db = createServiceRoleClient();
  if (!(await isOwnerOrAdmin(db, userId, input.business_id))) {
    return json({ error: "forbidden", message: "Only owners can manage POS connections." }, 403);
  }

  const { data: business } = await db
    .from("businesses")
    .select("id, slug, name, business_type")
    .eq("id", input.business_id)
    .maybeSingle();
  if (!business) {
    return json({ error: "business_not_found" }, 404);
  }

  const { data: existing } = await db
    .from("pos_connections")
    .select("id, status")
    .eq("business_id", business.id)
    .eq("provider", "mock")
    .maybeSingle();

  if (input.action === "connect") {
    const result = await mockPosProvider.connect(business, {});
    const credentialsEncrypted = await encryptSecret(JSON.stringify(result.credentials));
    const now = new Date().toISOString();

    let connectionId = existing?.id ?? "";
    if (connectionId) {
      const { error } = await db
        .from("pos_connections")
        .update({
          status: "active",
          external_account_id: result.externalAccountId,
          credentials_encrypted: credentialsEncrypted,
          webhook_secret: result.webhookSecret,
        })
        .eq("id", connectionId);
      if (error) {
        console.error("POS connect update failed:", error.message);
        return json({ error: "server_error" }, 500);
      }
    } else {
      connectionId = crypto.randomUUID();
      const { error } = await db.from("pos_connections").insert({
        id: connectionId,
        business_id: business.id,
        provider: "mock",
        status: "active",
        external_account_id: result.externalAccountId,
        credentials_encrypted: credentialsEncrypted,
        webhook_secret: result.webhookSecret,
        created_at: now,
      });
      if (error) {
        console.error("POS connect insert failed:", error.message);
        return json({ error: "server_error" }, 500);
      }
    }

    return json({
      connection: {
        id: connectionId,
        provider: "mock",
        status: "active",
        external_account_id: result.externalAccountId,
        last_event_at: null,
      },
      webhook_url: `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/pos-webhook/${connectionId}`,
    });
  }

  if (input.action === "disconnect") {
    if (existing?.id) {
      const { error } = await db
        .from("pos_connections")
        .update({ status: "disconnected" })
        .eq("id", existing.id);
      if (error) {
        console.error("POS disconnect failed:", error.message);
        return json({ error: "server_error" }, 500);
      }
    }
    return json({ ok: true });
  }

  // --- simulate -------------------------------------------------------------
  if (!existing?.id || existing.status !== "active") {
    return json({ error: "not_connected", message: "Connect the mock POS first." }, 409);
  }

  const amount = input.amount_cents;
  if (amount == null) {
    return json({ error: "invalid_input", message: "Enter an amount." }, 400);
  }
  if (!input.customer_id && !input.reward_code) {
    return json(
      { error: "invalid_input", message: "Choose a customer or enter a reward code." },
      400,
    );
  }

  let customer: { id: string; phone: string; email: string | null } | null = null;
  if (input.customer_id) {
    const { data } = await db
      .from("customers")
      .select("id, phone, email")
      .eq("business_id", business.id)
      .eq("id", input.customer_id)
      .maybeSingle();
    if (!data) {
      return json({ error: "customer_not_found" }, 404);
    }
    customer = data;
  }

  const event: NormalizedPosEvent = {
    external_id: input.external_id ?? `mock_${crypto.randomUUID()}`,
    type: input.type ?? "purchase",
    occurred_at: new Date().toISOString(),
    total_cents: amount,
    currency: "USD",
    customer_phone: customer?.phone,
    customer_email: customer?.email ?? undefined,
    reward_code: input.reward_code ?? undefined,
  };

  const { data: stored, error: insertError } = await db
    .from("pos_events")
    .insert({
      business_id: business.id,
      connection_id: existing.id,
      external_id: event.external_id,
      type: event.type,
      total_cents: event.total_cents,
      currency: event.currency,
      raw: event,
      status: "pending",
    })
    .select("id, external_id, type, total_cents, currency, status, created_at")
    .maybeSingle();

  if (insertError) {
    if (insertError.code === "23505") {
      return json({ ok: true, duplicate: true, message: "This event was already processed." });
    }
    console.error("POS simulate insert failed:", insertError.message);
    return json({ error: "server_error" }, 500);
  }

  const result = await processPosEvent(db, stored.id, {
    siteUrl: Deno.env.get("SITE_URL") ?? "",
  });

  return json({ ok: true, duplicate: false, event: stored, result });
});
