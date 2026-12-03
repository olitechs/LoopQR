// Edge Function: track-review-link
// Records an external review-link click separately from confirmed reviews.
// No reward incentive; no gating; public links available to everyone.
// Validates destination belongs to a business + is enabled; only https URLs.

import { createServiceRoleClient } from "../_shared/service-role.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: { business_slug?: string; destination_id?: string; platform_name?: string; customer_token?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }

  const db = createServiceRoleClient();
  const slug = (body.business_slug ?? "").trim();
  if (!slug) return json({ error: "missing_business" }, 400);

  const { data: business } = await db.from("businesses").select("id").eq("slug", slug).limit(1).maybeSingle();
  if (!business) return json({ error: "business_not_found" }, 404);

  let destinationId: string | null = body.destination_id ?? null;
  let platformName: string | null = body.platform_name ?? null;
  let reviewUrl: string | null = null;

  if (destinationId) {
    const { data: dest } = await db.from("review_destinations").select("id, platform_name, review_url, is_enabled").eq("id", destinationId).eq("business_id", business.id).maybeSingle();
    if (!dest || dest.is_enabled !== true) return json({ error: "destination_not_found" }, 404);
    platformName = dest.platform_name ?? platformName;
    reviewUrl = dest.review_url ?? null;
    if (reviewUrl && !/^https:\/\//i.test(reviewUrl)) return json({ error: "invalid_url" }, 400);
  }

  // best-effort customer linkage via a secure token (never trust raw ids)
  let customerId: string | null = null;
  // (customer_token resolution intentionally not trusting client-provided ids; left null)

  await db.from("review_link_events").insert({
    business_id: business.id,
    customer_id: customerId,
    destination_id: destinationId,
    platform_name: platformName,
    clicked_at: new Date().toISOString(),
  });

  // separately track on feedback platform_clicked is NOT set here; clicks are
  // separate from confirmed reviews.
  return json({ ok: true, url: reviewUrl });
});
