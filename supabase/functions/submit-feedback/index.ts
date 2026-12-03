import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

import { messagingProvider } from "../_shared/messaging.ts";
import { resolveSiteUrl } from "../_shared/review-tokens.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000;

const bodySchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{32,128}$/, "Invalid review link."),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).nullable().optional(),
  contact_ok: z.boolean().optional(),
  service_rating: z.number().int().min(1).max(5).nullable().optional(),
  food_rating: z.number().int().min(1).max(5).nullable().optional(),
  atmosphere_rating: z.number().int().min(1).max(5).nullable().optional(),
  platform_clicked: z
    .enum(["google", "tripadvisor", "yelp", "facebook", "other"])
    .nullable()
    .optional(),
  honeypot: z.string().max(2000).optional(),
  website: z.string().max(2000).optional(),
});

type Joined<T> = T | T[] | null;

type TokenRow = {
  id: string;
  business_id: string;
  customer_id: string;
  reward_id: string | null;
  expires_at: string;
  used_at: string | null;
  businesses: Joined<{
    name: string;
    owner_email: string | null;
    owner_notify_low_ratings: boolean;
  }>;
  customers: Joined<{ first_name: string; phone: string }>;
};

type FeedbackRow = {
  id: string;
  rating: number;
  comment: string | null;
  contact_ok: boolean;
  platform_clicked: string | null;
  status: string;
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

function normalizeComment(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 2000) : null;
}

