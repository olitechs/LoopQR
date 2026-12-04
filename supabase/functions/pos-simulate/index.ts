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
import { recordPosAudit } from "../_shared/pos/audit.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import { currentKeyVersion, encryptSecret } from "../_shared/pos/crypto.ts";
import { isOwnerOrAdmin } from "../_shared/pos/owner.ts";
import { mockPosProvider } from "../_shared/pos/registry.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import type { NormalizedPosEvent } from "../_shared/pos/types.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  action: z.enum(["connect", "disconnect", "simulate", "update_settings"]),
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
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  location_id: z.string().trim().min(1).max(200).optional().nullable(),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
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
  // Phase 8: server-side feature gate (POS available on Growth+).
  const posGate = await assertEntitlement(db, input.business_id, "pos");
  if (!posGate.allowed) {
    return json({ error: "feature_locked", message: posGate.locked_label ?? "Available on Growth" }, 403);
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
    .select("*")
    .eq("business_id", business.id)
    .eq("provider", "mock")
    .maybeSingle();

  if (input.action === "connect") {
    if (!mockPosProvider.connect) {
      return json({ error: "not_supported" }, 500);
    }
    const result = await mockPosProvider.connect(business, {});
    const credentialsEncrypted = await encryptSecret(JSON.stringify(result.credentials));
    const version = currentKeyVersion();
    const now = new Date().toISOString();
    const connectionId = existing?.id ?? crypto.randomUUID();
    const webhookUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/pos-webhook/${connectionId}`;
    const row = {
      business_id: business.id,
      provider: "mock",
      status: "active",
      external_account_id: result.externalAccountId,
      credentials_encrypted: credentialsEncrypted,
      credential_key_version: version,
      webhook_secret: result.webhookSecret,
      currency: result.currency ?? "USD",
      location_id: result.locationId ?? "mock_main",
      locations: result.locations ?? [],
      webhook_url: webhookUrl,
      external_webhook_id: null,
      last_error: null,
      last_error_at: null,
      consecutive_failures: 0,
    };

    const { error } = existing
      ? await db.from("pos_connections").update(row).eq("id", connectionId)
      : await db.from("pos_connections").insert({
          id: connectionId,
          ...row,
          created_at: now,
        });
    if (error) {
      console.error("POS connect write failed:", error.message);
      return json({ error: "server_error" }, 500);
    }

    await recordPosAudit(db, {
      businessId: business.id,
      connectionId,
      provider: "mock",
      action: "connection_connected",
      actorType: "owner",
      actorId: userId,
      detail: { currency: row.currency, location_id: row.location_id },
    });

    return json({
      connection: {
        id: connectionId,
        provider: "mock",
        status: "active",
        external_account_id: result.externalAccountId,
        currency: row.currency,
        location_id: row.location_id,
        locations: row.locations,
        last_event_at: null,
      },
      webhook_url: webhookUrl,
    });
  }

  if (input.action === "disconnect") {
    if (existing?.id) {
      const { error } = await db
        .from("pos_connections")
        .update({
          status: "disconnected",
          credentials_encrypted: null,
          webhook_secret: null,
          external_webhook_id: null,
          webhook_url: null,
          last_error: null,
          last_error_at: null,
          consecutive_failures: 0,
        })
        .eq("id", existing.id);
      if (error) {
        console.error("POS disconnect failed:", error.message);
        return json({ error: "server_error" }, 500);
      }
      await recordPosAudit(db, {
        businessId: business.id,
        connectionId: existing.id,
        provider: "mock",
        action: "connection_disconnected",
        actorType: "owner",
        actorId: userId,
      });
    }
    return json({ ok: true });
  }

  if (input.action === "update_settings") {
    if (!existing?.id) {
      return json({ error: "not_connected", message: "Connect the mock POS first." }, 409);
    }
    const locations = Array.isArray(existing.locations) ? existing.locations : [];
    const locationId = input.location_id ?? existing.location_id ?? "mock_main";
    const location = locations.find(
      (item: { id?: string }) => item.id === locationId,
    );
    if (input.location_id && locations.length > 0 && !location) {
      return json({ error: "location_not_found" }, 400);
    }
    const currency =
      input.currency ?? location?.currency ?? existing.currency ?? "USD";
    const { error } = await db
      .from("pos_connections")
      .update({ location_id: locationId, currency })
      .eq("id", existing.id);
    if (error) {
      console.error("POS settings update failed:", error.message);
      return json({ error: "server_error" }, 500);
    }
    await recordPosAudit(db, {
      businessId: business.id,
      connectionId: existing.id,
      provider: "mock",
      action: "connection_settings_updated",
      actorType: "owner",
      actorId: userId,
      detail: { location_id: locationId, currency },
    });
    return json({ ok: true, location_id: locationId, currency });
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
    currency: input.currency ?? existing.currency ?? "USD",
    customer_phone: customer?.phone,
    customer_email: customer?.email ?? undefined,
    reward_code: input.reward_code ?? undefined,
    location_id: input.location_id ?? existing.location_id ?? "mock_main",
    provider_event_type: "mock.simulated",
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
      location_id: event.location_id ?? null,
      provider_event_type: event.provider_event_type ?? null,
      raw: event,
      status: "pending",
    })
    .select("id, external_id, type, total_cents, currency, location_id, status, created_at")
    .maybeSingle();

  if (insertError) {
    if (insertError.code === "23505") {
      return json({ ok: true, duplicate: true, message: "This event was already processed." });
    }
    console.error("POS simulate insert failed:", insertError.message);
    return json({ error: "server_error" }, 500);
  }
  if (!stored) {
    return json({ error: "server_error" }, 500);
  }

  const result = await processPosEvent(db, stored.id, {
    siteUrl: Deno.env.get("SITE_URL") ?? "",
  });

  return json({ ok: true, duplicate: false, event: stored, result });
});
