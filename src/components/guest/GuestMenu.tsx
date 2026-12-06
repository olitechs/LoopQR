import { useMemo, useState } from "react";
import {
  Check,
  Heart,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";

import type { GuestCatalog, GuestCatalogItem } from "@/lib/guest";
import { formatGuestMoney } from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

type GuestMenuProps = {
  catalog: GuestCatalog | null;
  loading: boolean;
  error: string | null;
  brandColor: string;
  cart: Record<string, number>;
  onAdd: (item: GuestCatalogItem) => void;
  onRetry: () => void;
  onAsk: () => void;
  favoritesById?: Record<string, unknown>;
  orderFrequency?: Record<string, number>;
  dietaryPreferences?: string[];
  onToggleFavorite?: (item: GuestCatalogItem) => void;
};

const POPULAR_PATTERN = /popular|best.?seller|favourite|favorite|signature/i;

function groupByCategory(
  items: GuestCatalogItem[],
): Array<{ category: string; items: GuestCatalogItem[] }> {
  const groups = new Map<string, GuestCatalogItem[]>();
  for (const item of items) {
    const key = item.category?.trim() || "Other";
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([category, list]) => ({
    category,
    items: list,
  }));
}

function matchesDietary(item: GuestCatalogItem, prefs: string[]): boolean {
  if (prefs.length === 0) return false;
  const haystack = [item.name, item.category ?? "", ...item.tags].join(" ").toLowerCase();
  const allergens = new Set(item.allergens.map((a) => a.trim().toLowerCase()));
  return prefs.some((p) => {
    const token = p.trim().toLowerCase();
    return token.length > 0 && haystack.includes(token) && !allergens.has(token);
  });
}

function ItemRow({
  item,
  brandColor,
  quantity,
  ordering,
  onAdd,
  isFavorite,
  usual,
  dietaryMatch,
  onToggleFavorite,
}: {
  item: GuestCatalogItem;
  brandColor: string;
  quantity: number;
  ordering: boolean;
  onAdd: (item: GuestCatalogItem) => void;
  isFavorite?: boolean;
  usual?: boolean;
  dietaryMatch?: boolean;
  onToggleFavorite?: (item: GuestCatalogItem) => void;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);

  return (
    <li className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-card">
      {item.image_url ? (
        <img
          src={item.image_url}
          alt=""
          loading="lazy"
          className="mt-0.5 h-14 w-14 shrink-0 rounded-xl object-cover"
        />
      ) : (
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-500">
          <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-stone-950">{item.name}</p>
        {item.description ? (
          <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-stone-500">
            {item.description}
          </p>
        ) : null}
        <p className="mt-1 text-xs font-semibold text-stone-700">
          {formatGuestMoney(item.price_cents, item.currency)}
          {item.duration_minutes
            ? ` · ${item.duration_minutes} min`
            : ""}
        </p>
        {item.tags.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {item.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-500"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
        {usual || dietaryMatch ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {usual ? (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: withAlpha(color, 0.14), color }}
              >
                Your usual order
              </span>
            ) : null}
            {dietaryMatch ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                Matches your preferences
              </span>
            ) : null}
          </div>
        ) : null}
        {item.variants.length > 0 ? (
          <div className="mt-1.5 space-y-0.5">
            {item.variants.slice(0, 3).map((variant, vi) => (
              <p key={vi} className="truncate text-[11px] text-stone-500">
                <span className="font-semibold">{variant.name ?? "Options"}:</span>{" "}
                {(variant.options ?? []).join(" · ")}
              </p>
            ))}
          </div>
        ) : null}
        {item.stock_quantity != null && item.stock_quantity <= 5 ? (
          <p className="mt-1 text-[11px] font-semibold text-amber-600">
            Only {item.stock_quantity} left
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5">
      {ordering ? (
        <button
          type="button"
          onClick={() => onAdd(item)}
          aria-label={`Add ${item.name} to order`}
          className="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
          style={{ backgroundColor: color, color: text }}
        >
          {quantity > 0 ? (
            <span className="flex items-center gap-0.5 text-xs">
              <Check className="h-3 w-3" aria-hidden="true" />
              {quantity}
            </span>
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      ) : (
        <span className="mt-1 shrink-0 text-[10px] font-medium text-stone-400">
          Ask our team
        </span>
      )}
      {onToggleFavorite ? (
        <button
          type="button"
          onClick={() => onToggleFavorite(item)}
          aria-label={isFavorite ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
          aria-pressed={Boolean(isFavorite)}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        >
          <Heart
            className="h-4 w-4"
            style={{ color: isFavorite ? color : "#A8A29E", fill: isFavorite ? color : "transparent" }}
            aria-hidden="true"
          />
        </button>
      ) : null}
      </div>
    </li>
  );
}

export function GuestMenu({
  catalog,
  loading,
  error,
  brandColor,
  cart,
  onAdd,
  onRetry,
  onAsk,
  favoritesById = {},
  orderFrequency = {},
  dietaryPreferences = [],
  onToggleFavorite,
}: GuestMenuProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);

  const items = catalog?.items ?? [];
  const categories = useMemo(() => groupByCategory(items), [items]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== "All" && (item.category?.trim() || "Other") !== category) {
        return false;
      }
      if (!needle) return true;
      return [
        item.name,
        item.category ?? "",
        item.description ?? "",
        ...item.tags,
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [items, query, category]);

  const popular = useMemo(() => {
    const featured = items.filter((item) => item.featured);
    const byTag = items.filter((item) =>
      item.tags.some((tag) => POPULAR_PATTERN.test(tag)),
    );
    const seen = new Set<string>();
    return [...featured, ...byTag]
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .slice(0, 4);
  }, [items]);

  const grouped = useMemo(() => groupByCategory(filtered), [filtered]);
  const ordering = catalog?.allow_ordering !== false;

  if (loading) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading menu">
        <div className="h-10 animate-pulse rounded-2xl bg-stone-200/70" />
        <div className="grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="h-20 animate-pulse rounded-2xl bg-stone-200/70"
            />
          ))}
        </div>
        <div className="h-24 animate-pulse rounded-2xl bg-stone-200/70" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <p className="text-sm font-semibold text-stone-950">
          Couldn't load the menu
        </p>
        <p className="mt-1 text-xs leading-5 text-stone-500">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-xs font-semibold text-stone-700 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      </div>
    );
  }

  if (!catalog || items.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-semibold text-stone-950">
          The menu isn't available yet
        </p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          {catalog
            ? "This business hasn't published any items. Ask the team what's available today."
            : "We couldn't load this business's catalog. Check back soon."}
        </p>
        <button
          type="button"
          onClick={onAsk}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          Ask the concierge
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search dishes…"
          aria-label="Search the menu"
          className="h-11 w-full rounded-2xl border border-stone-200 bg-white pl-10 pr-3 text-sm text-stone-900 shadow-card placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        />
      </div>

      <section>
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Categories
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setCategory("All")}
            aria-pressed={category === "All"}
            className={
              "flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
              (category === "All"
                ? "border-stone-900 bg-stone-900 text-white"
                : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50")
            }
          >
            <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold">All items</span>
              <span
                className={
                  "block text-[10px] " +
                  (category === "All" ? "text-white/60" : "text-stone-400")
                }
              >
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
            </span>
          </button>
          {categories.map((group) => (
            <button
              key={group.category}
              type="button"
              onClick={() => setCategory(group.category)}
              aria-pressed={category === group.category}
              className={
                "flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                (category === group.category
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50")
              }
            >
              <UtensilsCrossed className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold">
                  {group.category}
                </span>
                <span
                  className={
                    "block text-[10px] " +
                    (category === group.category
                      ? "text-white/60"
                      : "text-stone-400")
                  }
                >
                  {group.items.length}{" "}
                  {group.items.length === 1 ? "item" : "items"}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {popular.length > 0 && category === "All" && !query.trim() ? (
        <section>
          <div className="mb-2 flex items-center gap-1.5">
            <Sparkles
              className="h-3.5 w-3.5"
              style={{ color }}
              aria-hidden="true"
            />
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Featured today
            </p>
          </div>
          <ul className="space-y-2">
            {popular.map((item) => (
              <ItemRow
                key={`popular-${item.id}`}
                item={item}
                brandColor={color}
                quantity={cart[item.id] ?? 0}
                ordering={ordering}
                onAdd={onAdd}
                isFavorite={Boolean(favoritesById[item.id])}
                usual={(orderFrequency[item.id] ?? 0) >= 2}
                dietaryMatch={matchesDietary(item, dietaryPreferences)}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            {query.trim() ? "Search results" : "Full menu"}
          </p>
          <span className="text-[10px] font-medium text-stone-400">
            {filtered.length} {filtered.length === 1 ? "item" : "items"}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-card">
            <p className="text-sm font-semibold text-stone-950">
              Nothing matches "{query.trim()}"
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Try another search or ask the concierge.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategory("All");
              }}
              className="mt-3 text-xs font-semibold underline underline-offset-4"
              style={{ color }}
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {grouped.map((group) => (
              <div key={group.category}>
                <p className="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">
                  {group.category}
                </p>
                <ul className="space-y-2">
                  {group.items.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      brandColor={color}
                      quantity={cart[item.id] ?? 0}
                      ordering={ordering}
                      onAdd={onAdd}
                      isFavorite={Boolean(favoritesById[item.id])}
                      usual={(orderFrequency[item.id] ?? 0) >= 2}
                      dietaryMatch={matchesDietary(item, dietaryPreferences)}
                      onToggleFavorite={onToggleFavorite}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {!ordering ? (
        <p
          className="rounded-2xl px-3 py-2 text-xs leading-5 text-stone-600"
          style={{ backgroundColor: withAlpha(color, 0.08) }}
        >
          Online ordering is turned off for this business. Please ask the team
          to order.
        </p>
      ) : null}
    </div>
  );
}