async function notifyOwnerOfLowRating(
  req: Request,
  business: { name: string; owner_email: string | null },
  customer: { first_name: string; phone: string },
  rating: number,
  comment: string | null,
  platformClicked: string | null,
): Promise<boolean> {
  if (!business.owner_email) {
    return false;
  }

  const siteUrl = resolveSiteUrl(req);
  const adminUrl = siteUrl ? `${siteUrl}/dashboard/reviews` : "/dashboard/reviews";
  const body = [
    `New low-rating feedback for ${business.name}.`,
    "",
    `Rating: ${rating} out of 5`,
    `Customer: ${customer.first_name}`,
    `Phone: ${customer.phone}`,
    `Comment: ${comment ?? "(no comment)"}`,
    `Platform clicked: ${platformClicked ?? "none"}`,
    "",
    `Review it in the dashboard: ${adminUrl}`,
  ].join("\n");

  try {
    await messagingProvider.sendEmail(
      business.owner_email,
      `Low rating (${rating}/5) for ${business.name}`,
      body,
    );
    return true;
  } catch (error) {
    console.error(
      "Owner low-rating email failed:",
      error instanceof Error ? error.message : error,
    );
    return false;
  }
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

  // Honeypot: pretend success without writing or notifying.
  if (
    typeof rawBody === "object" &&
    rawBody !== null &&
    (Boolean((rawBody as Record<string, unknown>).honeypot) ||
      Boolean((rawBody as Record<string, unknown>).website))
  ) {
    return json({ ok: true });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_input",
        message: parsed.error.issues[0]?.message ?? "Please check the feedback.",
      },
      400,
    );
  }

  const input = parsed.data;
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
    .eq("scope", "submit-feedback")
    .eq("ip_hash", ipHash)
    .gte("created_at", windowStart);

  if (countError) {
    console.error("Feedback rate limit failed:", countError.message);
    return json({ error: "server_error" }, 500);
  }

  if ((count ?? 0) >= RATE_LIMIT) {
    return json(
      {
        error: "rate_limited",
        message: "Too many feedback attempts. Please try again later.",
      },
      429,
    );
  }

  const { error: attemptError } = await admin
    .from("function_rate_attempts")
    .insert({ scope: "submit-feedback", ip_hash: ipHash });

  if (attemptError) {
    console.error("Feedback rate limit insert failed:", attemptError.message);
    return json({ error: "server_error" }, 500);
  }

  const { data: token, error: tokenError } = await admin
    .from("review_tokens")
    .select(
      "id, business_id, customer_id, reward_id, expires_at, used_at, businesses(name, owner_email, owner_notify_low_ratings), customers(first_name, phone)",
    )
    .eq("token", input.token)
    .maybeSingle<TokenRow>();

  if (tokenError) {
    console.error("Review token lookup failed:", tokenError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!token) {
    return json(
      { error: "invalid_token", message: "This review link isn't valid." },
      404,
    );
  }

  if (Date.parse(token.expires_at) <= Date.now()) {
    return json(
      { error: "expired", state: "expired", message: "This review link has expired." },
      410,
    );
  }

  const business = first(token.businesses);
  const customer = first(token.customers);
  if (!business || !customer) {
    console.error("Review token is missing its business or customer.");
    return json({ error: "server_error" }, 500);
  }

  const comment = normalizeComment(input.comment);
  const commentProvided = input.comment !== undefined;

  async function updateExistingFeedback(existing: FeedbackRow): Promise<Response> {
    if (existing.rating !== input.rating) {
      return json(
        {
          error: "rating_locked",
          message: "The rating can no longer be changed for this link.",
        },
        409,
      );
    }

    const update: Record<string, unknown> = {};
    if (commentProvided) update.comment = comment;
    if (input.contact_ok !== undefined) update.contact_ok = input.contact_ok;
    if (input.service_rating !== undefined) update.service_rating = input.service_rating;
    if (input.food_rating !== undefined) update.food_rating = input.food_rating;
    if (input.atmosphere_rating !== undefined) update.atmosphere_rating = input.atmosphere_rating;
    if (input.platform_clicked !== undefined) {
      update.platform_clicked = input.platform_clicked;
    }

    if (Object.keys(update).length) {
      const { error: updateError } = await admin
        .from("feedback")
        .update(update)
        .eq("id", existing.id);

      if (updateError) {
        console.error("Feedback update failed:", updateError.message);
        return json({ error: "server_error" }, 500);
      }
    }

    return json({
      ok: true,
      updated: true,
      rating: input.rating,
      low_rating: input.rating <= 3,
    });
  }

  // A token accepts one rating. Comments can still be corrected for 15 minutes.
  if (token.used_at) {
    const usedAge = Date.now() - Date.parse(token.used_at);
    if (usedAge > COMMENT_EDIT_WINDOW_MS) {
      return json(
        {
          error: "already_submitted",
          state: "used",
          message: "We've already received feedback from this link.",
        },
        409,
      );
    }

    const { data: existing, error: existingError } = await admin
      .from("feedback")
      .select("id, rating, comment, contact_ok, platform_clicked, status")
      .eq("token_id", token.id)
      .maybeSingle<FeedbackRow>();

    if (existingError) {
      console.error("Existing feedback lookup failed:", existingError.message);
      return json({ error: "server_error" }, 500);
    }

    if (existing) {
      return await updateExistingFeedback(existing);
    }
  }

  const contactOk = input.contact_ok ?? false;
  const platformClicked = input.platform_clicked ?? null;

  const { data: inserted, error: insertError } = await admin
    .from("feedback")
    .insert({
      business_id: token.business_id,
      customer_id: token.customer_id,
      reward_id: token.reward_id,
      token_id: token.id,
      rating: input.rating,
      comment,
      contact_ok: contactOk,
      platform_clicked: platformClicked,
      service_rating: input.service_rating ?? null,
      food_rating: input.food_rating ?? null,
      atmosphere_rating: input.atmosphere_rating ?? null,
      status: "new",
    })
    .select("id, rating, comment, contact_ok, platform_clicked, status")
    .maybeSingle<FeedbackRow>();

  if (insertError) {
    // A simultaneous submission won the race. Treat this as an edit only when
    // the rating matches and the original submission is still editable.
    if (insertError.code === "23505") {
      const { data: existing } = await admin
        .from("feedback")
        .select("id, rating, comment, contact_ok, platform_clicked, status")
        .eq("token_id", token.id)
        .maybeSingle<FeedbackRow>();

      if (existing) {
        return await updateExistingFeedback(existing);
      }
    }

    console.error("Feedback insert failed:", insertError.message);
    return json({ error: "server_error" }, 500);
  }

  const now = new Date().toISOString();
  const { error: usedError } = await admin
    .from("review_tokens")
    .update({ used_at: now })
    .eq("id", token.id)
    .is("used_at", null);

  if (usedError) {
    console.error("Review token used_at update failed:", usedError.message);
  }

  const lowRating = input.rating <= 3;
  let ownerNotified = false;

  if (lowRating && business.owner_notify_low_ratings && business.owner_email) {
    ownerNotified = await notifyOwnerOfLowRating(
      req,
      business,
      customer,
      input.rating,
      comment,
      platformClicked,
    );
  }

  return json({
    ok: true,
    updated: false,
    feedback_id: inserted?.id ?? null,
    rating: input.rating,
    low_rating: lowRating,
    owner_notified: ownerNotified,
  });
});
