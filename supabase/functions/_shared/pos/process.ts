// POS event processing. One implementation is shared by the public webhook and
// the dashboard simulator, so both have identical side effects.

import { performRewardRedemption, resetWinback } from "../redemption.ts";
import type { NormalizedPosEvent } from "./types.ts";

// deno-lint-ignore no-explicit-any
type DB = any;

interface PosEventRow {
  id: string;
  business_id: string;
  connection_id: string;
  external_id: string;
  type: "purchase" | "refund";
  total_cents: number;
  currency: string;
  raw: NormalizedPosEvent | null;
  status: string;
  matched_customer_id: string | null;
  matched_reward_id: string | null;
}

export interface ProcessResult {
  status: "processed" | "failed" | "ignored";
  matchedCustomerId: string | null;
  matchedRewardId: string | null;
  error: string | null;
}

function normalizePhone(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits ? `+${digits}` : null;
}

function normalizeEmail(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim().toLowerCase();
  return trimmed || null;
}

async function findCustomer(
  db: DB,
  businessId: string,
  event: NormalizedPosEvent,
): Promise<{ id: string; phone: string; email: string | null } | null> {
  const phone = normalizePhone(event.customer_phone);
  const email = normalizeEmail(event.customer_email);

  if (phone) {
    const { data } = await db
      .from("customers")
      .select("id, phone, email")
      .eq("business_id", businessId)
      .eq("phone", phone)
      .maybeSingle();
    if (data) return data;
  }

  if (email) {
    const { data } = await db
      .from("customers")
      .select("id, phone, email")
      .eq("business_id", businessId)
      .ilike("email", email)
      .maybeSingle();
    if (data) return data;
  }

  return null;
}

async function findReward(
  db: DB,
  businessId: string,
  code: string | null | undefined,
): Promise<{
  id: string;
  code: string;
  status: "active" | "redeemed" | "expired";
  expires_at: string;
  redeemed_at: string | null;
  customer_id: string;
} | null> {
  const trimmed = (code ?? "").trim().toUpperCase();
  if (!trimmed) return null;
  const { data } = await db
    .from("rewards")
    .select("id, code, status, expires_at, redeemed_at, customer_id")
    .eq("business_id", businessId)
    .eq("code", trimmed)
    .maybeSingle();
  return data ?? null;
}

async function adjustLifetimeSpend(
  db: DB,
  customerId: string,
  deltaCents: number,
): Promise<void> {
  const { data } = await db
    .from("customers")
    .select("lifetime_spend_cents")
    .eq("id", customerId)
    .maybeSingle<{ lifetime_spend_cents: number | null }>();
  const current = Number(data?.lifetime_spend_cents ?? 0);
  const next = Math.max(0, current + deltaCents);
  const { error } = await db
    .from("customers")
    .update({ lifetime_spend_cents: next })
    .eq("id", customerId);
  if (error) {
    throw new Error(`lifetime_spend_update_failed: ${error.message}`);
  }
}

async function insertVisit(
  db: DB,
  row: {
    business_id: string;
    customer_id: string;
    amount_cents: number | null;
    occurred_at: string;
    pos_event_id: string;
  },
): Promise<void> {
  const { error } = await db.from("visits").insert({
    ...row,
    source: "pos",
  });
  // A unique index on pos_event_id makes this a no-op on replay.
  if (error && error.code !== "23505") {
    throw new Error(`visit_insert_failed: ${error.message}`);
  }
}

function markFailed(db: DB, eventId: string, message: string): Promise<unknown> {
  return db
    .from("pos_events")
    .update({
      status: "failed",
      error: message.slice(0, 500),
      processed_at: new Date().toISOString(),
    })
    .eq("id", eventId);
}

