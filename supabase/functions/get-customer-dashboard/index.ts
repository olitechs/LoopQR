// get-customer-dashboard (public, token-authenticated). Never returns phone/email.
// token = HMAC-SHA256(customerId|expiresAt ISO, DASHBOARD_TOKEN_SECRET) hex.
// 90-day expiry; constant-time compare; no anon table read.
import { verifyDashboardToken } from "../_shared/dashboardToken.ts";
import { createServiceRoleClient } from "../_shared/service-role.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

type Business = { name: string; logo_url: string | null; brand_color: string; slug: string };
type RewardTemplate = {
  id: string;
  title: string;
  description: string | null;
  terms: string | null;
  visits_required: number | null;
  milestone_title: string | null;
  milestone_description: string | null;
};
type Reward = {
  id: string;
  code: string;
  status: "active" | "redeemed" | "expired";
  issued_at: string;
  expires_at: string;
  redeemed_at: string | null;
  template_id: string | null;
  reward_templates:
    | { title: string; description: string | null; terms: string | null }
    | { title: string; description: string | null; terms: string | null }[]
    | null;
};

function first<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const url = new URL(req.url);
  const token = url.searchParams.get("token")?.trim() ?? "";
  if (!token) return json({ error: "Missing token" }, 400);

  const db = createServiceRoleClient();

  const { data: customer, error } = await db
    .from("customers")
    .select(`
      id, first_name, visit_count, last_seen_at, last_visit_at, created_at,
      dashboard_token, dashboard_token_expires_at, business_id,
      businesses ( name, logo_url, brand_color, slug )
    `)
    .eq("dashboard_token", token)
    .maybeSingle<{
      id: string;
      first_name: string;
      visit_count: number;
      last_seen_at: string;
      last_visit_at: string | null;
      created_at: string;
      dashboard_token: string;
      dashboard_token_expires_at: string;
      business_id: string;
      businesses: Business | Business[] | null;
    }>();

  if (error || !customer) return json({ error: "Not found" }, 404);

  const expiresAt = new Date(customer.dashboard_token_expires_at);
  const isValid = verifyDashboardToken(token, customer.id, expiresAt);
  if (!isValid) return json({ error: "Token expired or invalid" }, 401);

  const business = first(customer.businesses) ?? { name: "LoopQR", logo_url: null, brand_color: "#1C1917", slug: "" };

  // Pick the active template for the stamp-card mechanic. No template = no stamps.
  const { data: templateRow } = await db
    .from("reward_templates")
    .select("id,title,description,terms,visits_required,milestone_title,milestone_description")
    .eq("business_id", customer.business_id)
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<RewardTemplate>();

  const { data: rewards } = await db
    .from("rewards")
    .select(`
      id, code, status, issued_at, expires_at, redeemed_at, template_id,
      reward_templates ( title, description, terms )
    `)
    .eq("customer_id", customer.id)
    .order("issued_at", { ascending: false });

  const rewardList = (rewards ?? []) as Reward[];
  const now = Date.now();

  const activeReward =
    rewardList.find((r) => r.status === "active" && Date.parse(r.expires_at) > now) ?? null;
  const activeTemplate = activeReward ? first(activeReward.reward_templates) : null;

  // visit_count is a redemption-visit count. stampsEarned cycles within visits_required.
  const visitsRequired = templateRow?.visits_required ?? null;
  let stampCard: null | {
    visitsRequired: number;
    stampsEarned: number;
    stampsUntilNext: number;
    nextRewardTitle: string;
    nextRewardDescription: string;
  } = null;
  if (visitsRequired && visitsRequired > 0) {
    const total = Math.max(0, customer.visit_count ?? 0);
    const stampsEarned = total % visitsRequired === 0 && total > 0 ? visitsRequired : total % visitsRequired;
    stampCard = {
      visitsRequired,
      stampsEarned,
      stampsUntilNext: Math.max(0, visitsRequired - stampsEarned),
      nextRewardTitle:
        templateRow?.milestone_title ?? templateRow?.title ?? "Your next reward",
      nextRewardDescription:
        templateRow?.milestone_description ?? templateRow?.description ?? "",
    };
  }

  const redeemed = rewardList
    .filter((r) => r.status === "redeemed" && r.redeemed_at)
    .sort((a, b) => Date.parse(a.redeemed_at ?? "") - Date.parse(b.redeemed_at ?? ""));
  const visitHistory = redeemed.map((r, i) => ({
    visitNumber: i + 1,
    date: r.redeemed_at,
    rewardCode: r.code,
    rewardTitle: first(r.reward_templates)?.title ?? "Reward",
  })).reverse().slice(0, 10);

  return json({
    customer: {
      firstName: customer.first_name,
      visitCount: customer.visit_count,
      memberSince: customer.created_at,
      lastVisit: customer.last_visit_at ?? customer.last_seen_at,
    },
    business,
    stampCard,
    activeReward: activeReward
      ? {
          code: activeReward.code,
          status: activeReward.status,
          issuedAt: activeReward.issued_at,
          expiresAt: activeReward.expires_at,
          title: activeTemplate?.title ?? templateRow?.title ?? "Your reward",
          description: activeTemplate?.description ?? null,
          terms: activeTemplate?.terms ?? null,
        }
      : null,
    visitHistory,
    allRewards: rewardList.map((r) => ({
      code: r.code,
      status: r.status,
      issuedAt: r.issued_at,
      expiresAt: r.expires_at,
      redeemedAt: r.redeemed_at,
    })),
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
