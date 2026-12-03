import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

import {
  createReviewToken,
  resolveSiteUrl,
} from "../_shared/review-tokens.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  business_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  reward_id: z.string().uuid().nullable().optional(),
});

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

function safeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;

  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const internalSecret =
    Deno.env.get("REVIEW_INTERNAL_SECRET") ??
    Deno.env.get("MESSAGE_INTERNAL_SECRET") ??
    "";
  const supplied = req.headers.get("x-internal-secret") ?? "";
  if (!internalSecret || !safeEqual(internalSecret, supplied)) {
    return json({ error: "unauthorized" }, 401);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json({ error: "invalid_input", message: "Invalid token request." }, 400);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    return json({ error: "server_config" }, 500);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const input = parsed.data;

  const [{ data: business, error: businessError }, { data: customer, error: customerError }] =
    await Promise.all([
      admin
        .from("businesses")
        .select("id")
        .eq("id", input.business_id)
        .maybeSingle(),
      admin
        .from("customers")
        .select("id, business_id")
        .eq("id", input.customer_id)
        .maybeSingle(),
    ]);

  if (businessError || customerError) {
    console.error(
      "Review token relationship lookup failed:",
      businessError?.message ?? customerError?.message,
    );
    return json({ error: "server_error" }, 500);
  }

  if (!business || !customer || customer.business_id !== business.id) {
    return json(
      { error: "not_found", message: "Customer and business do not match." },
      404,
    );
  }

  if (input.reward_id) {
    const { data: reward, error: rewardError } = await admin
      .from("rewards")
      .select("id, business_id, customer_id")
      .eq("id", input.reward_id)
      .maybeSingle();

    if (rewardError) {
      console.error("Review token reward lookup failed:", rewardError.message);
      return json({ error: "server_error" }, 500);
    }

    if (
      !reward ||
      reward.business_id !== business.id ||
      reward.customer_id !== customer.id
    ) {
      return json(
        { error: "not_found", message: "Reward does not match this customer." },
        404,
      );
    }
  }

  try {
    const result = await createReviewToken(admin, {
      businessId: business.id,
      customerId: customer.id,
      rewardId: input.reward_id ?? null,
      siteUrl: resolveSiteUrl(req),
    });

    return json({
      token: result.token,
      url: result.url,
      expires_at: result.expires_at,
    });
  } catch (error) {
    console.error(
      "Review token creation failed:",
      error instanceof Error ? error.message : error,
    );
    return json({ error: "server_error" }, 500);
  }
});
