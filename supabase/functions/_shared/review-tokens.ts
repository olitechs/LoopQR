/**
 * Shared review-token creation used by `create-review-token` and
 * `redeem-reward`. Keeping one implementation means both paths use the same
 * crypto randomness, expiry window, and idempotency rules.
 */

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";

const TOKEN_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const TOKEN_LENGTH = 48;
const TOKEN_TTL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReviewTokenResult {
  id: string;
  token: string;
  url: string;
  expires_at: string;
}

export interface CreateReviewTokenInput {
  businessId: string;
  customerId: string;
  rewardId?: string | null;
  siteUrl?: string;
}

/**
 * 48 characters from a 64-character URL-safe alphabet. Every byte maps to a
 * character with `byte & 63`, so each character is equally likely.
 */
export function generateReviewToken(length = TOKEN_LENGTH): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  let token = "";
  for (const byte of bytes) {
    token += TOKEN_ALPHABET[byte & 63];
  }
  return token;
}

export function reviewTokenExpiry(days = TOKEN_TTL_DAYS): string {
  return new Date(Date.now() + days * DAY_MS).toISOString();
}

export function reviewLink(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/feedback/${token}`;
}

export function resolveSiteUrl(req?: Request): string {
  const configured = Deno.env.get("SITE_URL")?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const origin = req?.headers.get("origin")?.trim();
  return origin ? origin.replace(/\/+$/, "") : "";
}

export async function createReviewToken(
  admin: SupabaseClient,
  input: CreateReviewTokenInput,
): Promise<ReviewTokenResult> {
  const siteUrl = (input.siteUrl ?? "").replace(/\/+$/, "");

  if (input.rewardId) {
    const { data: existing, error: existingError } = await admin
      .from("review_tokens")
      .select("id, token, expires_at")
      .eq("reward_id", input.rewardId)
      .maybeSingle();

    if (existingError) {
      throw new Error(existingError.message);
    }

    if (existing) {
      return {
        id: existing.id,
        token: existing.token,
        url: reviewLink(siteUrl, existing.token),
        expires_at: existing.expires_at,
      };
    }
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const token = generateReviewToken();
    const expiresAt = reviewTokenExpiry();

    const { data, error } = await admin
      .from("review_tokens")
      .insert({
        business_id: input.businessId,
        customer_id: input.customerId,
        reward_id: input.rewardId ?? null,
        token,
        expires_at: expiresAt,
      })
      .select("id, token, expires_at")
      .maybeSingle();

    if (!error && data) {
      return {
        id: data.id,
        token: data.token,
        url: reviewLink(siteUrl, data.token),
        expires_at: data.expires_at,
      };
    }

    if (error?.code === "23505" && input.rewardId) {
      // Another request created the token for this visit first. Reuse it.
      const { data: existing, error: recheckError } = await admin
        .from("review_tokens")
        .select("id, token, expires_at")
        .eq("reward_id", input.rewardId)
        .maybeSingle();

      if (recheckError) {
        throw new Error(recheckError.message);
      }

      if (existing) {
        return {
          id: existing.id,
          token: existing.token,
          url: reviewLink(siteUrl, existing.token),
          expires_at: existing.expires_at,
        };
      }
    }

    if (error?.code !== "23505") {
      throw new Error(error?.message ?? "Could not create a review token.");
    }
  }

  throw new Error("Review token generation exhausted its retries.");
}
