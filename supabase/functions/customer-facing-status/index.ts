// customer-facing-status (public; by business slug). Printed QR codes never break.
// Expired trial / canceled keep customer pages working 14 days; then polite unavailable.
// No new customer-facing feature; no secrets.
import { createServiceRoleClient } from "../_shared/service-role.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_slug?: string; business_id?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const db = createServiceRoleClient();

  let businessId = String(body.business_id ?? "").trim();
  const slug = String(body.business_slug ?? "").trim();
  if (!businessId && slug) {
    const { data } = await db.from("businesses").select("id").eq("slug", slug).maybeSingle<{ id: string }>();
    businessId = data?.id ?? "";
  }
  if (!businessId) return json({ allowed: true }); // can't determine; don't break customers

  const { data } = await db.rpc("customer_facing_allowed", { p_business_id: businessId });
  const allowed = data === true;
  return json({ allowed, message: allowed ? null : "This offer is temporarily unavailable." });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
