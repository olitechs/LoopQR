// Shared loyalty math. Pure functions so they can be unit-tested in Node
// (tests/guest-retention.test.mjs) and reused by Edge Functions.

export type LoyaltyTier = {
  name: string;
  min_lifetime_points: number;
};

export const DEFAULT_TIERS: LoyaltyTier[] = [
  { name: "Bronze", min_lifetime_points: 0 },
  { name: "Silver", min_lifetime_points: 500 },
  { name: "Gold", min_lifetime_points: 2000 },
  { name: "Platinum", min_lifetime_points: 5000 },
];

/** Points earned for a spend total. centsPerPoint = minor units per point. */
export function pointsForSpend(totalCents: number, centsPerPoint: number): number {
  if (!Number.isFinite(totalCents) || totalCents <= 0) return 0;
  const rate = Number.isFinite(centsPerPoint) && centsPerPoint > 0 ? centsPerPoint : 100;
  return Math.floor(totalCents / rate);
}

export function normalizeTiers(raw: unknown): LoyaltyTier[] {
  if (!Array.isArray(raw) || raw.length === 0) return [...DEFAULT_TIERS];
  const tiers = raw
    .filter(
      (t): t is LoyaltyTier =>
        typeof t === "object" &&
        t !== null &&
        typeof (t as LoyaltyTier).name === "string" &&
        typeof (t as LoyaltyTier).min_lifetime_points === "number",
    )
    .map((t) => ({
      name: t.name.trim() || "Bronze",
      min_lifetime_points: Math.max(0, Math.floor(t.min_lifetime_points)),
    }))
    .sort((a, b) => a.min_lifetime_points - b.min_lifetime_points);
  return tiers.length > 0 ? tiers : [...DEFAULT_TIERS];
}

export type TierStanding = {
  tier: LoyaltyTier;
  nextTier: LoyaltyTier | null;
  /** 0..1 progress from current tier threshold to the next. 1 at top tier. */
  progress: number;
  pointsToNextTier: number | null;
};

export function tierStanding(lifetimePoints: number, rawTiers: unknown): TierStanding {
  const tiers = normalizeTiers(rawTiers);
  const lifetime = Math.max(0, Math.floor(lifetimePoints || 0));
  let current = tiers[0];
  for (const tier of tiers) {
    if (lifetime >= tier.min_lifetime_points) current = tier;
  }
  const next =
    tiers.find((t) => t.min_lifetime_points > current.min_lifetime_points) ?? null;
  if (!next) {
    return { tier: current, nextTier: null, progress: 1, pointsToNextTier: null };
  }
  const span = next.min_lifetime_points - current.min_lifetime_points;
  const into = lifetime - current.min_lifetime_points;
  const progress = span > 0 ? Math.min(1, Math.max(0, into / span)) : 1;
  return {
    tier: current,
    nextTier: next,
    progress,
    pointsToNextTier: Math.max(0, next.min_lifetime_points - lifetime),
  };
}
