// Edge Function: pos-retry (owner/admin or cron)
//
// POST { action: "retry_event", event_id, business_id? }
// POST { action: "retry_due", business_id?, limit? }
// POST { action: "replay", event_id, business_id? }
//
// The cron path authenticates with x-loopqr-cron-secret (POS_CRON_SECRET) and
// can omit business_id to process every business's due retries.

import { z } from "npm:zod@3.24.1";

import { getAuthUserId } from "../_shared/member-auth.ts";
import { recordPosAudit } from "../_shared/pos/audit.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import { constantTimeEqual } from "../_shared/pos/crypto.ts";
import { isOwnerOrAdmin } from "../_shared/pos/owner.ts";
import {
  consumePosRateLimit,
  hashRateLimitKey,
} from "../_shared/pos/rate-limit.ts";
import { processPosEvent } from "../_shared/pos/process.ts";
import { createServiceRoleClient, supabaseAnonKey, supabaseUrl } from "../_shared/service-role.ts";

// deno-lint-ignore no-explicit-any
type DB = any;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-loopqr-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  action: z.enum(["retry_event", "retry_due", "replay"]),
  business_id: z.string().uuid().optional(),
  event_id: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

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

interface EventRow {
  id: string;
  business_id: string;
  status: string;
  applied_at: string | null;
}

async function processOne(
  db: DB,
  event: EventRow,
  actorType: "owner" | "cron",
  actorId: string | null,
) {
  if (event.applied_at) {
    return { event_id: event.id, status: "skipped", reason: "already_applied" };
  }
  // Phase 8: server-side feature gate.
  const posGate = await assertEntitlement(db, event.business_id, "pos");
  if (!posGate.allowed) {
    return { event_id: event.id, status: "skipped", reason: "feature_locked", message: posGate.locked_label ?? "Available on Growth" };
  }

  const { error: resetError } = await db
    .from("pos_events")
    .update({ status: "pending", next_attempt_at: null, error: null })
    .eq("id", event.id)
    .is("applied_at", null)
    .in("status", ["pending", "failed"]);
  if (resetError) {
    return { event_id: event.id, status: "failed", error: resetError.message };
  }

  await recordPosAudit(db, {
    businessId: event.business_id,
    provider: null,
    action: "event_retry_requested",
    actorType,
    actorId,
    detail: { event_id: event.id },
  });

  const result = await processPosEvent(db, event.id, {
    siteUrl: Deno.env.get("SITE_URL") ?? "",
  });
  return {
    event_id: event.id,
    status: result.status,
    error: result.error,
    attempts: result.attempts ?? null,
    retry_at: result.retryAt ?? null,
  };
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
        { error: "forbidden", message: "Only owners can retry POS events." },
        403,
      );
    }
  }

  const rateKey = cron
    ? `cron:${(req.headers.get("x-forwarded-for") ?? "cron").split(",")[0].trim()}`
    : `${input.business_id}:${userId}`;
  const limit = await consumePosRateLimit(db, {
    scope: "pos_retry",
    key: await hashRateLimitKey(rateKey),
    limit: cron ? 60 : 12,
    windowSeconds: 600,
  });
  if (!limit.allowed) return json({ error: "rate_limited" }, 429);

  if (input.action === "retry_event" || input.action === "replay") {
    if (!input.event_id) return json({ error: "event_id_required" }, 400);

    let query = db
      .from("pos_events")
      .select("id, business_id, status, applied_at")
      .eq("id", input.event_id)
      .is("applied_at", null);
    if (input.business_id) query = query.eq("business_id", input.business_id);
    const { data: event, error } = await query.maybeSingle<EventRow>();
    if (error) return json({ error: "server_error" }, 500);
    if (!event) return json({ error: "event_not_found" }, 404);
    if (cron && input.business_id && event.business_id !== input.business_id) {
      return json({ error: "event_not_found" }, 404);
    }

    const result = await processOne(
      db,
      event,
      cron ? "cron" : "owner",
      userId,
    );
    return json({ ok: true, result });
  }

  const dueLimit = input.limit ?? 20;
  const now = new Date().toISOString();
  let query = db
    .from("pos_events")
    .select("id, business_id, status, applied_at")
    .in("status", ["pending", "failed"])
    .is("applied_at", null)
    .or(`next_attempt_at.is.null,next_attempt_at.lte.${now}`)
    .order("created_at", { ascending: true })
    .limit(dueLimit);
  if (input.business_id) query = query.eq("business_id", input.business_id);

  const { data: events, error: dueError } = await query;
  if (dueError) {
    console.error("POS due retry query failed:", dueError.message);
    return json({ error: "server_error" }, 500);
  }

  const results = [];
  for (const event of (events ?? []) as EventRow[]) {
    results.push(await processOne(db, event, cron ? "cron" : "owner", userId));
  }

  return json({
    ok: true,
    due: events?.length ?? 0,
    results,
  });
});
