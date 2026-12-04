// Edge Function: pos-reconcile (owner/admin or cron)
//
// POST { business_id?, connection_id?, provider?, since?, until?, max_days? }
//
// Pulls missed payments/refunds from the provider's list API and feeds them
// through the same idempotent event pipeline as live webhooks. Runs are recorded
// in pos_backfill_runs and the connection's backfill cursor advances on success.

import { z } from "npm:zod@3.24.1";

import { getAuthUserId } from "../_shared/member-auth.ts";
import { recordPosAudit } from "../_shared/pos/audit.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import {
  constantTimeEqual,
  currentKeyVersion,
  decryptSecret,
  encryptSecret,
} from "../_shared/pos/crypto.ts";
import { isOwnerOrAdmin } from "../_shared/pos/owner.ts";
import {
  consumePosRateLimit,
  hashRateLimitKey,
} from "../_shared/pos/rate-limit.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import { getPosProvider } from "../_shared/pos/registry.ts";
import type { NormalizedPosEvent, PosConnection } from "../_shared/pos/types.ts";
import {
  createServiceRoleClient,
  supabaseAnonKey,
  supabaseUrl,
} from "../_shared/service-role.ts";

// deno-lint-ignore no-explicit-any
type DB = any;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-loopqr-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  business_id: z.string().uuid().optional(),
  connection_id: z.string().uuid().optional(),
  provider: z.enum(["square"]).optional(),
  since: z.string().datetime().optional(),
  until: z.string().datetime().optional(),
  max_days: z.number().int().min(1).max(31).optional(),
});

const DAY_MS = 24 * 60 * 60 * 1000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function cronAuthorized(req: Request): boolean {
  const expected = Deno.env.get("POS_CRON_SECRET")?.trim() ?? "";
  if (expected.length < 16) return false;
  const provided = req.headers.get("x-loopqr-cron-secret")?.trim() ?? "";
  return constantTimeEqual(provided, expected);
}

