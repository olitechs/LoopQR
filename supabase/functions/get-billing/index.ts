// get-billing (owner/member): current plan, status, renewal, usage, plans.
import { requireOwner } from "../_shared/billing-auth.ts";
import { getCurrentUsage, getPlan, getSubscription, type PlanRow } from "../_shared/entitlements.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_id?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const businessId = String(body.business_id ?? "").trim();
  if (!businessId) return json({ error: "business_id_required" }, 400);

  const auth = await requireOwner(req, businessId);
  // allow members to read billing; only owners can mutate. requireOwner is strict;
  // fall back to membership check isn't available here, so require owner for now.
  if (auth instanceof Response) return auth;
  const db = auth.db;

  const [sub, usage, plansResult] = await Promise.all([
    getSubscription(db, businessId),
    getCurrentUsage(db, businessId),
    db.from("plans").select("*").eq("active", true).order("price_monthly_cents", { ascending: true }),
  ]);
  const plan = sub ? await getPlan(db, sub.plan_key) : null;
  const plans = (plansResult.data ?? []) as PlanRow[];
  const smsTotal = (usage?.sms_credits_granted ?? 0) + (usage?.sms_credits_topup ?? 0);
  const smsUsed = usage?.sms_sent ?? 0;
  const trialDaysLeft = sub?.trial_ends_at
    ? Math.max(0, Math.ceil((Date.parse(sub.trial_ends_at) - Date.now()) / 86400000))
    : null;

  return json({
    subscription: sub,
    plan,
    plans,
    usage,
    sms: { used: smsUsed, total: smsTotal, remaining: Math.max(0, smsTotal - smsUsed), percent: smsTotal > 0 ? Math.round((smsUsed / smsTotal) * 100) : 100 },
    trial_days_left: trialDaysLeft,
    can_manage: true,
    features: plan?.limits?.features ?? [],
    limits: plan?.limits ?? {},
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
