// platform-admin: profiles.is_platform_admin only.
// All businesses, plan, status, MRR, SMS usage, trial conversions, search.
// Read-only impersonation view (no mutations). action=readonly returns business detail.
import { requirePlatformAdmin } from "../_shared/billing-auth.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await requirePlatformAdmin(req);
  if (auth instanceof Response) return auth;
  const db = auth.db;

  let body: { action?: string; search?: string; business_id?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const action = body.action ?? "list";
  const search = (body.search ?? "").trim().toLowerCase();

  if (action === "readonly" || action === "business_detail") {
    return json(await readonlyBusiness(db, String(body.business_id ?? "")));
  }

  const [{ data: businesses }, { data: subs }, { data: usage }, { data: plans }] = await Promise.all([
    db.from("businesses").select("id,slug,name,business_type,created_at").order("created_at", { ascending: false }),
    db.from("subscriptions").select("*"),
    db.from("usage_counters").select("*"),
    db.from("plans").select("*"),
  ]);

  const planByKey = new Map((plans ?? []).map((p) => [p.key, p]));
  const subByBusiness = new Map((subs ?? []).map((s) => [s.business_id, s]));
  const usageByBusiness = new Map<string, { sms_sent: number; period_start: string }>();
  for (const u of usage ?? []) {
    const key = u.business_id;
    const prev = usageByBusiness.get(key);
    if (!prev || Date.parse(u.period_start) > Date.parse(prev.period_start)) usageByBusiness.set(key, { sms_sent: u.sms_sent, period_start: u.period_start });
  }

  let rows = (businesses ?? []).map((b) => {
    const sub = subByBusiness.get(b.id) ?? null;
    const plan = planByKey.get(sub?.plan_key ?? "starter") ?? null;
    const mrr = mrrCents(sub, plan);
    return {
      ...b,
      plan_key: sub?.plan_key ?? null,
      plan_name: plan?.name ?? null,
      status: sub?.status ?? null,
      stripe_customer_id: sub?.stripe_customer_id ?? null,
      stripe_subscription_id: sub?.stripe_subscription_id ?? null,
      trial_ends_at: sub?.trial_ends_at ?? null,
      current_period_end: sub?.current_period_end ?? null,
      cancel_at_period_end: sub?.cancel_at_period_end ?? false,
      mrr_cents: mrr,
      sms_sent: usageByBusiness.get(b.id)?.sms_sent ?? 0,
      trial_converted: isTrialConverted(sub),
      readonly_url: `/platform/impersonate/${b.id}`,
    };
  });

  if (search) {
    rows = rows.filter((r) => r.name.toLowerCase().includes(search) || r.slug.toLowerCase().includes(search) || (r.plan_key ?? "").includes(search));
  }

  const totalMrr = rows.reduce((sum, r) => sum + r.mrr_cents, 0);
  const trialConversions = rows.filter((r) => r.trial_converted).length;

  return json({ rows, total_mrr_cents: totalMrr, trial_conversions: trialConversions, total_sms_sent: rows.reduce((s, r) => s + r.sms_sent, 0) });
});

async function readonlyBusiness(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>, businessId: string) {
  const [{ data: business }, { data: sub }, { data: usage }] = await Promise.all([
    db.from("businesses").select("*").eq("id", businessId).maybeSingle(),
    db.from("subscriptions").select("*").eq("business_id", businessId).maybeSingle(),
    db.from("usage_counters").select("*").eq("business_id", businessId).order("period_start", { ascending: false }).limit(5),
  ]);
  const { count: customers } = await db.from("customers").select("id", { count: "exact", head: true }).eq("business_id", businessId);
  const { count: qr } = await db.from("qr_codes").select("id", { count: "exact", head: true }).eq("business_id", businessId);
  return { readonly: true, business, subscription: sub, usage: usage ?? [], customers: customers ?? 0, qr_codes: qr ?? 0 };
}

function mrrCents(
  sub: { status: string; plan_key: string; trial_ends_at: string | null; current_period_start: string | null; current_period_end: string | null } | null,
  plan: { price_monthly_cents: number; price_yearly_cents: number } | null,
): number {
  if (!sub || !plan) return 0;
  if (sub.status !== "active" && sub.status !== "past_due") return 0;
  // An active subscription record can still be in its trial window. Do not count
  // trial accounts as recurring revenue until the trial has actually ended.
  if (sub.trial_ends_at && Date.parse(sub.trial_ends_at) > Date.now()) return 0;
  const start = sub.current_period_start ? Date.parse(sub.current_period_start) : NaN;
  const end = sub.current_period_end ? Date.parse(sub.current_period_end) : NaN;
  const periodDays = Number.isFinite(start) && Number.isFinite(end) ? (end - start) / 86400000 : 31;
  const yearly = periodDays > 180;
  return yearly ? Math.round(plan.price_yearly_cents / 12) : plan.price_monthly_cents;
}

function isTrialConverted(sub: { status: string; trial_ends_at: string | null; current_period_start: string | null } | null): boolean {
  if (!sub) return false;
  if (sub.status !== "active") return false;
  if (!sub.trial_ends_at) return false;
  return sub.current_period_start != null && Date.parse(sub.current_period_start) >= Date.parse(sub.trial_ends_at);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
