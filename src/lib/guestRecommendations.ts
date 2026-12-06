// Personalized "for you" recommendations from data the guest already has:
// order history frequency, favorites, dietary preferences, featured tags,
// and time of day. Pure and deterministic so it can be unit-tested.

export type RecItem = {
  id: string;
  name: string;
  category: string | null;
  tags: string[];
  allergens: string[];
  featured: boolean;
  available?: boolean;
};

export type Recommendation<T extends RecItem = RecItem> = {
  item: T;
  label: string;
  score: number;
};

const POPULAR_PATTERN = /popular|best.?seller|favourite|favorite|signature/i;
const NEW_PATTERN = /^new\b|new arrival|seasonal/i;

export type RecommendInput<T extends RecItem = RecItem> = {
  items: T[];
  /** item_id -> times ordered (all-time, from guest order history) */
  orderFrequency: Record<string, number>;
  favoriteIds: string[];
  dietaryPreferences: string[];
  /** local hour 0-23; evening hours boost "Popular tonight" */
  hour?: number;
  limit?: number;
};

function norm(value: string): string {
  return value.trim().toLowerCase();
}

export function recommendItems<T extends RecItem>(
  input: RecommendInput<T>,
): Recommendation<T>[] {
  const limit = input.limit ?? 6;
  const prefs = input.dietaryPreferences.map(norm).filter(Boolean);
  const favorites = new Set(input.favoriteIds);
  const hour = input.hour ?? new Date().getHours();
  const evening = hour >= 17 || hour < 2;

  // Categories the guest orders from most (for "Because you ordered…" copy).
  const categoryById = new Map(input.items.map((i) => [i.id, i.category]));
  const categoryCounts = new Map<string, number>();
  for (const [itemId, count] of Object.entries(input.orderFrequency)) {
    const category = categoryById.get(itemId);
    if (category) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + count);
    }
  }
  const topCategory =
    [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const scored: Recommendation<T>[] = [];
  for (const item of input.items) {
    if (item.available === false) continue;
    const freq = input.orderFrequency[item.id] ?? 0;
    const isFav = favorites.has(item.id);
    const isFeatured = item.featured === true;
    const isPopular = item.tags.some((t) => POPULAR_PATTERN.test(t));
    const isNew = item.tags.some((t) => NEW_PATTERN.test(t));
    const sameTopCategory =
      topCategory !== null && item.category === topCategory && freq === 0;

    // Dietary match: preference token appears in tags/name/category, and the
    // item does not list that token as an allergen.
    const haystack = [item.name, item.category ?? "", ...item.tags].join(" ").toLowerCase();
    const allergenSet = new Set(item.allergens.map(norm));
    const dietaryMatch =
      prefs.length > 0 &&
      prefs.some((p) => haystack.includes(p) && !allergenSet.has(p));

    let score = 0;
    if (freq > 0) score += 3 + Math.min(4, freq);
    if (isFav) score += 4;
    if (dietaryMatch) score += 2;
    if (isFeatured) score += 2;
    if (isPopular) score += 2;
    if (isNew) score += 1;
    if (sameTopCategory) score += 1;
    if (evening && (isPopular || isFeatured)) score += 1;

    if (score <= 0) continue;

    let label = "You may like";
    if (freq >= 2) label = "Your usual order";
    else if (freq === 1) label = "You ordered this before";
    else if (isFav) label = "From your favorites";
    else if (evening && isPopular) label = "Popular tonight";
    else if (isNew) label = "New at this venue";
    else if (sameTopCategory && topCategory) label = `Because you ordered ${topCategory}`;

    scored.push({ item, label, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit);
}
