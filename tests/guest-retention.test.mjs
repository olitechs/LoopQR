// Retention logic tests — pure functions, no database:
//   node --test tests/guest-retention.test.mjs
// Node strips TypeScript types on import (see pos-providers.test.mjs).

import test from "node:test";
import assert from "node:assert/strict";

const { pointsForSpend, tierStanding, normalizeTiers } = await import(
  "../supabase/functions/_shared/loyalty.ts"
);
const { recommendItems } = await import("../src/lib/guestRecommendations.ts");

// ---------- loyalty points ----------

test("pointsForSpend floors by the configured rate", () => {
  assert.equal(pointsForSpend(15000, 100), 150);
  assert.equal(pointsForSpend(15999, 100), 159);
  assert.equal(pointsForSpend(99, 100), 0);
  assert.equal(pointsForSpend(0, 100), 0);
  assert.equal(pointsForSpend(-500, 100), 0);
});

test("pointsForSpend falls back to 1pt per 100 when rate is invalid", () => {
  assert.equal(pointsForSpend(250, 0), 2);
  assert.equal(pointsForSpend(250, Number.NaN), 2);
});

// ---------- tiers ----------

test("tierStanding picks the right tier and progress", () => {
  const bronze = tierStanding(0, null);
  assert.equal(bronze.tier.name, "Bronze");
  assert.equal(bronze.nextTier.name, "Silver");
  assert.equal(bronze.progress, 0);
  assert.equal(bronze.pointsToNextTier, 500);

  const halfway = tierStanding(250, null);
  assert.equal(halfway.tier.name, "Bronze");
  assert.equal(halfway.progress, 0.5);

  const gold = tierStanding(2500, null);
  assert.equal(gold.tier.name, "Gold");
  assert.equal(gold.nextTier.name, "Platinum");
  assert.equal(gold.pointsToNextTier, 2500);
});

test("tierStanding handles top tier and malformed tiers", () => {
  const top = tierStanding(99999, [{ name: "Only", min_lifetime_points: 0 }]);
  assert.equal(top.tier.name, "Only");
  assert.equal(top.nextTier, null);
  assert.equal(top.progress, 1);
  assert.equal(top.pointsToNextTier, null);

  assert.equal(normalizeTiers("junk").length, 4);
  assert.equal(normalizeTiers([]).length, 4);
  const unsorted = normalizeTiers([
    { name: "High", min_lifetime_points: 100 },
    { name: "Low", min_lifetime_points: 0 },
  ]);
  assert.deepEqual(unsorted.map((t) => t.name), ["Low", "High"]);
});

// ---------- recommendations ----------

const ITEMS = [
  { id: "a", name: "Grilled snapper", category: "Seafood", tags: ["popular"], allergens: ["fish"], featured: false },
  { id: "b", name: "Octopus starter", category: "Seafood", tags: [], allergens: [], featured: true },
  { id: "c", name: "Garden salad", category: "Fresh", tags: ["vegan"], allergens: [], featured: false },
  { id: "d", name: "Mystery bowl", category: "Fresh", tags: [], allergens: ["vegan"], featured: false },
];

test("recommendItems labels usual orders and favorites first", () => {
  const recs = recommendItems({
    items: ITEMS,
    orderFrequency: { a: 3 },
    favoriteIds: ["b"],
    dietaryPreferences: [],
    hour: 12,
  });
  assert.ok(recs.length >= 2);
  assert.equal(recs[0].item.id, "a");
  assert.equal(recs[0].label, "Your usual order");
  assert.ok(recs.some((r) => r.item.id === "b" && r.label === "From your favorites"));
});

test("recommendItems boosts dietary matches but not allergens", () => {
  const recs = recommendItems({
    items: ITEMS,
    orderFrequency: {},
    favoriteIds: [],
    dietaryPreferences: ["vegan"],
    hour: 12,
  });
  const ids = recs.map((r) => r.item.id);
  assert.ok(ids.includes("c"), "vegan-tagged salad should be recommended");
  assert.ok(!ids.includes("d"), "item listing vegan as allergen must not match");
});

test("recommendItems returns nothing when there is no signal", () => {
  const plain = [
    { id: "x", name: "Plain rice", category: "Mains", tags: [], allergens: [], featured: false },
  ];
  const recs = recommendItems({
    items: plain,
    orderFrequency: {},
    favoriteIds: [],
    dietaryPreferences: [],
    hour: 12,
  });
  assert.equal(recs.length, 0);
});