async function decryptCredentials(
  connection: PosConnection,
): Promise<Record<string, unknown> | null> {
  if (!connection.credentials_encrypted) return null;
  try {
    return JSON.parse(
      await decryptSecret(connection.credentials_encrypted),
    ) as Record<string, unknown>;
  } catch (error) {
    console.error(
      "POS credential decrypt failed:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

// Refresh short-lived provider tokens before listing reconciliation events,
// persisting re-encrypted credentials when the provider rotates them.
async function refreshCredentials(
  db: DB,
  provider: { refresh?: (c: PosConnection, creds: Record<string, unknown>) => Promise<Record<string, unknown> | null> },
  connection: PosConnection,
  credentials: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!provider.refresh) return credentials;
  try {
    const refreshed = await provider.refresh(connection, credentials);
    if (!refreshed) return credentials;
    const encrypted = await encryptSecret(JSON.stringify(refreshed));
    const version = currentKeyVersion();
    await db
      .from("pos_connections")
      .update({ credentials_encrypted: encrypted, credential_key_version: version })
      .eq("id", connection.id);
    connection.credentials_encrypted = encrypted;
    connection.credential_key_version = version;
    return refreshed;
  } catch (error) {
    console.error(
      "POS credential refresh failed:",
      error instanceof Error ? error.message : error,
    );
    return credentials;
  }
}

async function insertEvent(
  db: DB,
  connection: PosConnection,
  event: NormalizedPosEvent,
): Promise<string | null> {
  const { data, error } = await db
    .from("pos_events")
    .insert({
      business_id: connection.business_id,
      connection_id: connection.id,
      external_id: event.external_id,
      type: event.type,
      total_cents: event.total_cents,
      currency: event.currency,
      location_id: event.location_id ?? connection.location_id ?? null,
      provider_event_type: event.provider_event_type ?? "reconcile",
      raw: event,
      status: "pending",
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (error) {
    if (error.code === "23505") return null;
    throw new Error(`event_insert_failed: ${error.message}`);
  }
  return data?.id ?? null;
}

async function reconcileConnection(
  db: DB,
  connection: PosConnection,
  options: { since?: string; until?: string; maxDays: number },
) {
  const provider = getPosProvider(connection.provider);
  // Phase 8: server-side feature gate.
  const posGate = await assertEntitlement(db, connection.business_id, "pos");
  if (!posGate.allowed) {
    return { connection_id: connection.id, status: "skipped", reason: "feature_locked", message: posGate.locked_label ?? "Available on Growth" };
  }
  if (!provider?.reconcile) {
    return {
      connection_id: connection.id,
      status: "skipped",
      reason: "provider_does_not_support_reconcile",
    };
  }

  const decrypted = await decryptCredentials(connection);
  if (!decrypted) {
    return {
      connection_id: connection.id,
      status: "failed",
      error: "credentials_unavailable",
    };
  }
  const credentials = await refreshCredentials(db, provider, connection, decrypted);

  const until = options.until ?? new Date().toISOString();
  const untilMs = Date.parse(until);
  const fallbackSince = new Date(untilMs - options.maxDays * DAY_MS).toISOString();
  const since =
    options.since ??
    connection.backfill_cursor ??
    connection.last_event_at ??
    fallbackSince;
  if (Date.parse(since) >= untilMs) {
    return { connection_id: connection.id, status: "skipped", reason: "cursor_current" };
  }

  const { data: run, error: runError } = await db
    .from("pos_backfill_runs")
    .insert({
      business_id: connection.business_id,
      connection_id: connection.id,
      status: "running",
      since,
      until,
    })
    .select("id")
    .maybeSingle<{ id: string }>();
  if (runError) throw new Error(`backfill_run_insert_failed: ${runError.message}`);

  try {
    const events = await provider.reconcile(connection, credentials, {
      since,
      until,
      locationId: connection.location_id ?? null,
    });

    // Insert every event we can (dedupe via unique external_id). Process only
    // a bounded batch synchronously; the rest stay pending for the retry/cron
    // worker. Capping inserts keeps a runaway provider listing from exploding.
    const MAX_IMPORT = 5000;
    const PROCESS_BATCH = 50;
    let imported = 0;
    let processed = 0;
    let failed = 0;
    const inserted: Array<{ id: string; type: string }> = [];
    for (const event of events.slice(0, MAX_IMPORT)) {
      const eventId = await insertEvent(db, connection, event);
      if (!eventId) continue;
      imported += 1;
      inserted.push({ id: eventId, type: event.type });
    }
    // Apply purchases before refunds so refund-to-original-payment linkage can
    // find a matched customer on the original payment event.
    inserted.sort((a, b) => {
      if (a.type === b.type) return 0;
      return a.type === "purchase" ? -1 : 1;
    });
    for (const item of inserted.slice(0, PROCESS_BATCH)) {
      const result = await processPosEvent(db, item.id, {
        siteUrl: Deno.env.get("SITE_URL") ?? "",
      });
      if (result.status === "failed") failed += 1;
      else processed += 1;
    }
    const pending = Math.max(0, inserted.length - PROCESS_BATCH);

    const now = new Date().toISOString();
    if (run?.id) {
      await db
        .from("pos_backfill_runs")
        .update({
          status: "completed",
          events_seen: events.length,
          events_imported: imported,
          finished_at: now,
        })
        .eq("id", run.id);
    }

    await db
      .from("pos_connections")
      .update({
        last_backfill_at: now,
        backfill_cursor: until,
        last_success_at: now,
        last_error: null,
        last_error_at: null,
        consecutive_failures: 0,
      })
      .eq("id", connection.id);

    await recordPosAudit(db, {
      businessId: connection.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action: "backfill_completed",
      actorType: "system",
      detail: {
        since,
        until,
        events_seen: events.length,
        events_imported: imported,
        processed,
        failed,
        pending,
      },
    });

    return {
      connection_id: connection.id,
      status: "completed",
      since,
      until,
      events_seen: events.length,
      events_imported: imported,
      processed,
      failed,
      pending,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "reconcile_failed";
    if (run?.id) {
      await db
        .from("pos_backfill_runs")
        .update({
          status: "failed",
          error: message.slice(0, 500),
          finished_at: new Date().toISOString(),
        })
        .eq("id", run.id);
    }
    await db
      .from("pos_connections")
      .update({
        last_error: message.slice(0, 500),
        last_error_at: new Date().toISOString(),
      })
      .eq("id", connection.id);
    await recordPosAudit(db, {
      businessId: connection.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action: "backfill_failed",
      actorType: "system",
      detail: { since, until, error: message.slice(0, 200) },
    });
    return {
      connection_id: connection.id,
      status: "failed",
      error: message,
    };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      { error: "invalid_input", message: parsed.error.issues[0]?.message },
      400,
    );
  }
  const input = parsed.data;
  const db = createServiceRoleClient();
  const cron = cronAuthorized(req);

  let userId: string | null = null;
  if (!cron) {
    userId = await getAuthUserId(
      req.headers.get("authorization"),
      supabaseUrl(),
      supabaseAnonKey(),
    );
    if (!userId) return json({ error: "unauthorized" }, 401);
    if (!input.business_id) return json({ error: "business_id_required" }, 400);
    if (!(await isOwnerOrAdmin(db, userId, input.business_id))) {
      return json(
        { error: "forbidden", message: "Only owners can reconcile POS events." },
        403,
      );
    }
  }

  const rateKey = cron
    ? `cron:${(req.headers.get("x-forwarded-for") ?? "cron").split(",")[0].trim()}`
    : `${input.business_id}:${userId}`;
  const limit = await consumePosRateLimit(db, {
    scope: "pos_reconcile",
    key: await hashRateLimitKey(rateKey),
    limit: cron ? 30 : 4,
    windowSeconds: 3600,
  });
  if (!limit.allowed) return json({ error: "rate_limited" }, 429);

  let query = db
    .from("pos_connections")
    .select("*")
    .neq("status", "disconnected")
    .order("created_at", { ascending: true })
    .limit(20);
  if (input.connection_id) query = query.eq("id", input.connection_id);
  if (input.business_id) query = query.eq("business_id", input.business_id);
  if (input.provider) query = query.eq("provider", input.provider);

  const { data: connections, error } = await query;
  if (error) {
    console.error("POS reconcile connection query failed:", error.message);
    return json({ error: "server_error" }, 500);
  }

  const results = [];
  for (const connection of (connections ?? []) as PosConnection[]) {
    results.push(
      await reconcileConnection(db, connection, {
        since: input.since,
        until: input.until,
        maxDays: input.max_days ?? 7,
      }),
    );
  }

  return json({
    ok: true,
    connections: connections?.length ?? 0,
    results,
  });
});
