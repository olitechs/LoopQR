import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import bcrypt from "npm:bcryptjs@2.4.3";
import { z } from "npm:zod@3.24.1";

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

type RewardRow = {
  id: string;
  code: string;
  status: RewardStatus;
  expires_at: string;
  redeemed_at: string | null;
  customer_id: string;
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
    .select("id, slug, name, staff_pin_hash")
    .eq("slug", input.business_slug)
    .maybeSingle<{
      id: string;
      slug: string;
      name: string;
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
      "id, code, status, expires_at, redeemed_at, customer_id, customers(first_name), reward_templates(title)",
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
  let redeemedAt = reward.redeemed_at;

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
    redeemed_at: redeemedAt,
    customer_first_name: customerFirstName,
  };

  if (input.action === "lookup") {
    return json({
      action: "lookup",
      business: { slug: business.slug, name: business.name },
      reward: rewardSummary,
    });
  }

  if (status === "redeemed") {
    return json(
      {
        error: "already_redeemed",
        message: "Already redeemed.",
        redeemed_at: redeemedAt,
      },
      409,
    );
  }

  if (status === "expired") {
    return json(
      {
        error: "expired",
        message: "This reward has expired.",
        expires_at: reward.expires_at,
      },
      410,
    );
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await admin
    .from("rewards")
    .update({ status: "redeemed", redeemed_at: now })
    .eq("id", reward.id)
    .eq("status", "active")
    .gt("expires_at", now)
    .select("id, code, status, expires_at, redeemed_at")
    .maybeSingle<{
      id: string;
      code: string;
      status: RewardStatus;
      expires_at: string;
      redeemed_at: string;
    }>();

  if (updateError) {
    console.error("Reward redemption failed:", updateError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!updated) {
    // Someone else redeemed or the reward expired between the lookup and the
    // write. Return the current state instead of pretending it succeeded.
    const { data: current } = await admin
      .from("rewards")
      .select("status, redeemed_at, expires_at")
      .eq("id", reward.id)
      .maybeSingle<{
        status: RewardStatus;
        redeemed_at: string | null;
        expires_at: string;
      }>();

    if (current?.status === "redeemed") {
      return json(
        {
          error: "already_redeemed",
          message: "Already redeemed.",
          redeemed_at: current.redeemed_at,
        },
        409,
      );
    }

    return json(
      {
        error: "expired",
        message: "This reward has expired.",
        expires_at: current?.expires_at ?? reward.expires_at,
      },
      410,
    );
  }

  redeemedAt = updated.redeemed_at;

  const { data: customerRow, error: customerReadError } = await admin
    .from("customers")
    .select("visit_count")
    .eq("id", reward.customer_id)
    .maybeSingle<{ visit_count: number }>();

  if (customerReadError) {
    console.error("Customer visit read failed:", customerReadError.message);
  } else if (customerRow) {
    const { error: customerUpdateError } = await admin
      .from("customers")
      .update({
        visit_count: (customerRow.visit_count ?? 1) + 1,
        last_seen_at: now,
        last_visit_at: now,
      })
      .eq("id", reward.customer_id);

    if (customerUpdateError) {
      console.error(
        "Customer visit update failed:",
        customerUpdateError.message,
      );
    }
  }

  return json({
    action: "redeem",
    business: { slug: business.slug, name: business.name },
    reward: {
      ...rewardSummary,
      status: "redeemed",
      redeemed_at: redeemedAt,
    },
  });
});
