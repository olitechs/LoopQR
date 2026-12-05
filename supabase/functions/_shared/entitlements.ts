// Phase 8: server-side entitlement checks. ONE shared helper.
// Never trust the client for plan/status; read subscriptions + plans.
// Service-role only (callers are Edge Functions / DB triggers).

import { messagingProvider } from "./messaging.ts";

export type PlanKey = "starter" | "growth" | "pro";

export type BillingFeature =
  | "ai_assistant"
  | "referrals"
  | "pos"
  | "review_routing"
  | "csv_export"
  | "locations"
  | "customers_max"
  | "sms_credits"
  | "automations";

export type SubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "paused";

export interface PlanRow {
  id: string;
  key: PlanKey;
  name: string;
  price_monthly_cents: number;
  price_yearly_cents: number;
  stripe_price_monthly_id: string | null;
  stripe_price_yearly_id: string | null;
  limits: {
    locations?: number | null;
    sms_credits_monthly?: number;
    customers_max?: number | null;
    features?: string[];
  };
  active: boolean;
}

export interface SubscriptionRow {
  id: string;
  business_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  plan_key: PlanKey;
  status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  grace_period_ends_at: string | null;
  customer_grace_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface UsageRow {
  id: string;
  business_id: string;
  period_start: string;
  period_end: string;
  sms_sent: number;
  email_sent: number;
  sms_credits_granted: number;
  sms_credits_topup: number;
}

export interface EntitlementResult {
  allowed: boolean;
  feature: BillingFeature;
  plan: PlanKey;
  plan_name: string;
  status: SubscriptionStatus;
  reason: string;
  locked_label: "Available on Growth" | null;
  limit: number | null;
  current: number | null;
  remaining: number | null;
  period_start: string | null;
  period_end: string | null;
}

// Edge Functions import Supabase clients through both npm: and esm.sh: URLs.
// Their duplicate class declarations are nominally incompatible in Deno,
// although the query/RPC surface used below is the same.
// deno-lint-ignore no-explicit-any
type DB = any;

const GROWTH_LABEL = "Available on Growth";

export async function getPlan(db: DB, planKey: PlanKey): Promise<PlanRow | null> {
  const result = await db.from("plans").select("*").eq("key", planKey).maybeSingle();
  const data = (result as { data: PlanRow | null }).data;
  return data ?? null;
}

export async function getSubscription(db: DB, businessId: string): Promise<SubscriptionRow | null> {
  const result = await db
    .from("subscriptions")
    .select("*")
    .eq("business_id", businessId)
    .maybeSingle();
  const data = (result as { data: SubscriptionRow | null }).data;
  return data ?? null;
}

export async function getCurrentUsage(db: DB, businessId: string): Promise<UsageRow | null> {
  const sub = await getSubscription(db, businessId);
  const now = new Date().toISOString();
  let query = db
    .from("usage_counters")
    .select("*")
    .eq("business_id", businessId)
    .order("period_start", { ascending: false })
    .limit(1);
  if (sub?.current_period_start) query = query.lte("period_start", now);
  const result = await query.maybeSingle();
  const data = (result as { data: UsageRow | null }).data;
  return data ?? null;
}

/** True when paid features may run. Trialing + active + past_due-within-grace. */
export function subscriptionAllowsPaid(sub: SubscriptionRow | null): boolean {
  if (!sub) return true; // pre-migration / no row: don't break existing customers
  if (sub.status === "active") return true;
  if (sub.status === "trialing") {
    if (sub.trial_ends_at && Date.parse(sub.trial_ends_at) < Date.now()) return false;
    return true;
  }
  if (sub.status === "past_due") {
    if (sub.grace_period_ends_at) return Date.parse(sub.grace_period_ends_at) >= Date.now();
    return true;
  }
  if (sub.status === "paused") return false;
  return false; // canceled
}

export async function customerFacingAllowed(db: DB, businessId: string): Promise<boolean> {
  const { data } = await db.rpc("customer_facing_allowed", { p_business_id: businessId });
  return data === true;
}

function featureListed(plan: PlanRow | null, feature: BillingFeature): boolean {
  const features = plan?.limits?.features ?? [];
  return features.includes(feature);
}

export async function assertEntitlement(
  db: DB,
  businessId: string,
  feature: BillingFeature,
  opts: { marketing?: boolean; current?: number } = {},
): Promise<EntitlementResult> {
  const sub = await getSubscription(db, businessId);
  const planKey: PlanKey = sub?.plan_key ?? "starter";
  const plan = (await getPlan(db, planKey)) ?? null;
  const status: SubscriptionStatus = sub?.status ?? "trialing";
  const entitled = subscriptionAllowsPaid(sub);

  const base = {
    feature,
    plan: planKey,
    plan_name: plan?.name ?? planKey,
    status,
    period_start: sub?.current_period_start ?? null,
    period_end: sub?.current_period_end ?? null,
  };

  // Automations pause immediately when not entitled.
  if (feature === "automations") {
    const allowed = entitled;
    return { ...base, allowed, reason: allowed ? "ok" : "not_entitled", locked_label: null, limit: null, current: null, remaining: null };
  }

  if (!entitled) {
    return { ...base, allowed: false, reason: "not_entitled", locked_label: GROWTH_LABEL, limit: null, current: null, remaining: null };
  }

  // Plan feature gates.
  if (feature === "ai_assistant" || feature === "referrals" || feature === "pos" || feature === "csv_export" || feature === "review_routing") {
    const allowed = featureListed(plan, feature);
    return {
      ...base,
      allowed,
      reason: allowed ? "ok" : "feature_locked",
      locked_label: allowed ? null : GROWTH_LABEL,
      limit: null,
      current: null,
      remaining: null,
    };
  }

  if (feature === "locations") {
    const limitRaw = plan?.limits?.locations;
    const limit = limitRaw === undefined ? 1 : limitRaw; // null = unlimited
    const current = opts.current ?? (await countQrCodes(db, businessId));
    const allowed = limit === null || limit === undefined || current < (limit ?? 0);
    return { ...base, allowed, reason: allowed ? "ok" : "location_limit_reached", locked_label: allowed ? null : GROWTH_LABEL, limit: limit ?? null, current, remaining: allowed ? null : 0 };
  }

  if (feature === "customers_max") {
    const limitRaw = plan?.limits?.customers_max;
    const limit = limitRaw === undefined ? null : limitRaw;
    const current = opts.current ?? (await countCustomers(db, businessId));
    const allowed = limit === null || limit === undefined || current < (limit ?? 0);
    return { ...base, allowed, reason: allowed ? "ok" : "customers_max_reached", locked_label: allowed ? null : GROWTH_LABEL, limit: limit ?? null, current, remaining: allowed ? null : 0 };
  }

  if (feature === "sms_credits") {
    const usage = await getCurrentUsage(db, businessId);
    const total = (usage?.sms_credits_granted ?? 0) + (usage?.sms_credits_topup ?? 0);
    const sent = usage?.sms_sent ?? 0;
    const remaining = total - sent;
    const marketing = opts.marketing === true;
    let allowed: boolean;
    if (marketing) {
      allowed = remaining >= 1; // marketing stops at 0
    } else {
      // transactional (welcome, reward delivery): 10% overage buffer
      const buffer = Math.ceil(total * 0.1);
      allowed = sent < total + buffer;
    }
    return {
      ...base,
      allowed,
      reason: allowed ? "ok" : "out_of_credits",
      locked_label: null,
      limit: total,
      current: sent,
      remaining,
    };
  }

  return { ...base, allowed: true, reason: "ok", locked_label: null, limit: null, current: null, remaining: null };
}

async function countQrCodes(db: DB, businessId: string): Promise<number> {
  const { count } = await db.from("qr_codes").select("id", { count: "exact", head: true }).eq("business_id", businessId);
  return count ?? 0;
}

async function countCustomers(db: DB, businessId: string): Promise<number> {
  const { count } = await db.from("customers").select("id", { count: "exact", head: true }).eq("business_id", businessId);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Usage recording + threshold notifications (messaging stays mock/test mode)
// ---------------------------------------------------------------------------

export async function recordSmsUsage(db: DB, businessId: string): Promise<void> {
  const usage = await getCurrentUsage(db, businessId);
  if (!usage) return;
  await db
    .from("usage_counters")
    .update({ sms_sent: (usage.sms_sent ?? 0) + 1, updated_at: new Date().toISOString() })
    .eq("id", usage.id);
  await notifySmsThreshold(db, businessId);
}

export async function recordEmailUsage(db: DB, businessId: string): Promise<void> {
  const usage = await getCurrentUsage(db, businessId);
  if (!usage) return;
  await db
    .from("usage_counters")
    .update({ email_sent: (usage.email_sent ?? 0) + 1, updated_at: new Date().toISOString() })
    .eq("id", usage.id);
}

function smsPercent(usage: UsageRow | null): number {
  const total = (usage?.sms_credits_granted ?? 0) + (usage?.sms_credits_topup ?? 0);
  if (total <= 0) return 100;
  return Math.round(((usage?.sms_sent ?? 0) / total) * 100);
}

export async function notifySmsThreshold(db: DB, businessId: string): Promise<void> {
  const usage = await getCurrentUsage(db, businessId);
  const pct = smsPercent(usage);
  if (pct >= 80) await notifyOwnerOnce(db, businessId, `sms_threshold_80:${usage?.period_start ?? ""}`, "SMS credits at 80%", `You've used 80% of your SMS credits for this period.`);
  if (pct >= 100) await notifyOwnerOnce(db, businessId, `sms_threshold_100:${usage?.period_start ?? ""}`, "SMS credits exhausted", `You've used 100% of your SMS credits. Marketing SMS will stop; transactional messages get a 10% buffer.`);
}

export async function notifyOwnerOnce(
  db: DB,
  businessId: string,
  key: string,
  subject: string,
  body: string,
): Promise<boolean> {
  const eventId = `internal:${key}`;
  const { error } = await db
    .from("billing_events")
    .insert({ stripe_event_id: eventId, type: key, payload: { business_id: businessId }, processed_at: new Date().toISOString() });
  if (error) return false; // already sent (unique conflict)
  const ownerEmail = await findOwnerEmail(db, businessId);
  if (ownerEmail) await messagingProvider.sendEmail(ownerEmail, subject, body);
  return true;
}

export async function findOwnerEmail(db: DB, businessId: string): Promise<string | null> {
  const { data: members } = await db
    .from("business_members")
    .select("user_id")
    .eq("business_id", businessId)
    .eq("role", "owner")
    .limit(1);
  const userId = members?.[0]?.user_id;
  if (!userId) return null;
  const { data: user } = await db.auth.admin.getUserById(userId);
  return user?.user?.email ?? null;
}
