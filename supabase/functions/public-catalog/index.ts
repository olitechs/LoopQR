// Edge Function: public-catalog
// Public read of a business's available catalog + assistant enabled flag.
// No public RLS access to catalog tables; this uses the service role and
// returns only safe display fields. No phone/email/secrets.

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

  let body: { business_slug?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const slug = (body.business_slug ?? "").trim();
  if (!slug) return json({ error: "missing_business" }, 400);

  const db = createServiceRoleClient();
  const { data: business } = await db.from("businesses").select("id, slug, business_type, name, whatsapp_number").eq("slug", slug).limit(1).maybeSingle();
  if (!business) return json({ error: "business_not_found" }, 404);

  const { data: settings } = await db.from("assistant_settings").select("enabled, assistant_name, greeting, allow_ordering").eq("business_id", business.id).maybeSingle();
  const { data: items } = await db
    .from("catalog_items")
    .select("id, category, name, description, price_cents, currency, tags, allergens, duration_minutes, available, image_url, featured, stock_quantity, variants")
    .eq("business_id", business.id)
    .eq("available", true)
    .order("sort_order", { ascending: true })
    .limit(500);

  return json({
    business_slug: business.slug ?? slug,
    business_type: business.business_type ?? "restaurant",
    business_name: business.name ?? "",
    whatsapp_number: business.whatsapp_number ?? null,
    enabled: settings?.enabled === true,
    assistant_name: settings?.assistant_name ?? "Menu assistant",
    greeting: settings?.greeting ?? null,
    allow_ordering: settings?.allow_ordering !== false,
    items: (items ?? []).map((it) => ({
      id: it.id,
      category: it.category,
      name: it.name,
      description: it.description,
      price_cents: typeof it.price_cents === "number" ? it.price_cents : null,
      currency: it.currency ?? "USD",
      tags: Array.isArray(it.tags) ? it.tags : [],
      allergens: Array.isArray(it.allergens) ? it.allergens : [],
      duration_minutes: typeof it.duration_minutes === "number" ? it.duration_minutes : null,
      image_url: it.image_url ?? null,
      featured: it.featured === true,
      stock_quantity: typeof it.stock_quantity === "number" ? it.stock_quantity : null,
      variants: Array.isArray(it.variants) ? it.variants : [],
    })),
  });
});
