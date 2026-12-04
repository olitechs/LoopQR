// stripe-webhook (public; verify Stripe signature; constant-time).
// Idempotent via billing_events.stripe_event_id.
// Only this webhook changes subscription plan/status. No card data stored.
//
// Handles: checkout.session.completed,
//          customer.subscription.created/updated/deleted,
//          invoice.paid, invoice.payment_failed
import { messagingProvider } from "../_shared/messaging.ts";
import { findOwnerEmail, type PlanKey, type SubscriptionStatus } from "../_shared/entitlements.ts";
import { createServiceRoleClient } from "../_shared/service-role.ts";
import { verifyStripeSignature } from "../_shared/stripe.ts";

type DB = ReturnType<typeof createServiceRoleClient>;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "stripe-signature, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature");
  if (!(await verifyStripeSignature(rawBody, signature))) {
    return json({ error: "invalid_signature" }, 401);
  }

  let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  try { event = JSON.parse(rawBody); } catch { return json({ error: "invalid_json" }, 400); }
  const eventId = String(event.id ?? "");
  const type = String(event.type ?? "");
  if (!eventId || !type) return json({ error: "invalid_event" }, 400);

  const db = createServiceRoleClient();

  // Idempotency: insert first; on unique conflict, no-op only if already processed.
  const { error: insertError } = await db
    .from("billing_events")
    .insert({ stripe_event_id: eventId, type, payload: event, processed_at: null });
  if (insertError) {
    const { data: existing } = await db
      .from("billing_events")
      .select("processed_at")
      .eq("stripe_event_id", eventId)
      .maybeSingle<{ processed_at: string | null }>();
    if (existing?.processed_at) return json({ received: true, duplicate: true });
    // fall through: previous attempt failed before processed_at was set
  }

  try {
    const object = event.data?.object ?? {};
    await handleEvent(db, type, object);
    await db.from("billing_events").update({ processed_at: new Date().toISOString(), error: null }).eq("stripe_event_id", eventId);
    return json({ received: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "processing_failed";
    await db.from("billing_events").update({ error: message.slice(0, 500) }).eq("stripe_event_id", eventId);
    // Return 500 so Stripe retries; idempotency prevents double-apply.
    return json({ error: "processing_failed" }, 500);
  }
});

async function handleEvent(db: DB, type: string, object: Record<string, unknown>): Promise<void> {
  switch (type) {
    case "checkout.session.completed":
      await handleCheckoutCompleted(db, object);
      return;
    case "customer.subscription.created":
    case "customer.subscription.updated":
      await applySubscription(db, object);
      return;
    case "customer.subscription.deleted":
      await cancelSubscription(db, object);
      return;
    case "invoice.paid":
      await handleInvoicePaid(db, object);
      return;
    case "invoice.payment_failed":
      await handlePaymentFailed(db, object);
      return;
    default:
      return; // ignore others
  }
}

async function handleCheckoutCompleted(db: DB, session: Record<string, unknown>): Promise<void> {
  const businessId = businessIdFrom(session);
  const customerId = str(session.customer);
  const subscriptionId = str(session.subscription);
  const mode = str(session.mode);
  const metadata = isRecord(session.metadata) ? session.metadata : {};

  // SMS top-up one-time payment: add credits to current period. Only webhook.
  if (mode === "payment" && str(metadata.type) === "sms_topup" && businessId) {
    if (str(session.payment_status) === "paid" || str(session.payment_status) === "no_payment_required") {
      const credits = clampInt(metadata.credits, 0, 100000);
      await addSmsTopup(db, businessId, credits);
    }
    return;
  }

  // Subscription checkout: link Stripe ids. Plan/status applied by subscription events.
  if (mode === "subscription" && businessId) {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (customerId) patch.stripe_customer_id = customerId;
    if (subscriptionId) patch.stripe_subscription_id = subscriptionId;
    await db.from("subscriptions").update(patch).eq("business_id", businessId);
  }
}

