// buy-sms-credits (owner only): one-time Checkout for SMS top-up packs.
// 500 / 1,000 / 2,500 credits. Credits are added by stripe-webhook only.
import { requireOwner } from "../_shared/billing-auth.ts";
import { siteUrl, stripeRequest } from "../_shared/stripe.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const PACKS = [500, 1000, 2500];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_id?: string; credits?: number } = {};
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const businessId = String(body.business_id ?? "").trim();
  const credits = Number(body.credits ?? 0);
  if (!businessId) return json({ error: "business_id_required" }, 400);
  if (!PACKS.includes(credits)) return json({ error: "invalid_pack", allowed: PACKS }, 400);

  const auth = await requireOwner(req, businessId);
  if (auth instanceof Response) return auth;
  const db = auth.db;

  const priceEnv = `STRIPE_PRICE_SMS_${credits}`;
  const priceId = Deno.env.get(priceEnv)?.trim() ?? "";

  const base = siteUrl() || "http://localhost:5173";
  const { data: sub } = await db.from("subscriptions").select("stripe_customer_id").eq("business_id", businessId).maybeSingle<{ stripe_customer_id: string | null }>();

  const params: Record<string, string> = {
    mode: "payment",
    client_reference_id: businessId,
    "success_url": `${base}/dashboard/billing?topup=success`,
    "cancel_url": `${base}/dashboard/billing?topup=cancelled`,
    "metadata[business_id]": businessId,
    "metadata[type]": "sms_topup",
    "metadata[credits]": String(credits),
    "line_items[0][quantity]": "1",
  };
  if (sub?.stripe_customer_id) params.customer = sub.stripe_customer_id;
  if (priceId) {
    params["line_items[0][price]"] = priceId;
  } else {
    // inline price fallback; no new paid service. Prefer env price IDs.
    params["line_items[0][price_data][currency]"] = "usd";
    params["line_items[0][price_data][unit_amount]"] = String(credits); // $0.01 per credit fallback
    params["line_items[0][price_data][product_data][name]"] = `${credits} SMS credits`;
  }

  const session = await stripeRequest("POST", "/v1/checkout/sessions", params);
  return json({ url: session.url ?? null });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
