// POS event processing. One implementation is shared by the public webhook, the
// dashboard simulator, retry runner, and reconciliation backfill.
//
// The visit/counters/win-back work is a single atomic SQL RPC (`apply_pos_event`)
// so webhook replays, retries, and backfills are idempotent. Reward redemption
// (reviews + referrals) stays best-effort after the atomic apply.

import { performRewardRedemption } from "../redemption.ts";
import { recordPosAudit } from "./audit.ts";
import {
  currentKeyVersion,
  decryptSecret,
  encryptSecret,
  keyVersionOf,
} from "./crypto.ts";
import { getPosProvider } from "./registry.ts";
import type { NormalizedPosEvent, PosConnection, PosProvider } from "./types.ts";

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
  location_id: string | null;
  provider_event_type: string | null;
  attempts: number;
  next_attempt_at: string | null;
  applied_at?: string | null;
  processing_started_at?: string | null;
  created_at: string;
}

interface RewardRow {
  id: string;
  code: string;
  status: "active" | "redeemed" | "expired";
  expires_at: string;
  redeemed_at: string | null;
  customer_id: string;
}

export interface ProcessResult {
  status: "processed" | "failed" | "ignored";
  matchedCustomerId: string | null;
  matchedRewardId: string | null;
  error: string | null;
  attempts?: number;
  retryAt?: string | null;
  duplicate?: boolean;
  currency?: string;
  locationId?: string | null;
}

const MAX_ATTEMPTS = 6;
const STALE_PROCESSING_MS = 5 * 60 * 1000;

async function loadConnection(
  db: DB,
  connectionId: string,
): Promise<PosConnection | null> {
  const { data, error } = await db
    .from("pos_connections")
    .select("*")
    .eq("id", connectionId)
    .maybeSingle<PosConnection>();
  if (error) {
    console.error("POS connection read failed:", error.message);
    return null;
  }
  return data ?? null;
}

async function refreshCredentials(
  db: DB,
  provider: PosProvider,
  connection: PosConnection,
  credentials: Record<string, unknown> | null,
): Promise<Record<string, unknown> | null> {
  if (!credentials || !provider.refresh) return credentials;
  try {
    const refreshed = await provider.refresh(connection, credentials);
    if (!refreshed) return credentials;
    const encrypted = await encryptSecret(JSON.stringify(refreshed));
    const version = currentKeyVersion();
    await db
      .from("pos_connections")
      .update({
        credentials_encrypted: encrypted,
        credential_key_version: version,
      })
      .eq("id", connection.id);
    connection.credentials_encrypted = encrypted;
    connection.credential_key_version = version;
    return refreshed;
  } catch (error) {
    console.error(
      "POS credential refresh failed:",
      error instanceof Error ? error.message : error,
    );
    return credentials;
  }
}