async function applySubscription(db: DB, subscription: Record<string, unknown>): Promise<void> {
  const subscriptionId = str(subscription.id);
  if (!subscriptionId) return;
  const businessId = businessIdFrom(subscription) ?? await businessIdBySubscription(db, subscriptionId) ?? await businessIdByCustomer(db, str(subscription.customer));
  if (!businessId) return;

  const status = mapStatus(str(subscription.status));
  const planKey = await inferPlanKey(db, subscription);
  const periodStart = unixToIso(subscription.current_period_start);
  const periodEnd = unixToIso(subscription.current_period_end);
  const trialEnd = unixToIso(subscription.trial_end);
  const customerId = str(subscription.customer);

  const patch: Record<string, unknown> = {
    stripe_subscription_id: subscriptionId,
    status,
    cancel_at_period_end: subscription.cancel_at_period_end === true,
    updated_at: new Date().toISOString(),
  };
  if (customerId) patch.stripe_customer_id = customerId;
  if (planKey) patch.plan_key = planKey;
  if (trialEnd) patch.trial_ends_at = trialEnd;
  if (periodStart) patch.current_period_start = periodStart;
  if (periodEnd) patch.current_period_end = periodEnd;
  // leaving past_due clears grace on recovery
  if (status !== "past_due") patch.grace_period_ends_at = null;
  if (status !== "canceled") patch.customer_grace_until = null;

  await db.from("subscriptions").update(patch).eq("business_id", businessId);

  // Reset usage when a new period begins.
  if (periodStart && periodEnd) {
    await resetUsage(db, businessId, periodStart, periodEnd);
  }
}

