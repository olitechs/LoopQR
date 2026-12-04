import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import bcrypt from "npm:bcryptjs@2.4.3";
import { z } from "npm:zod@3.24.1";

import { resolveSiteUrl } from "../_shared/review-tokens.ts";
import { issueRewardFor } from "../_shared/issue-reward.ts";
import {
  performRewardRedemption,
  type RedemptionReward,
} from "../_shared/redemption.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PIN_FAILURE_LIMIT = 5;
const PIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

const bodySchema = z.object({
  business_slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid business slug."),
  pin: z.string().trim().regex(/^\d{4,8}$/, "Enter your staff PIN."),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/, "Invalid reward code."),
  action: z.enum(["lookup", "redeem"]),
});

type RewardStatus = "active" | "redeemed" | "expired";

type RewardRow = RedemptionReward & {
  template_id: string | null;
  customers: { first_name: string } | { first_name: string }[] | null;
  reward_templates:
    | { title: string }
    | { title: string }[]
    | null;
};

function first<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  return (
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

async function hashIp(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_input",
        message:
          parsed.error.issues[0]?.message ?? "Please check the details.",
      },
      400,
    );
  }

  const input = parsed.data;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
    return json({ error: "server_config" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ipHash = await hashIp(getClientIp(req));
  const failureWindowStart = new Date(
    Date.now() - PIN_FAILURE_WINDOW_MS,
  ).toISOString();

  const { count: failureCount, error: failureCountError } = await admin
    .from("function_rate_attempts")
    .select("id", { count: "exact", head: true })
    .eq("scope", "redeem-reward")
    .eq("ip_hash", ipHash)
    .eq("success", false)
    .gte("created_at", failureWindowStart);

  if (failureCountError) {
    console.error("PIN rate limit failed:", failureCountError.message);
    return json({ error: "server_error" }, 500);
  }

  if ((failureCount ?? 0) >= PIN_FAILURE_LIMIT) {
    return json(
      {
        error: "pin_rate_limited",
        message:
          "Too many incorrect PIN attempts. Please try again in 15 minutes.",
      },
      429,
    );
  }

  async function recordPinFailure(): Promise<void> {
    const { error } = await admin
      .from("function_rate_attempts")
      .insert({ scope: "redeem-reward", ip_hash: ipHash, success: false });

    if (error) {
      console.error("PIN failure insert failed:", error.message);
    }
  }

  const { data: business, error: businessError } = await admin
    .from("businesses")
    .select("id, slug, name, business_type, staff_pin_hash")
    .eq("slug", input.business_slug)
    .maybeSingle<{
      id: string;
      slug: string;
      name: string;
      business_type: string;
      staff_pin_hash: string | null;
    }>();

  if (businessError) {
    console.error("Business lookup failed:", businessError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!business) {
    return json(
      { error: "business_not_found", message: "Business not found." },
      404,
    );
  }

  if (!business.staff_pin_hash) {
    await recordPinFailure();
    return json(
      { error: "incorrect_pin", message: "Incorrect PIN." },
      401,
    );
  }

  let pinMatches = false;
  try {
    pinMatches = await bcrypt.compare(input.pin, business.staff_pin_hash);
  } catch (error) {
    console.error("PIN verification failed:", error);
    return json({ error: "server_error" }, 500);
  }

  if (!pinMatches) {
    await recordPinFailure();
    return json(
      { error: "incorrect_pin", message: "Incorrect PIN." },
      401,
    );
  }

  const { data: reward, error: rewardError } = await admin
    .from("rewards")
    .select(
      "id, code, status, expires_at, redeemed_at, customer_id, template_id, customers(first_name), reward_templates(title)",
    )
    .eq("code", input.code)
    .eq("business_id", business.id)
    .maybeSingle<RewardRow>();

  if (rewardError) {
    console.error("Reward lookup failed:", rewardError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!reward) {
    return json(
      {
        error: "not_found",
        message: "No reward with that code at this business.",
      },
      404,
    );
  }

  const template = first(reward.reward_templates);
  const customer = first(reward.customers);
  const customerFirstName = customer?.first_name ?? "there";
  const rewardTitle = template?.title ?? "Reward";

  let status = reward.status;
  if (status === "active" && Date.parse(reward.expires_at) <= Date.now()) {
    const { error: expireError } = await admin
      .from("rewards")
      .update({ status: "expired" })
      .eq("id", reward.id)
      .eq("status", "active");

    if (expireError) {
      console.error("Expiring reward failed:", expireError.message);
    }
    status = "expired";
  }

  const rewardSummary = {
    code: reward.code,
    title: rewardTitle,
    status,
    expires_at: reward.expires_at,
    redeemed_at: reward.redeemed_at,
    customer_first_name: customerFirstName,
  };

  if (input.action === "lookup") {
    return json({
      action: "lookup",
      business: { slug: business.slug, name: business.name },
      reward: rewardSummary,
    });
  }

  const outcome = await performRewardRedemption(admin, {
    business,
    reward: { ...reward, status },
    siteUrl: resolveSiteUrl(req),
    incrementVisit: true,
  });

  if (!outcome.ok) {
    if (outcome.reason === "already_redeemed") {
      return json(
        {
          error: "already_redeemed",
          message: "Already redeemed.",
          redeemed_at: outcome.redeemedAt ?? null,
        },
        409,
      );
    }
    if (outcome.reason === "expired") {
      return json(
        {
          error: "expired",
          message: "This reward has expired.",
          expires_at: outcome.expiresAt ?? reward.expires_at,
        },
        410,
      );
    }
    return json({ error: "server_error" }, 500);
  }

  // Phase 5: auto-issue a milestone reward when a stamp-card cycle completes.
  // Runs only after atomic redeem + visit_count increment succeed. Best-effort.
  try {
    const { data: updatedCustomer } = await admin
      .from("customers")
      .select("visit_count, business_id")
      .eq("id", reward.customer_id)
      .maybeSingle<{ visit_count: number; business_id: string }>();

    if (updatedCustomer) {
      const { data: template } = await admin
        .from("reward_templates")
        .select("id, visits_required, milestone_title, milestone_description")
        .eq("id", reward.template_id ?? "")
        .eq("active", true)
        .maybeSingle<{ id: string; visits_required: number | null; milestone_title: string | null; milestone_description: string | null }>();

      let milestoneTemplate = template ?? null;
      if (!milestoneTemplate) {
        const { data: fallback } = await admin
          .from("reward_templates")
          .select("id, visits_required, milestone_title, milestone_description")
          .eq("business_id", updatedCustomer.business_id)
          .eq("active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle<{ id: string; visits_required: number | null; milestone_title: string | null; milestone_description: string | null }>();
        milestoneTemplate = fallback ?? null;
      }

      const visitsRequired = milestoneTemplate?.visits_required ?? null;
      if (
        milestoneTemplate &&
        visitsRequired != null &&
        visitsRequired > 0 &&
        updatedCustomer.visit_count > 0 &&
        updatedCustomer.visit_count % visitsRequired === 0
      ) {
        await issueRewardFor(
          admin,
          updatedCustomer.business_id,
          reward.customer_id,
          milestoneTemplate.id,
          customerFirstName,
        );
      }
    }
  } catch (error) {
    // Milestone issuance must never block redemption.
    console.error("Milestone reward issuance failed:", error instanceof Error ? error.message : error);
  }

  return json({
    action: "redeem",
    business: { slug: business.slug, name: business.name },
    reward: {
      ...rewardSummary,
      status: "redeemed",
      redeemed_at: outcome.redeemedAt,
    },
  });
});