export async function processPosEvent(
  db: DB,
  eventId: string,
  opts: { siteUrl?: string } = {},
): Promise<ProcessResult> {
  const { data: claimed, error: claimError } = await db
    .from("pos_events")
    .update({ status: "processing" })
    .eq("id", eventId)
    .eq("status", "pending")
    .select(
      "id, business_id, connection_id, external_id, type, total_cents, currency, raw, status, matched_customer_id, matched_reward_id",
    )
    .maybeSingle<PosEventRow>();

  if (claimError) {
    console.error("POS event claim failed:", claimError.message);
    return {
      status: "failed",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: claimError.message,
    };
  }

  if (!claimed) {
    // Already processed or currently being processed by another invocation.
    return {
      status: "ignored",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: null,
    };
  }

  const event = claimed.raw;
  if (!event) {
    await markFailed(db, eventId, "missing_normalized_event");
    return {
      status: "failed",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: "missing_normalized_event",
    };
  }

  let matchedCustomerId: string | null = null;
  let matchedRewardId: string | null = null;
  let note: string | null = null;

  try {
    let customer = await findCustomer(db, claimed.business_id, event);
    const reward = await findReward(db, claimed.business_id, event.reward_code);

    // A reward code is also a valid customer identifier.
    if (!customer && reward) {
      const { data } = await db
        .from("customers")
        .select("id, phone, email")
        .eq("id", reward.customer_id)
        .maybeSingle();
      customer = data ?? null;
    }

    if (customer) matchedCustomerId = customer.id;
    if (reward) matchedRewardId = reward.id;

    const occurredAt = event.occurred_at ?? new Date().toISOString();

    if (claimed.type === "refund") {
      if (!customer) {
        note = "customer_not_found";
      } else {
        await insertVisit(db, {
          business_id: claimed.business_id,
          customer_id: customer.id,
          amount_cents: -Math.abs(claimed.total_cents),
          occurred_at: occurredAt,
          pos_event_id: claimed.id,
        });
        await adjustLifetimeSpend(db, customer.id, -Math.abs(claimed.total_cents));
      }
    } else {
      if (!customer) {
        note = "customer_not_found";
      } else {
        await insertVisit(db, {
          business_id: claimed.business_id,
          customer_id: customer.id,
          amount_cents: Math.abs(claimed.total_cents),
          occurred_at: occurredAt,
          pos_event_id: claimed.id,
        });

        const { data: customerRow } = await db
          .from("customers")
          .select("visit_count, lifetime_spend_cents")
          .eq("id", customer.id)
          .maybeSingle<{
            visit_count: number | null;
            lifetime_spend_cents: number | null;
          }>();

        const { error: customerError } = await db
          .from("customers")
          .update({
            visit_count: (customerRow?.visit_count ?? 1) + 1,
            last_seen_at: new Date().toISOString(),
            last_visit_at: occurredAt,
            lifetime_spend_cents:
              Number(customerRow?.lifetime_spend_cents ?? 0) +
              Math.abs(claimed.total_cents),
          })
          .eq("id", customer.id);

        if (customerError) {
          throw new Error(`customer_update_failed: ${customerError.message}`);
        }

        // New purchase = the win-back clock restarts.
        await resetWinback(db, customer.id);

        if (reward) {
          if (reward.customer_id !== customer.id) {
            note = "reward_customer_mismatch";
          } else {
            const outcome = await performRewardRedemption(db, {
              business: {
                id: claimed.business_id,
                slug: "",
                name: "",
              },
              reward,
              siteUrl: opts.siteUrl ?? Deno.env.get("SITE_URL") ?? "",
              // The purchase above already logged this visit.
              incrementVisit: false,
              queueReview: true,
              qualifyReferral: true,
            });
            if (!outcome.ok) {
              note = `reward_${outcome.reason ?? "failed"}`;
            }
          }
        }
      }
    }

    const finalStatus: ProcessResult["status"] =
      note === "customer_not_found" ? "ignored" : "processed";

    const { error: completeError } = await db
      .from("pos_events")
      .update({
        status: finalStatus,
        matched_customer_id: matchedCustomerId,
        matched_reward_id: matchedRewardId,
        error: note,
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventId);

    if (completeError) {
      throw new Error(`event_complete_failed: ${completeError.message}`);
    }

    await db
      .from("pos_connections")
      .update({ last_event_at: new Date().toISOString() })
      .eq("id", claimed.connection_id);

    return {
      status: finalStatus,
      matchedCustomerId,
      matchedRewardId,
      error: note,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "pos_processing_failed";
    console.error("POS event processing failed:", message);
    await markFailed(db, eventId, message);
    return {
      status: "failed",
      matchedCustomerId,
      matchedRewardId,
      error: message,
    };
  }
}
