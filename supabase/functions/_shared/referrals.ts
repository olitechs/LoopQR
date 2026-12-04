// Shared referral logic. Server-side anti-abuse. No raw IP stored; salted hash.
import { assertEntitlement } from "./entitlements.ts";
// deno-lint-ignore no-explicit-any
type DB = any;

export interface ReferralSettingsRow {
  business_id: string;
  enabled: boolean;
  referrer_template_id: string | null;
  friend_template_id: string | null;
  trigger: "friend_signup" | "friend_first_redemption";
  max_rewards_per_referrer: number;
  message_copy: string | null;
}

export function normalizeEmail(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim().toLowerCase();
  return trimmed ? trimmed : null;
}

export function normalizePhone(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits ? `+${digits}` : null;
}

/** Salted hash; never store raw IP or device. */
export async function saltedHash(input: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${input}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function referralSalt(): string {
  return Deno.env.get("REFERRAL_SALT") ?? "loopqr-referral-salt";
}

async function logAbuse(db: DB, businessId: string | null, kind: string, keyHash: string): Promise<void> {
  try {
    await db.from("referral_abuse_log").insert({ business_id: businessId, kind, key_hash: keyHash, created_at: new Date().toISOString() });
  } catch { /* best-effort */ }
}

export async function recentDuplicateKey(db: DB, businessId: string, kind: string, keyHash: string, windowMs = 24 * 60 * 60 * 1000): Promise<boolean> {
  try {
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count } = await db.from("referral_abuse_log").select("*", { count: "exact", head: true }).eq("business_id", businessId).eq("kind", kind).eq("key_hash", keyHash).gte("created_at", since);
    return typeof count === "number" && count > 0;
  } catch { return false; }
}

export async function referrerRewardCount(db: DB, businessId: string, referrerId: string): Promise<number> {
  const { count } = await db.from("referrals").select("*", { count: "exact", head: true }).eq("business_id", businessId).eq("referrer_id", referrerId).eq("status", "rewarded");
  return count ?? 0;
}

/**
 * Called for a genuinely NEW customer. Creates a pending referral if `ref` is
 * valid + no self-referral + not already referred. Returns reason for rejection.
 */
export async function createReferralOnSignup(opts: {
  db: DB;
  businessId: string;
  ref: string | null | undefined;
  newCustomerId: string;
  newCustomerPhone: string | null;
  newCustomerEmail: string | null;
  ipHash: string | null;
  deviceKey: string | null;
}): Promise<{ created: boolean; status?: string; reject_reason?: string }> {
  const { db, businessId, ref, newCustomerId } = opts;
  const code = (ref ?? "").trim().toUpperCase();
  if (!code) return { created: false };

  const { data: settings } = await db.from("referral_settings").select("*").eq("business_id", businessId).maybeSingle();
  if (!settings?.enabled) return { created: false };
  // Phase 8: referrals feature gate.
  if (!(await assertEntitlement(db, businessId, "referrals")).allowed) return { created: false, reject_reason: "feature_locked" };

  // valid referral code owner in THIS business; expose only first name downstream
  const { data: referrer } = await db.from("customers").select("id, phone, email, referral_code, first_name").eq("business_id", businessId).eq("referral_code", code).maybeSingle();
  if (!referrer) {
    await logAbuse(db, businessId, "invalid", await saltedHash(code, referralSalt()));
    return { created: false, reject_reason: "invalid_code" };
  }

  // --- anti-abuse ---------------------------------------------------------
  // self-referral: same owner id, same phone, same normalized email
  const sameOwner = referrer.id === newCustomerId;
  const samePhone = normalizePhone(referrer.phone) && normalizePhone(referrer.phone) === normalizePhone(opts.newCustomerPhone);
  const sameEmail = normalizeEmail(referrer.email) && normalizeEmail(referrer.email) === normalizeEmail(opts.newCustomerEmail);
  if (sameOwner || samePhone || sameEmail) {
    await logAbuse(db, businessId, "self", await saltedHash(`self:${referrer.id}`, referralSalt()));
    // record rejected referral (a friend can only ever be referred once; rejected is fine)
    await db.from("referrals").insert({ business_id: businessId, referrer_id: referrer.id, friend_id: newCustomerId, status: "rejected", reject_reason: "self_referral", created_at: new Date().toISOString() }).select("id").maybeSingle();
    return { created: false, reject_reason: "self_referral" };
  }

  // same device / same IP-hash duplicate within 24h
  if (opts.ipHash && (await recentDuplicateKey(db, businessId, "ip", opts.ipHash))) {
    await logAbuse(db, businessId, "ip", opts.ipHash);
    await db.from("referrals").insert({ business_id: businessId, referrer_id: referrer.id, friend_id: newCustomerId, status: "rejected", reject_reason: "duplicate_ip", created_at: new Date().toISOString() }).select("id").maybeSingle();
    return { created: false, reject_reason: "duplicate_ip" };
  }
  if (opts.deviceKey) {
    const deviceHash = await saltedHash(opts.deviceKey, referralSalt());
    if (await recentDuplicateKey(db, businessId, "device", deviceHash)) {
      await logAbuse(db, businessId, "device", deviceHash);
      await db.from("referrals").insert({ business_id: businessId, referrer_id: referrer.id, friend_id: newCustomerId, status: "rejected", reject_reason: "duplicate_device", created_at: new Date().toISOString() }).select("id").maybeSingle();
      return { created: false, reject_reason: "duplicate_device" };
    }
    await logAbuse(db, businessId, "device", deviceHash);
  }
  if (opts.ipHash) await logAbuse(db, businessId, "ip", opts.ipHash);

  // cap: max_rewards_per_referrer (counting already-rewarded + pending)
  const cap = typeof settings.max_rewards_per_referrer === "number" ? settings.max_rewards_per_referrer : 10;
  const { count: already } = await db.from("referrals").select("*", { count: "exact", head: true }).eq("business_id", businessId).eq("referrer_id", referrer.id).neq("status", "rejected");
  if ((already ?? 0) >= cap) {
    await logAbuse(db, businessId, "cap", await saltedHash(referrer.id, referralSalt()));
    return { created: false, reject_reason: "cap_reached" };
  }

  // a friend can only ever be referred once per business (UNIQUE enforces; pre-check)
  const { data: existing } = await db.from("referrals").select("id").eq("business_id", businessId).eq("friend_id", newCustomerId).maybeSingle();
  if (existing) return { created: false, reject_reason: "already_referred" };

  // mark referred_by + create pending
  await db.from("customers").update({ referred_by_customer_id: referrer.id }).eq("id", newCustomerId);
  const { error } = await db.from("referrals").insert({ business_id: businessId, referrer_id: referrer.id, friend_id: newCustomerId, status: "pending", created_at: new Date().toISOString() }).select("id").maybeSingle();
  if (error) return { created: false, reject_reason: "duplicate" };

  return { created: true, status: "pending" };
}