async function decryptCredentials(
  db: DB,
  connection: PosConnection,
): Promise<Record<string, unknown> | null> {
  const encrypted = connection.credentials_encrypted;
  if (!encrypted) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(await decryptSecret(encrypted)) as Record<string, unknown>;
  } catch (error) {
    console.error(
      "POS credential decrypt failed:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }

  // Lazy rotation: any read with an older key re-encrypts with the current key.
  try {
    const version = keyVersionOf(encrypted);
    const current = currentKeyVersion();
    if (version !== current) {
      const upgraded = await encryptSecret(JSON.stringify(parsed));
      await db
        .from("pos_connections")
        .update({
          credentials_encrypted: upgraded,
          credential_key_version: current,
        })
        .eq("id", connection.id);
      connection.credentials_encrypted = upgraded;
      connection.credential_key_version = current;
      await recordPosAudit(db, {
        businessId: connection.business_id,
        connectionId: connection.id,
        provider: connection.provider,
        action: "credentials_rotated",
        actorType: "system",
        detail: { from_version: version, to_version: current },
      });
    }
  } catch (error) {
    // Rotation is best-effort; decryption already succeeded.
    console.error(
      "POS credential rotation failed:",
      error instanceof Error ? error.message : error,
    );
  }

  return parsed;
}

async function claimEvent(db: DB, eventId: string): Promise<PosEventRow | null> {
  const { data: existing, error } = await db
    .from("pos_events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle<PosEventRow>();
  if (error || !existing) return null;

  // Never reprocess an already-applied event.
  if (existing.applied_at) return null;

  const claimedAt = Date.parse(existing.processing_started_at ?? existing.created_at ?? "");
  const staleProcessing =
    existing.status === "processing" &&
    !Number.isNaN(claimedAt) &&
    Date.now() - claimedAt > STALE_PROCESSING_MS;
  const retryable = ["pending", "failed"].includes(existing.status);
  if (!retryable && !staleProcessing) return null;
  if (
    existing.status === "failed" &&
    existing.next_attempt_at &&
    Date.parse(existing.next_attempt_at) > Date.now()
  ) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const { data: claimed, error: claimError } = await db
    .from("pos_events")
    .update({ status: "processing", processing_started_at: nowIso })
    .eq("id", eventId)
    .is("applied_at", null)
    .in("status", ["pending", "failed", "processing"])
    .select("*")
    .maybeSingle<PosEventRow>();
  if (claimError) {
    console.error("POS event claim failed:", claimError.message);
    return null;
  }
  return claimed ?? null;
}

async function markConnectionSuccess(
  db: DB,
  connection: PosConnection,
): Promise<void> {
  const now = new Date().toISOString();
  const nextStatus =
    connection.status === "error" ? "active" : connection.status;
  const { error } = await db
    .from("pos_connections")
    .update({
      status: nextStatus,
      last_event_at: now,
      last_success_at: now,
      last_error: null,
      last_error_at: null,
      consecutive_failures: 0,
    })
    .eq("id", connection.id);
  if (error) console.error("POS connection success update failed:", error.message);
}

async function markConnectionFailure(
  db: DB,
  connection: PosConnection,
  message: string,
): Promise<void> {
  const failures = Number(connection.consecutive_failures ?? 0) + 1;
  const nextStatus =
    connection.status === "disconnected"
      ? "disconnected"
      : failures >= 5
        ? "error"
        : connection.status;
  const { error } = await db
    .from("pos_connections")
    .update({
      status: nextStatus,
      last_error: message.slice(0, 500),
      last_error_at: new Date().toISOString(),
      consecutive_failures: failures,
    })
    .eq("id", connection.id);
  if (error) console.error("POS connection failure update failed:", error.message);
}

async function failEvent(
  db: DB,
  eventId: string,
  message: string,
): Promise<{ attempts: number; retryAt: string | null }> {
  try {
    const { data, error } = await db.rpc("fail_pos_event", {
      p_event_id: eventId,
      p_error: message,
      p_max_attempts: MAX_ATTEMPTS,
    });
    if (!error && data) {
      return {
        attempts: Number((data as { attempts?: number }).attempts ?? 0),
        retryAt: (data as { retry_at?: string | null }).retry_at ?? null,
      };
    }
    if (error && error.code !== "PGRST202" && error.code !== "42883") {
      console.error("POS fail RPC failed:", error.message);
    }
  } catch (error) {
    console.error(
      "POS fail RPC failed:",
      error instanceof Error ? error.message : error,
    );
  }

  // Pre-migration fallback: keep the event retryable without backoff data.
  await db
    .from("pos_events")
    .update({
      status: "failed",
      error: message.slice(0, 500),
      processed_at: null,
      last_error_at: new Date().toISOString(),
      processing_started_at: null,
    })
    .eq("id", eventId)
    .is("applied_at", null);
  return { attempts: 0, retryAt: null };
}

async function applyEvent(
  db: DB,
  eventId: string,
): Promise<{
  status: "processed" | "ignored";
  customerId: string | null;
  rewardId: string | null;
  duplicate: boolean;
  currency?: string;
  locationId?: string | null;
}> {
  const { data, error } = await db.rpc("apply_pos_event", {
    p_event_id: eventId,
  });
  if (error) throw new Error(`apply_pos_event_failed: ${error.message}`);

  const result = data as {
    status?: string;
    customer_id?: string | null;
    reward_id?: string | null;
    duplicate?: boolean;
    currency?: string;
    location_id?: string | null;
  } | null;

  if (!result || result.status === "not_found") {
    throw new Error("apply_pos_event_not_found");
  }

  return {
    status: result.status === "ignored" ? "ignored" : "processed",
    customerId: result.customer_id ?? null,
    rewardId: result.reward_id ?? null,
    duplicate: result.duplicate === true,
    currency: result.currency,
    locationId: result.location_id ?? null,
  };
}

async function redeemMatchedReward(
  db: DB,
  input: {
    businessId: string;
    customerId: string;
    rewardId: string;
    siteUrl: string;
  },
): Promise<{ note: string | null; redeemed: boolean }> {
  const { data: reward, error } = await db
    .from("rewards")
    .select("id, code, status, expires_at, redeemed_at, customer_id")
    .eq("id", input.rewardId)
    .maybeSingle<RewardRow>();
  if (error) return { note: `reward_lookup_${error.code ?? "failed"}`, redeemed: false };
  if (!reward) return { note: "reward_not_found", redeemed: false };
  if (reward.customer_id !== input.customerId) {
    return { note: "reward_customer_mismatch", redeemed: false };
  }
  if (reward.status === "redeemed") {
    return { note: null, redeemed: false };
  }
  if (reward.status === "expired") {
    return { note: "reward_expired", redeemed: false };
  }

  const outcome = await performRewardRedemption(db, {
    business: { id: input.businessId, slug: "", name: "" },
    reward,
    siteUrl: input.siteUrl,
    // The POS purchase already logged the visit.
    incrementVisit: false,
    queueReview: true,
    qualifyReferral: true,
  });
  if (!outcome.ok) {
    return {
      note:
        outcome.reason === "already_redeemed"
          ? null
          : `reward_${outcome.reason ?? "failed"}`,
      redeemed: false,
    };
  }
  return { note: null, redeemed: true };
}

export async function processPosEvent(
  db: DB,
  eventId: string,
  opts: { siteUrl?: string } = {},
): Promise<ProcessResult> {
  const claimed = await claimEvent(db, eventId);
  if (!claimed) {
    return {
      status: "ignored",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: null,
    };
  }

  const connection = await loadConnection(db, claimed.connection_id);
  if (!connection) {
    const failure = await failEvent(db, eventId, "connection_not_found");
    return {
      status: "failed",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: "connection_not_found",
      ...failure,
    };
  }

  const provider = getPosProvider(connection.provider);
  if (!provider) {
    const failure = await failEvent(db, eventId, "unknown_provider");
    return {
      status: "failed",
      matchedCustomerId: null,
      matchedRewardId: null,
      error: "unknown_provider",
      ...failure,
    };
  }

  let matchedCustomerId: string | null = claimed.matched_customer_id;
  let matchedRewardId: string | null = claimed.matched_reward_id;

  try {
    const decrypted = await decryptCredentials(db, connection);
    const credentials = await refreshCredentials(db, provider, connection, decrypted);
    connection.credentials = credentials;

    let normalized = claimed.raw;
    if (!normalized) throw new Error("missing_normalized_event");

    if (provider.enrichEvent) {
      const enriched = await provider.enrichEvent(normalized, connection);
      if (enriched) {
        normalized = enriched;
        const { error: updateError } = await db
          .from("pos_events")
          .update({
            raw: enriched,
            currency: enriched.currency,
            location_id: enriched.location_id ?? connection.location_id ?? null,
          })
          .eq("id", eventId);
        if (updateError) {
          console.warn("POS event enrichment update failed:", updateError.message);
        }
      }
    }

    const applied = await applyEvent(db, eventId);
    matchedCustomerId = applied.customerId;
    matchedRewardId = applied.rewardId;
    let note: string | null = null;
    let redeemed = false;

    if (
      applied.status === "processed" &&
      claimed.type === "purchase" &&
      applied.customerId &&
      applied.rewardId
    ) {
      const rewardOutcome = await redeemMatchedReward(db, {
        businessId: claimed.business_id,
        customerId: applied.customerId,
        rewardId: applied.rewardId,
        siteUrl: opts.siteUrl ?? Deno.env.get("SITE_URL") ?? "",
      });
      note = rewardOutcome.note;
      redeemed = rewardOutcome.redeemed;
    }

    if (note) {
      await db.from("pos_events").update({ error: note }).eq("id", eventId);
    }

    await markConnectionSuccess(db, connection);
    await recordPosAudit(db, {
      businessId: claimed.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action:
        applied.status === "ignored"
          ? "event_ignored"
          : redeemed
            ? "reward_redeemed"
            : "event_processed",
      actorType: "system",
      detail: {
        event_id: eventId,
        event_type: claimed.type,
        total_cents: claimed.total_cents,
        currency: applied.currency ?? claimed.currency,
        location_id: applied.locationId ?? claimed.location_id,
        status: applied.status,
        duplicate: applied.duplicate,
        reward_id: applied.rewardId,
      },
    });

    return {
      status: applied.status,
      matchedCustomerId,
      matchedRewardId,
      error: note,
      duplicate: applied.duplicate,
      currency: applied.currency ?? claimed.currency,
      locationId: applied.locationId ?? claimed.location_id,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "pos_processing_failed";
    console.error("POS event processing failed:", message);
    const failure = await failEvent(db, eventId, message);
    await markConnectionFailure(db, connection, message);
    await recordPosAudit(db, {
      businessId: claimed.business_id,
      connectionId: connection.id,
      provider: connection.provider,
      action: "event_failed",
      actorType: "system",
      detail: {
        event_id: eventId,
        event_type: claimed.type,
        error: message.slice(0, 200),
        attempts: failure.attempts,
        retry_at: failure.retryAt,
      },
    });
    return {
      status: "failed",
      matchedCustomerId,
      matchedRewardId,
      error: message,
      ...failure,
    };
  }
}
