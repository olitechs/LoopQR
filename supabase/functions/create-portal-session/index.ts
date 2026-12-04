// create-portal-session (owner only): Stripe Customer Portal URL.
// Update card, invoices, cancel. No card data touches our code.
import { requireOwner } from "../_shared/billing-auth.ts";
import { getSubscription } from "../_shared/entitlements.ts";
import { siteUrl, stripeRequest } from "../_shared/stripe.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_id?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const businessId = String(body.business_id ?? "").trim();
  if (!businessId) return json({ error: "business_id_required" }, 400);

  const auth = await requireOwner(req, businessId);
  if (auth instanceof Response) return auth;
  const sub = await getSubscription(auth.db, businessId);
  if (!sub?.stripe_customer_id) return json({ error: "no_stripe_customer" }, 409);

  const base = siteUrl() || "http://localhost:5173";
  const session = await stripeRequest("POST", "/v1/billing_portal/sessions", {
    customer: sub.stripe_customer_id,
    return_url: `${base}/dashboard/billing`,
  });
  return json({ url: session.url ?? null });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
