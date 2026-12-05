// super-manage-plan — platform operator plan CRUD.
// Access: profiles.is_platform_admin only.
// Actions: create | update | set_active
//
// Plans stay in Phase 8's public.plans table. limits jsonb keeps the effective
// entitlements (locations, sms_credits_monthly, customers_max, features).
import { z } from "npm:zod@3.24.1";

import { requirePlatformAdmin } from "../_shared/billing-auth.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const limitsSchema = z.object({
  locations: z.number().int().min(0).nullable().optional(),
  sms_credits_monthly: z.number().int().min(0).optional(),
  customers_max: z.number().int().min(0).nullable().optional(),
  features: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
});

const planInputSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,40}$/).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  price_monthly_cents: z.number().int().min(0).max(100_000_000).optional(),
  price_yearly_cents: z.number().int().min(0).max(100_000_000).optional(),
  stripe_price_monthly_id: z.string().trim().max(200).nullable().optional(),
  stripe_price_yearly_id: z.string().trim().max(200).nullable().optional(),
  limits: limitsSchema.optional(),
  active: z.boolean().optional(),
});

const bodySchema = z.object({
  action: z.enum(["create", "update", "set_active"]),
  plan_key: z.string().trim().min(1).max(41),
  active: z.boolean().optional(),
  plan: planInputSchema.optional(),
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
  if (!parsed.success) return json({ error: "invalid_input", issues: parsed.error.flatten() }, 400);
  const input = parsed.data;

  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(input.plan_key)) {
    return json({ error: "invalid_plan_key" }, 400);
  }

  if (input.action === "create") {
    const plan = input.plan ?? {};
    if (!plan.name) return json({ error: "name_required" }, 400);

    const { data: existing } = await db.from("plans").select("id").eq("key", input.plan_key).maybeSingle();
    if (existing) return json({ error: "plan_key_exists" }, 409);

    const { data: created, error } = await db
      .from("plans")
      .insert({
        key: input.plan_key,
        name: plan.name,
        price_monthly_cents: plan.price_monthly_cents ?? 0,
        price_yearly_cents: plan.price_yearly_cents ?? 0,
        stripe_price_monthly_id: plan.stripe_price_monthly_id ?? null,
        stripe_price_yearly_id: plan.stripe_price_yearly_id ?? null,
        limits: plan.limits ?? {},
        active: plan.active ?? true,
      })
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);

    await audit(db, userId, "plan.create", "plan", created?.id ?? null, {
      plan_key: input.plan_key,
      name: plan.name,
      plan: created,
    });
    return json({ ok: true, plan: created });
  }

  if (input.action === "update") {
    if (!input.plan || Object.keys(input.plan).length === 0) return json({ error: "no_changes" }, 400);
    const patch: Record<string, unknown> = {};
    for (const field of [
      "name",
      "price_monthly_cents",
      "price_yearly_cents",
      "stripe_price_monthly_id",
      "stripe_price_yearly_id",
      "limits",
      "active",
    ] as const) {
      if (input.plan[field] !== undefined) patch[field] = input.plan[field];
    }
    if (Object.keys(patch).length === 0) return json({ error: "no_changes" }, 400);
    patch.updated_at = new Date().toISOString();

    const { data: updated, error } = await db
      .from("plans")
      .update(patch)
      .eq("key", input.plan_key)
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!updated) return json({ error: "not_found" }, 404);

    await audit(db, userId, "plan.update", "plan", updated.id ?? null, {
      plan_key: input.plan_key,
      changes: patch,
    });
    return json({ ok: true, plan: updated });
  }

  if (input.action === "set_active") {
    if (input.active === undefined) return json({ error: "active_required" }, 400);
    const { data: updated, error } = await db
      .from("plans")
      .update({ active: input.active, updated_at: new Date().toISOString() })
      .eq("key", input.plan_key)
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!updated) return json({ error: "not_found" }, 404);
    await audit(db, userId, "plan.set_active", "plan", updated.id ?? null, {
      plan_key: input.plan_key,
      active: input.active,
    });
    return json({ ok: true, plan: updated });
  }

  return json({ error: "unknown_action" }, 400);
});

async function audit(
  db: DB,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from("platform_audit_log").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
  if (error) console.error("platform_audit_log insert failed:", error.message);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