async function cancelSubscription(db: DB, subscription: Record<string, unknown>): Promise<void> {
  const subscriptionId = str(subscription.id);
  const businessId = businessIdFrom(subscription) ?? await businessIdBySubscription(db, subscriptionId) ?? await businessIdByCustomer(db, str(subscription.customer));
  if (!businessId) return;
  const periodEnd = unixToIso(subscription.current_period_end);
  await db.from("subscriptions").update({
    status: "canceled",
    cancel_at_period_end: false,
    stripe_subscription_id: subscriptionId || null,
    current_period_end: periodEnd,
    customer_grace_until: new Date(Date.now() + 14 * 86400000).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("business_id", businessId);
}

async function handleInvoicePaid(db: DB, invoice: Record<string, unknown>): Promise<void> {
  const businessId = await businessIdBySubscription(db, str(invoice.subscription)) ?? await businessIdByCustomer(db, str(invoice.customer));
  if (!businessId) return;
  const periodStart = invoicePeriod(invoice, "start") ?? undefined;
  const periodEnd = invoicePeriod(invoice, "end") ?? undefined;

  await db.from("subscriptions").update({
    status: "active",
    grace_period_ends_at: null,
    updated_at: new Date().toISOString(),
  }).eq("business_id", businessId);

  if (periodStart && periodEnd) await resetUsage(db, businessId, periodStart, periodEnd);
}

async function handlePaymentFailed(db: DB, invoice: Record<string, unknown>): Promise<void> {
  const businessId = await businessIdBySubscription(db, str(invoice.subscription)) ?? await businessIdByCustomer(db, str(invoice.customer));
  if (!businessId) return;
  const grace = new Date(Date.now() + 7 * 86400000).toISOString();
  await db.from("subscriptions").update({
    status: "past_due",
    grace_period_ends_at: grace,
    updated_at: new Date().toISOString(),
  }).eq("business_id", businessId);

  const ownerEmail = await findOwnerEmail(db, businessId);
  if (ownerEmail) {
    await messagingProvider.sendEmail(
      ownerEmail,
      "Payment failed — grace period started",
      `We couldn't process your payment. Your account stays active for 7 days (until ${grace}). Update your card in Billing to avoid interruption.`,
    );
  }
}

async function addSmsTopup(db: DB, businessId: string, credits: number): Promise<void> {
  const { data: usage } = await db
    .from("usage_counters").select("id, sms_credits_topup").eq("business_id", businessId)
    .order("period_start", { ascending: false }).limit(1).maybeSingle<{ id: string; sms_credits_topup: number }>();
  if (usage) {
    await db.from("usage_counters").update({ sms_credits_topup: (usage.sms_credits_topup ?? 0) + credits, updated_at: new Date().toISOString() }).eq("id", usage.id);
  }
}

async function resetUsage(db: DB, businessId: string, periodStart: string, periodEnd: string): Promise<void> {
  await db.rpc("reset_usage_for_period", { p_business_id: businessId, p_period_start: periodStart, p_period_end: periodEnd });
}

async function inferPlanKey(db: DB, subscription: Record<string, unknown>): Promise<PlanKey | null> {
  const metadata = isRecord(subscription.metadata) ? subscription.metadata : {};
  const metaPlan = str(metadata.plan_key);
  if (metaPlan === "starter" || metaPlan === "growth" || metaPlan === "pro") return metaPlan;
  const priceIds = collectPriceIds(subscription);
  if (priceIds.length) {
    const { data: plans } = await db.from("plans").select("key,stripe_price_monthly_id,stripe_price_yearly_id");
    for (const plan of (plans ?? []) as Array<{ key: PlanKey; stripe_price_monthly_id: string | null; stripe_price_yearly_id: string | null }>) {
      if (priceIds.includes(plan.stripe_price_monthly_id ?? "") || priceIds.includes(plan.stripe_price_yearly_id ?? "")) return plan.key;
    }
  }
  return null; // keep existing
}

function collectPriceIds(subscription: Record<string, unknown>): string[] {
  const items = isRecord(subscription.items) ? subscription.items : null;
  const data = items && Array.isArray(items.data) ? items.data : [];
  const ids: string[] = [];
  for (const item of data) {
    if (!isRecord(item)) continue;
    const price = isRecord(item.price) ? item.price : null;
    const id = price ? str(price.id) : "";
    if (id) ids.push(id);
  }
  return ids;
}

function mapStatus(status: string): SubscriptionStatus {
  switch (status) {
    case "trialing": return "trialing";
    case "active": return "active";
    case "past_due": return "past_due";
    case "unpaid": return "past_due";
    case "incomplete": return "past_due";
    case "paused": return "paused";
    case "canceled": return "canceled";
    case "incomplete_expired": return "canceled";
    default: return "past_due";
  }
}

function businessIdFrom(object: Record<string, unknown>): string | null {
  const metadata = isRecord(object.metadata) ? object.metadata : {};
  const id = str(metadata.business_id) || str(object.client_reference_id);
  return id || null;
}

async function businessIdBySubscription(db: DB, subscriptionId: string | null): Promise<string | null> {
  if (!subscriptionId) return null;
  const { data } = await db.from("subscriptions").select("business_id").eq("stripe_subscription_id", subscriptionId).maybeSingle<{ business_id: string }>();
  return data?.business_id ?? null;
}

async function businessIdByCustomer(db: DB, customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const { data } = await db.from("subscriptions").select("business_id").eq("stripe_customer_id", customerId).maybeSingle<{ business_id: string }>();
  return data?.business_id ?? null;
}

function invoicePeriod(invoice: Record<string, unknown>, key: "start" | "end"): string | null {
  const lines = isRecord(invoice.lines) ? invoice.lines : null;
  const data = lines && Array.isArray(lines.data) ? lines.data : [];
  for (const line of data) {
    if (!isRecord(line)) continue;
    const period = isRecord(line.period) ? line.period : null;
    const value = period ? unixToIso(period[key]) : null;
    if (value) return value;
  }
  return null;
}

function unixToIso(value: unknown): string | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

function str(value: unknown): string { return typeof value === "string" ? value : ""; }
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object"; }
function clampInt(value: unknown, min: number, max: number): number {
  const n = Number(value); if (!Number.isFinite(n)) return min; return Math.max(min, Math.min(max, Math.trunc(n)));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
