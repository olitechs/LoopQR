// super-update-business — platform operator writes.
// Access: profiles.is_platform_admin only.
// Actions: change_plan | update_subscription | suspend | unsuspend | update_business
//
// Reuses the Phase 8 billing schema: subscriptions.plan_key is the plan link,
// plans.limits remains the entitlement source. Every write is audit-logged.
import { z } from "npm:zod@3.24.1";

import { jsonError, requirePlatformAdmin } from "../_shared/billing-auth.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STATUS = ["trialing", "active", "past_due", "canceled", "paused"] as const;
const CYCLE = ["monthly", "yearly", "manual"] as const;

const bodySchema = z.object({
  business_id: z.string().uuid(),
  action: z.enum(["change_plan", "update_subscription", "suspend", "unsuspend", "update_business"]),
  plan_key: z.string().trim().min(1).max(41).optional(),
  status: z.enum(STATUS).optional(),
  billing_cycle: z.enum(CYCLE).optional(),
  trial_ends_at: z.string().datetime().nullable().optional(),
  current_period_start: z.string().datetime().nullable().optional(),
  current_period_end: z.string().datetime().nullable().optional(),
  cancel_at_period_end: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
  business: z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      headline: z.string().max(200).optional(),
      brand_color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      timezone: z.string().trim().max(80).optional(),
      sms_enabled: z.boolean().optional(),
      email_enabled: z.boolean().optional(),
      owner_email: z.string().email().nullable().optional(),
      owner_notify_low_ratings: z.boolean().optional(),
      business_type: z.enum(["restaurant", "boutique", "service"]).optional(),
    })
    .optional(),
});

type DB = ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await requirePlatformAdmin(req);
  if (auth instanceof Response) return auth;
  const db = auth.db;
  const userId = auth.userId;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: "invalid_input", issues: parsed.error.flatten() }, 400);
  }
  const input = parsed.data;

  const { data: business, error: businessError } = await db
    .from("businesses")
    .select("id,name,slug,suspended")
    .eq("id", input.business_id)
    .maybeSingle<{ id: string; name: string; slug: string; suspended: boolean }>();
  if (businessError) return json({ error: businessError.message }, 500);
  if (!business) return json({ error: "not_found" }, 404);

  const { data: existingSub } = await db
    .from("subscriptions")
    .select("*")
    .eq("business_id", input.business_id)
    .maybeSingle<Record<string, unknown>>();

  let sub = existingSub;
  if (!sub) {
    const { data: created, error } = await db
      .from("subscriptions")
      .insert({
        business_id: input.business_id,
        plan_key: "starter",
        status: "active",
        billing_cycle: "manual",
        current_period_start: new Date().toISOString(),
      })
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    sub = created;
  }

  let businessPatch: Record<string, unknown> | null = null;
  let subscriptionPatch: Record<string, unknown> | null = null;

  if (input.action === "change_plan" || input.action === "update_subscription") {
    if (input.action === "change_plan" && !input.plan_key) {
      return json({ error: "plan_key_required" }, 400);
    }
    if (input.plan_key) {
      const { data: plan } = await db.from("plans").select("id,key,active").eq("key", input.plan_key).maybeSingle();
      if (!plan) return json({ error: "unknown_plan" }, 400);
      subscriptionPatch = { ...(subscriptionPatch ?? {}), plan_key: input.plan_key };
    }

    if (input.status) subscriptionPatch = { ...(subscriptionPatch ?? {}), status: input.status };
    if (input.billing_cycle) subscriptionPatch = { ...(subscriptionPatch ?? {}), billing_cycle: input.billing_cycle };
    if (input.trial_ends_at !== undefined) subscriptionPatch = { ...(subscriptionPatch ?? {}), trial_ends_at: input.trial_ends_at };
    if (input.current_period_start !== undefined) {
      subscriptionPatch = { ...(subscriptionPatch ?? {}), current_period_start: input.current_period_start };
    }
    if (input.current_period_end !== undefined) {
      subscriptionPatch = { ...(subscriptionPatch ?? {}), current_period_end: input.current_period_end };
    }
    if (input.cancel_at_period_end !== undefined) {
      subscriptionPatch = { ...(subscriptionPatch ?? {}), cancel_at_period_end: input.cancel_at_period_end };
    }
    if (input.notes !== undefined) subscriptionPatch = { ...(subscriptionPatch ?? {}), notes: input.notes };

    if (!subscriptionPatch || Object.keys(subscriptionPatch).length === 0) {
      return json({ error: "no_changes" }, 400);
    }
  }

  if (input.action === "suspend") {
    businessPatch = {
      suspended: true,
      suspended_at: new Date().toISOString(),
      suspended_by: userId,
    };
    subscriptionPatch = { ...(subscriptionPatch ?? {}), status: "paused" };
  }

  if (input.action === "unsuspend") {
    businessPatch = { suspended: false, suspended_at: null, suspended_by: null };
    if (String(sub?.status ?? "") === "paused") {
      subscriptionPatch = { ...(subscriptionPatch ?? {}), status: "active" };
    }
  }

  if (input.action === "update_business") {
    if (!input.business || Object.keys(input.business).length === 0) {
      return json({ error: "no_changes" }, 400);
    }
    businessPatch = { ...input.business };
  }

  if (businessPatch) {
    const { error } = await db.from("businesses").update(businessPatch).eq("id", input.business_id);
    if (error) return json({ error: error.message }, 500);
  }

  if (subscriptionPatch) {
    subscriptionPatch.updated_at = new Date().toISOString();
    const { error } = await db.from("subscriptions").update(subscriptionPatch).eq("business_id", input.business_id);
    if (error) return json({ error: error.message }, 500);
  }

  await audit(db, userId, input.action, "business", input.business_id, {
    business_name: business.name,
    business_slug: business.slug,
    changes: { ...(businessPatch ?? {}), ...(subscriptionPatch ?? {}) },
  });

  const [{ data: updatedBusiness }, { data: updatedSub }] = await Promise.all([
    db.from("businesses").select("id,name,slug,suspended,suspended_at").eq("id", input.business_id).maybeSingle(),
    db.from("subscriptions").select("*").eq("business_id", input.business_id).maybeSingle(),
  ]);

  return json({ ok: true, business: updatedBusiness, subscription: updatedSub });
});

async function audit(
  db: DB,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from("platform_audit_log").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
  if (error) {
    // Audit failure must not mask a successful admin action, but it must be visible.
    console.error("platform_audit_log insert failed:", error.message);
  }
}
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
