// Shared reward-redemption pipeline.
//
// Both the staff scanner (`redeem-reward`) and the POS pipeline call this so a
// redemption behaves identically: one atomic status update, visit counters,
// review-request queueing, and referral qualification.
//
// The POS path passes `incrementVisit: false` because the purchase already
// logged the visit; it still passes `queueReview: true` and
// `qualifyReferral: true` so automations fire exactly as before.

import { createReviewToken } from "./review-tokens.ts";
import { qualifyReferral } from "./referrals.ts";
import { issueRewardFor } from "./issue-reward.ts";

// deno-lint-ignore no-explicit-any
type DB = any;

const DAY_MS = 24 * 60 * 60 * 1000;

export type RewardStatus = "active" | "redeemed" | "expired";

export interface RedemptionReward {
  id: string;
  code: string;
  status: RewardStatus;
  expires_at: string;
  redeemed_at: string | null;
  customer_id: string;
}

export interface RedemptionBusiness {
  id: string;
  slug: string;
  name: string;
}

export interface RedemptionOutcome {
  ok: boolean;
  reason?: "already_redeemed" | "expired" | "server_error";
  redeemedAt?: string | null;
  expiresAt?: string;
}

function delayFromNow(value: number, unit: string): string {
  const multiplier =
    unit === "minutes"
      ? 60_000
      : unit === "hours"
        ? 60 * 60_000
        : DAY_MS;
  return new Date(Date.now() + Math.max(0, value) * multiplier).toISOString();
}

/**
 * A new visit resets the win-back cycle. Queued win-back rows are keyed by the
 * old last_visit_at, so remove them before the runner can send a stale nudge.
 */
export async function resetWinback(db: DB, customerId: string): Promise<void> {
  const { error } = await db
    .from("message_log")
    .delete()
    .eq("customer_id", customerId)
    .eq("automation_key", "winback")
    .eq("status", "queued");

  if (error) {
    console.error("Win-back reset failed:", error.message);
  }
}

/**
 * Queue one review request per active channel for this redemption. send-message
 * still applies consent, opt-outs, channel settings, and quiet hours.
 */