/** Qualify a pending referral + issue rewards. Idempotent. */
export async function qualifyReferral(opts: {
  db: DB;
  businessId: string;
  friendId: string;
  issueReward: (businessId: string, customerId: string, templateId: string | null, firstName: string) => Promise<string | null>;
  firstNameFor: (id: string) => Promise<string>;
}): Promise<{ qualified: boolean }> {
  const { db, businessId, friendId } = opts;
  const { data: referral } = await db.from("referrals").select("*").eq("business_id", businessId).eq("friend_id", friendId).eq("status", "pending").maybeSingle();
  if (!referral) return { qualified: false };

  const { data: settings } = await db.from("referral_settings").select("*").eq("business_id", businessId).maybeSingle();
  if (!settings?.enabled) return { qualified: false };
  // Phase 8: referrals feature gate.
  if (!(await assertEntitlement(db, businessId, "referrals")).allowed) return { qualified: false };

  // re-check cap
  const cap = typeof settings.max_rewards_per_referrer === "number" ? settings.max_rewards_per_referrer : 10;
  const rewarded = await referrerRewardCount(db, businessId, referral.referrer_id);
  if (rewarded >= cap) {
    await db.from("referrals").update({ status: "rejected", reject_reason: "cap_reached" }).eq("id", referral.id);
    return { qualified: false };
  }

  // atomically claim
  const { data: claimed } = await db.from("referrals").update({ status: "qualified", qualified_at: new Date().toISOString() }).eq("id", referral.id).eq("status", "pending").select("id").maybeSingle();
  if (!claimed) return { qualified: false };

  const referrerReward = await opts.issueReward(businessId, referral.referrer_id, settings.referrer_template_id, await opts.firstNameFor(referral.referrer_id));
  const friendReward = await opts.issueReward(businessId, referral.friend_id, settings.friend_template_id, await opts.firstNameFor(referral.friend_id));

  await db.from("referrals").update({
    status: "rewarded",
    referrer_reward_id: referrerReward,
    friend_reward_id: friendReward,
    qualified_at: new Date().toISOString(),
  }).eq("id", referral.id);

  // increment referrer count
  try { await db.rpc("increment_referral_count", { p_customer_id: referral.referrer_id }); } catch { /* best-effort */ }

  return { qualified: true };
}
