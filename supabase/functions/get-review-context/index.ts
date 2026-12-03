import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

import { getReviewPlatforms } from "../_shared/reviews.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;

const bodySchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{32,128}$/, "Invalid review link."),
});

type Joined<T> = T | T[] | null;

type TokenRow = {
  id: string;
  business_id: string;
  customer_id: string;
  expires_at: string;
  used_at: string | null;
  businesses: Joined<{
    name: string;
    logo_url: string | null;
    brand_color: string;
    google_place_id: string | null;
    tripadvisor_url: string | null;
    yelp_url: string | null;
    review_platforms: string[] | null;
  }>;
  customers: Joined<{ first_name: string }>;
};

function first<T>(value: Joined<T>): T | null {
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

function businessDisplay(business: {
  name: string;
  logo_url: string | null;
  brand_color: string;
} | null) {
  return {
    name: business?.name ?? "the business",
    logo_url: business?.logo_url ?? null,
    brand_color: business?.brand_color ?? "#1C1917",
  };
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
    return json({
      valid: false,
      state: "invalid",
      error: "invalid_token",
      message: "This review link isn't valid.",
    });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
    return json({ error: "server_config" }, 500);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ipHash = await hashIp(getClientIp(req));
  const windowStart = new Date(Date.now() - RATE_WINDOW_MS).toISOString();

  const { count, error: countError } = await admin
    .from("function_rate_attempts")
    .select("id", { count: "exact", head: true })
    .eq("scope", "get-review-context")
    .eq("ip_hash", ipHash)
    .gte("created_at", windowStart);

  if (countError) {
    console.error("Review context rate limit failed:", countError.message);
    return json({ error: "server_error" }, 500);
  }

  if ((count ?? 0) >= RATE_LIMIT) {
    return json(
      {
        error: "rate_limited",
        message: "Too many requests. Please try again in a minute.",
      },
      429,
    );
  }

  const { error: attemptError } = await admin
    .from("function_rate_attempts")
    .insert({ scope: "get-review-context", ip_hash: ipHash });

  if (attemptError) {
    console.error("Review context rate limit insert failed:", attemptError.message);
    return json({ error: "server_error" }, 500);
  }

  const { data: row, error: tokenError } = await admin
    .from("review_tokens")
    .select(
      "id, business_id, customer_id, expires_at, used_at, businesses(name, logo_url, brand_color, google_place_id, tripadvisor_url, yelp_url, review_platforms), customers(first_name)",
    )
    .eq("token", parsed.data.token)
    .maybeSingle<TokenRow>();

  if (tokenError) {
    console.error("Review token lookup failed:", tokenError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!row) {
    return json(
      {
        valid: false,
        state: "invalid",
        error: "invalid_token",
        message: "This review link isn't valid.",
      },
      404,
    );
  }

  const business = first(row.businesses);
  const display = businessDisplay(business);

  if (Date.parse(row.expires_at) <= Date.now()) {
    return json({
      valid: false,
      state: "expired",
      business: display,
      message: "This review link has expired.",
    });
  }

  if (row.used_at) {
    return json({
      valid: false,
      state: "used",
      business: display,
      message: "We've already received feedback from this link.",
    });
  }

  const customer = first(row.customers);

  return json({
    valid: true,
    state: "valid",
    business: display,
    customer_first_name: customer?.first_name ?? "there",
    platforms: business ? getReviewPlatforms(business) : [],
    expires_at: row.expires_at,
  });
});
