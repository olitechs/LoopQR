// create-checkout-session (owner only). Creates/reuses Stripe customer.
// Returns Checkout URL for chosen plan + interval. Allows promotion codes.
// success_url + cancel_url -> /dashboard/billing. Never trusts client plan/status;
// only the Stripe webhook changes subscription plan/status.
import { requireOwner } from "../_shared/billing-auth.ts";
import { getPlan, getSubscription, type PlanKey } from "../_shared/entitlements.ts";
import { siteUrl, stripeRequest } from "../_shared/stripe.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const PLANS: PlanKey[] = ["starter", "growth", "pro"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_id?: string; plan_key?: string; interval?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const businessId = String(body.business_id ?? "").trim();
  const planKey = String(body.plan_key ?? "").trim() as PlanKey;
  const interval = body.interval === "yearly" ? "yearly" : "monthly";
  if (!businessId) return json({ error: "business_id_required" }, 400);
  if (!PLANS.includes(planKey)) return json({ error: "invalid_plan" }, 400);

  const auth = await requireOwner(req, businessId);
  if (auth instanceof Response) return auth;
  const db = auth.db;

  const plan = await getPlan(db, planKey);
  if (!plan || !plan.active) return json({ error: "plan_unavailable" }, 400);
  const priceId = interval === "yearly" ? plan.stripe_price_yearly_id : plan.stripe_price_monthly_id;
  if (!priceId) return json({ error: "stripe_price_not_configured", message: `Set ${interval === "yearly" ? "stripe_price_yearly_id" : "stripe_price_monthly_id"} for ${planKey}.` }, 409);

  // create or reuse Stripe customer
  let stripeCustomerId: string | null = null;
  const existing = await getSubscription(db, businessId);
  stripeCustomerId = existing?.stripe_customer_id ?? null;
  const { data: business } = await db.from("businesses").select("id,name,slug").eq("id", businessId).maybeSingle<{ id: string; name: string; slug: string }>();
  if (!stripeCustomerId) {
    const { data: user } = await db.auth.admin.getUserById(auth.userId);
    const customer = await stripeRequest("POST", "/v1/customers", {
      name: business?.name ?? "",
      email: user?.user?.email ?? "",
      "metadata[business_id]": businessId,
      "metadata[slug]": business?.slug ?? "",
    });
    stripeCustomerId = String(customer.id ?? "");
    // persist only customer id; not plan/status
    await db.from("subscriptions").update({ stripe_customer_id: stripeCustomerId, updated_at: new Date().toISOString() }).eq("business_id", businessId);
  }

  const base = siteUrl() || "http://localhost:5173";
  const session = await stripeRequest("POST", "/v1/checkout/sessions", {
    mode: "subscription",
    customer: stripeCustomerId,
    client_reference_id: businessId,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": "1",
    allow_promotion_codes: "true",
    "success_url": `${base}/dashboard/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    "cancel_url": `${base}/dashboard/billing?checkout=cancelled`,
    "metadata[business_id]": businessId,
    "metadata[plan_key]": planKey,
    "metadata[interval]": interval,
    "subscription_data[metadata][business_id]": businessId,
    "subscription_data[metadata][plan_key]": planKey,
    "subscription_data[metadata][interval]": interval,
  });

  return json({ url: session.url ?? null });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