export async function queueReviewRequests(
  db: DB,
  input: {
    business: RedemptionBusiness;
    customerId: string;
    rewardId: string;
    customer: { phone: string; email: string | null } | null;
    siteUrl: string;
  },
): Promise<void> {
  if (!input.customer) {
    return;
  }

  try {
    const reviewToken = await createReviewToken(db, {
      businessId: input.business.id,
      customerId: input.customerId,
      rewardId: input.rewardId,
      siteUrl: input.siteUrl,
    });

    const [
      { data: automations, error: automationError },
      { data: templates, error: templateError },
    ] = await Promise.all([
      db
        .from("automations")
        .select("channel, delay_value, delay_unit")
        .eq("business_id", input.business.id)
        .eq("key", "review_request")
        .eq("active", true),
      db
        .from("message_templates")
        .select("channel, body")
        .eq("business_id", input.business.id)
        .eq("key", "review_request")
        .eq("active", true),
    ]);

    if (automationError || templateError) {
      console.error(
        "Review request lookup failed:",
        automationError?.message ?? templateError?.message,
      );
      return;
    }

    if (!automations?.length || !templates?.length) {
      return;
    }

    const templatesByChannel = new Map(
      templates.map((item: { channel: string; body: string }) => [
        item.channel,
        item.body,
      ]),
    );

    const queueRows = automations.flatMap(
      (automation: {
        channel: string;
        delay_value: number;
        delay_unit: string;
      }) => {
        const templateBody = templatesByChannel.get(automation.channel);
        const toAddress =
          automation.channel === "sms"
            ? input.customer!.phone
            : automation.channel === "email"
              ? input.customer!.email
              : null;

        if (!templateBody || !toAddress) {
          return [];
        }

        return [
          {
            business_id: input.business.id,
            customer_id: input.customerId,
            automation_key: "review_request",
            channel: automation.channel,
            to_address: toAddress,
            // Resolve the link now so the token stays stable across retries.
            body: templateBody.replace(
              /\{\{review_link\}\}/g,
              reviewToken.url,
            ),
            status: "queued",
            reference_id: input.rewardId,
            next_attempt_at: delayFromNow(
              automation.delay_value,
              automation.delay_unit,
            ),
          },
        ];
      },
    );

    if (queueRows.length) {
      const { error: queueError } = await db.from("message_log").upsert(
        queueRows,
        {
          onConflict: "customer_id,automation_key,channel,reference_id",
          ignoreDuplicates: true,
        },
      );

      if (queueError) {
        console.error("Review request queue failed:", queueError.message);
      }
    }
  } catch (error) {
    console.error(
      "Review request queueing failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

/**
 * Qualify a pending referral on the friend's first redemption. Best-effort:
 * referral failures must never block the redemption itself.
 */
export async function qualifyReferralForRedemption(
  db: DB,
  businessId: string,
  customerId: string,
): Promise<void> {
  try {
    const { data: settings } = await db
      .from("referral_settings")
      .select("trigger, enabled")
      .eq("business_id", businessId)
      .maybeSingle();

    if (
      !settings?.enabled ||
      (settings.trigger ?? "friend_first_redemption") !==
        "friend_first_redemption"
    ) {
      return;
    }

    const { data: friend } = await db
      .from("customers")
      .select("id, referred_by_customer_id")
      .eq("id", customerId)
      .maybeSingle();

    if (!friend?.referred_by_customer_id) {
      return;
    }

    await qualifyReferral({
      db,
      businessId,
      friendId: customerId,
      issueReward: (bId, cId, tId, name) =>
        issueRewardFor(db, bId, cId, tId, name),
      firstNameFor: async (id) => {
        const { data } = await db
          .from("customers")
          .select("first_name")
          .eq("id", id)
          .maybeSingle();
        return data?.first_name ?? "";
      },
    });
  } catch (error) {
    console.error(
      "Referral qualification failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

/**
 * Atomically redeem a loaded reward and run every downstream effect.
 */
export async function performRewardRedemption(
  db: DB,
  input: {
    business: RedemptionBusiness;
    reward: RedemptionReward;
    siteUrl: string;
    incrementVisit: boolean;
    queueReview?: boolean;
    qualifyReferral?: boolean;
    now?: string;
  },
): Promise<RedemptionOutcome> {
  const now = input.now ?? new Date().toISOString();
  const reward = input.reward;
  let status = reward.status;

  if (status === "active" && Date.parse(reward.expires_at) <= Date.now()) {
    const { error: expireError } = await db
      .from("rewards")
      .update({ status: "expired" })
      .eq("id", reward.id)
      .eq("status", "active");

    if (expireError) {
      console.error("Expiring reward failed:", expireError.message);
    }
    status = "expired";
  }

  if (status === "redeemed") {
    return {
      ok: false,
      reason: "already_redeemed",
      redeemedAt: reward.redeemed_at,
    };
  }

  if (status === "expired") {
    return {
      ok: false,
      reason: "expired",
      expiresAt: reward.expires_at,
    };
  }

  const { data: updated, error: updateError } = await db
    .from("rewards")
    .update({ status: "redeemed", redeemed_at: now })
    .eq("id", reward.id)
    .eq("status", "active")
    .gt("expires_at", now)
    .select("id, redeemed_at")
    .maybeSingle<{ id: string; redeemed_at: string }>();

  if (updateError) {
    console.error("Reward redemption failed:", updateError.message);
    return { ok: false, reason: "server_error" };
  }

  if (!updated) {
    // Lost a race: another request redeemed or expired it first.
    const { data: current } = await db
      .from("rewards")
      .select("status, redeemed_at, expires_at")
      .eq("id", reward.id)
      .maybeSingle<{
        status: RewardStatus;
        redeemed_at: string | null;
        expires_at: string;
      }>();

    if (current?.status === "redeemed") {
      return {
        ok: false,
        reason: "already_redeemed",
        redeemedAt: current.redeemed_at,
      };
    }

    return {
      ok: false,
      reason: "expired",
      expiresAt: current?.expires_at ?? reward.expires_at,
    };
  }

  const redeemedAt = updated.redeemed_at;

  const { data: customerRow, error: customerReadError } = await db
    .from("customers")
    .select("visit_count, phone, email")
    .eq("id", reward.customer_id)
    .maybeSingle<{
      visit_count: number;
      phone: string;
      email: string | null;
    }>();

  if (customerReadError) {
    console.error("Customer visit read failed:", customerReadError.message);
  } else if (customerRow && input.incrementVisit) {
    const { error: customerUpdateError } = await db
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
    } else {
      const { error: visitError } = await db.from("visits").insert({
        business_id: input.business.id,
        customer_id: reward.customer_id,
        source: "reward_redemption",
        amount_cents: null,
        occurred_at: now,
      });
      if (visitError) {
        console.error("Redemption visit insert failed:", visitError.message);
      }
      await resetWinback(db, reward.customer_id);
    }
  }

  if (input.queueReview !== false) {
    await queueReviewRequests(db, {
      business: input.business,
      customerId: reward.customer_id,
      rewardId: reward.id,
      customer: customerRow ?? null,
      siteUrl: input.siteUrl,
    });
  }

  if (input.qualifyReferral !== false) {
    await qualifyReferralForRedemption(
      db,
      input.business.id,
      reward.customer_id,
    );
  }

  return { ok: true, redeemedAt };
}
