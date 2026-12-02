import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;

const bodySchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/, "Invalid reward code."),
});

type RewardStatus = "active" | "redeemed" | "expired";

type RewardRow = {
  id: string;
  code: string;
  status: RewardStatus;
  expires_at: string;
  redeemed_at: string | null;
  customers: { first_name: string } | { first_name: string }[] | null;
  businesses:
    | { name: string; logo_url: string | null; brand_color: string }
    | { name: string; logo_url: string | null; brand_color: string }[]
    | null;
  reward_templates:
    | { title: string; description: string | null; terms: string | null }
    | {
        title: string;
        description: string | null;
        terms: string | null;
      }[]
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
    return json({ error: "invalid_input", message: "Invalid reward code." }, 400);
  }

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
  const windowStart = new Date(Date.now() - RATE_WINDOW_MS).toISOString();

  const { count, error: countError } = await admin
    .from("function_rate_attempts")
    .select("id", { count: "exact", head: true })
    .eq("scope", "get-reward")
    .eq("ip_hash", ipHash)
    .gte("created_at", windowStart);

  if (countError) {
    console.error("Get-reward rate limit failed:", countError.message);
    return json({ error: "server_error" }, 500);
  }

  if ((count ?? 0) >= RATE_LIMIT) {
    return json(
      {
        error: "rate_limited",
        message: "Too many lookups. Please try again in a minute.",
      },
      429,
    );
  }

  const { error: attemptError } = await admin
    .from("function_rate_attempts")
    .insert({ scope: "get-reward", ip_hash: ipHash });

  if (attemptError) {
    console.error("Get-reward rate limit insert failed:", attemptError.message);
    return json({ error: "server_error" }, 500);
  }

  const { data: reward, error: rewardError } = await admin
    .from("rewards")
    .select(
      "id, code, status, expires_at, redeemed_at, customers(first_name), businesses(name, logo_url, brand_color), reward_templates(title, description, terms)",
    )
    .eq("code", parsed.data.code)
    .maybeSingle<RewardRow>();

  if (rewardError) {
    console.error("Reward lookup failed:", rewardError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!reward) {
    return json(
      { error: "not_found", message: "Reward not found." },
      404,
    );
  }

  const business = first(reward.businesses);
  const template = first(reward.reward_templates);
  const customer = first(reward.customers);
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

  return json({
    business: {
      name: business?.name ?? "LoopQR",
      logo_url: business?.logo_url ?? null,
      brand_color: business?.brand_color ?? "#1C1917",
    },
    reward: {
      code: reward.code,
      title: template?.title ?? "Your reward",
      description: template?.description ?? null,
      terms: template?.terms ?? null,
      status,
      expires_at: reward.expires_at,
      redeemed_at: reward.redeemed_at,
    },
    customer_first_name: customer?.first_name ?? "there",
  });
});
