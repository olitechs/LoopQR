// Edge Function: referral-info (public)
// Returns ONLY the referrer's first name + friend reward title + counts.
// No phone/email/private data. Service role. No direct public RLS access.

import { createServiceRoleClient } from "../_shared/service-role.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";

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

  let body: { business_slug?: string; ref?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }

  const db = createServiceRoleClient();
  const slug = (body.business_slug ?? "").trim();
  const code = (body.ref ?? "").trim().toUpperCase();
  if (!slug || !code) return json({ valid: false });

  const { data: business } = await db.from("businesses").select("id").eq("slug", slug).maybeSingle();
  if (!business) return json({ valid: false });
  // Phase 8: server-side feature gate (referrals available on Growth+).
  const gate = await assertEntitlement(db, business.id, "referrals");
  if (!gate.allowed) return json({ valid: false, feature_locked: true, message: gate.locked_label ?? "Available on Growth" });

  const { data: referrer } = await db.from("customers").select("id, first_name").eq("business_id", business.id).eq("referral_code", code).maybeSingle();
  if (!referrer) return json({ valid: false });

  const { data: settings } = await db.from("referral_settings").select("enabled, friend_template_id").eq("business_id", business.id).maybeSingle();
  if (!settings?.enabled) return json({ valid: false });

  let friendRewardTitle: string | null = null;
  if (settings.friend_template_id) {
    const { data: template } = await db.from("reward_templates").select("title").eq("id", settings.friend_template_id).maybeSingle();
    friendRewardTitle = template?.title ?? null;
  }

  // referrer successful referral count (rewarded only); expose count, not identity
  const { count } = await db.from("referrals").select("*", { count: "exact", head: true }).eq("business_id", business.id).eq("referrer_id", referrer.id).eq("status", "rewarded");

  // first name only
  const firstName = String(referrer.first_name ?? "").trim().split(/\s+/)[0] || "A friend";
  return json({ valid: true, referrer_first_name: firstName, friend_reward_title: friendRewardTitle, referrer_count: count ?? 0 });
});
