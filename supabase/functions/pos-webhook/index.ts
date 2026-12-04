// Edge Function: pos-webhook (public, unauthenticated)
//
// URL forms:
//   /functions/v1/pos-webhook/<connection_id>
//   /functions/v1/pos-webhook?connection_id=<connection_id>
//
// The request is verified by the provider, stored idempotently, acknowledged
// with 200 quickly, then processed asynchronously.

import { createServiceRoleClient } from "../_shared/service-role.ts";
import { getPosProvider } from "../_shared/pos/registry.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import type { PosConnection } from "../_shared/pos/types.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-loopqr-signature, x-pos-signature",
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
  if (connection.status !== "active") {
    return json({ error: "connection_disabled" }, 410);
  }

  const provider = getPosProvider(connection.provider);
  if (!provider) {
    console.error("Unknown POS provider:", connection.provider);
    return json({ error: "unknown_provider" }, 400);
  }

  const verified = await provider.verifyWebhook({
    rawBody,
    headers: req.headers,
    connection,
  });
  if (!verified) {
    // Never log the body: it can contain customer phone/email.
    console.warn("Rejected POS webhook signature", { connectionId });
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
    return json({ error: "invalid_event" }, 400);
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
    waitUntil(processPosEvent(db, stored.id, { siteUrl: Deno.env.get("SITE_URL") ?? "" }));
  }

  // Always acknowledge as soon as the event is safely stored.
  return json({ ok: true, duplicate: false, event_id: stored?.id ?? null });
});
