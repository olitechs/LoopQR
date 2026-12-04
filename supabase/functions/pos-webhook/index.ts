// Edge Function: pos-webhook (public, unauthenticated)
//
// URL forms:
//   /functions/v1/pos-webhook/<connection_id>
//   /functions/v1/pos-webhook?connection_id=<connection_id>
//
// The request is verified by the provider, rate limited, stored idempotently,
// acknowledged with 200 quickly, then processed asynchronously. Providers such
// as Square retry non-2xx responses, so irrelevant-but-valid events are
// acknowledged with 200 and ignored.

import { recordPosAudit } from "../_shared/pos/audit.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import {
  consumePosRateLimit,
  hashRateLimitKey,
} from "../_shared/pos/rate-limit.ts";
import { getPosProvider } from "../_shared/pos/registry.ts";
import type { PosConnection } from "../_shared/pos/types.ts";
import { createServiceRoleClient } from "../_shared/service-role.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "content-type, x-loopqr-signature, x-pos-signature, x-square-hmacsha256-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BODY_BYTES = 256 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function connectionIdFromRequest(req: Request): string {
  const url = new URL(req.url);
  const query = url.searchParams.get("connection_id")?.trim() ?? "";
  if (UUID.test(query)) return query;
  const parts = url.pathname.split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  return UUID.test(last) ? last : "";
}

function callerFingerprint(req: Request): string {
  const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  return forwarded || req.headers.get("cf-connecting-ip") || "unknown";
}

function waitUntil(promise: Promise<unknown>): void {
  const runtime = (globalThis as {
    EdgeRuntime?: { waitUntil?: (value: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) {
    runtime.waitUntil(promise);
    return;
  }
  // Local/dev fallback. The work still runs; errors are already logged.
  void promise.catch(() => undefined);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const connectionId = connectionIdFromRequest(req);
  if (!connectionId) {
    return json({ error: "missing_connection_id" }, 400);
  }

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const db = createServiceRoleClient();

  // Per-connection and per-caller abuse limits. The limiter fails open if the
  // Phase 7d migration has not been applied yet.
  const connectionLimit = await consumePosRateLimit(db, {
    scope: "pos_webhook_connection",
    key: connectionId,
    limit: 600,
    windowSeconds: 60,
  });
  if (!connectionLimit.allowed) {
    return json({ error: "rate_limited" }, 429);
  }
  const callerHash = await hashRateLimitKey(callerFingerprint(req));
  const callerLimit = await consumePosRateLimit(db, {
    scope: "pos_webhook_caller",
    key: callerHash,
    limit: 240,
    windowSeconds: 60,
  });
  if (!callerLimit.allowed) {
    return json({ error: "rate_limited" }, 429);
  }

  const { data: connection, error: connectionError } = await db
    .from("pos_connections")
    .select("*")
    .eq("id", connectionId)
    .maybeSingle<PosConnection>();

  if (connectionError) {
    console.error("POS connection read failed:", connectionError.message);
    return json({ error: "server_error" }, 500);
  }
  if (!connection) {
    return json({ error: "connection_not_found" }, 404);
  }
  if (connection.status === "disconnected") {
    return json({ error: "connection_disabled" }, 410);
  }

  // Phase 8: server-side feature gate. Valid signed events are still acked.
  const posGate = await assertEntitlement(db, connection.business_id, "pos");
  if (!posGate.allowed) {
    return json({ ok: true, ignored: true, feature_locked: true });
  }

  const provider = getPosProvider(connection.provider);
  if (!provider) {
    console.error("Unknown POS provider:", connection.provider);
    return json({ error: "unknown_provider" }, 400);
  }

  const verified = await provider.verifyWebhook({
    rawBody,
    headers: req.headers,
    url: req.url,
    connection,
  });
  if (!verified) {
    // Never log the body: it can contain customer phone/email.
    console.warn("Rejected POS webhook signature", { connectionId });
    await recordPosAudit(db, {
      businessId: connection.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action: "webhook_signature_rejected",
      actorType: "webhook",
      detail: { caller_hash: callerHash.slice(0, 16) },
    });
    return json({ error: "invalid_signature" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const event = provider.parseEvent(payload, connection);
  if (!event) {
    // Valid signature, but not a completed purchase/refund (for example an
    // APPROVED payment). Acknowledge so the provider stops retrying.
    await recordPosAudit(db, {
      businessId: connection.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action: "webhook_event_ignored",
      actorType: "webhook",
      detail: {
        provider_event_type:
          payload && typeof payload === "object"
            ? String((payload as { type?: unknown }).type ?? "unknown").slice(0, 80)
            : "unknown",
      },
    });
    return json({ ok: true, ignored: true });
  }

  const { data: stored, error: insertError } = await db
    .from("pos_events")
    .insert({
      business_id: connection.business_id,
      connection_id: connection.id,
      external_id: event.external_id,
      type: event.type,
      total_cents: event.total_cents,
      currency: event.currency,
      location_id: event.location_id ?? connection.location_id ?? null,
      provider_event_type: event.provider_event_type ?? null,
      raw: event,
      status: "pending",
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (insertError) {
    if (insertError.code === "23505") {
      return json({ ok: true, duplicate: true });
    }
    console.error("POS event insert failed:", insertError.message);
    return json({ error: "server_error" }, 500);
  }

  if (stored) {
    waitUntil(
      processPosEvent(db, stored.id, { siteUrl: Deno.env.get("SITE_URL") ?? "" }),
    );
  }

  // Always acknowledge as soon as the event is safely stored.
  return json({ ok: true, duplicate: false, event_id: stored?.id ?? null });
});
