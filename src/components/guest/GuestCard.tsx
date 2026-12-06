import { BellPlus, ChevronRight, Gift, History, Plus, TrendingDown, UserRound } from "lucide-react";
import { toast } from "sonner";

import { PwaInstallBanner } from "@/components/guest/PwaInstallBanner";
import { GuestLoyaltyWallet } from "@/components/guest/GuestLoyalty";
import { RewardCard } from "@/components/rewards/RewardCard";
import StampCard from "@/components/StampCard";
import VisitHistory from "@/components/VisitHistory";
import type { GuestCatalogItem, GuestDashboardData, GuestTab } from "@/lib/guest";
import { formatGuestMoney, formatMemberSince } from "@/lib/guest";
import type {
  GuestEngagement,
  GuestFavorite,
  GuestRewardCatalogItem,
} from "@/lib/guestEngagement";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

type GuestCardProps = {
  data: GuestDashboardData;
  engagement?: GuestEngagement | null;
  catalogItems?: GuestCatalogItem[];
  onNavigate?: (tab: GuestTab) => void;
  onAddItem?: (item: GuestCatalogItem) => void;
  onToggleFavorite?: (item: GuestCatalogItem) => void;
  onSetAlert?: (itemId: string, patch: { alertRestock?: boolean; alertPriceDrop?: boolean }) => void;
  onRedeem?: (item: GuestRewardCatalogItem, idempotencyKey: string) => Promise<void>;
};

export function GuestCard({
  data,
  engagement,
  catalogItems = [],
  onNavigate,
  onAddItem,
  onToggleFavorite,
  onSetAlert,
  onRedeem,
}: GuestCardProps) {
  const { customer, business, stampCard, activeReward, visitHistory } = data;
  const brandColor = normalizeHexColor(business.brand_color);
  const textOnBrand = readableTextColor(brandColor);
  const catalogById = new Map(catalogItems.map((i) => [i.id, i]));
  const favoriteItems = (engagement?.favorites ?? []).flatMap((f) => {
    const item = catalogById.get(f.itemId);
    return item ? [{ fav: f as GuestFavorite, item }] : [];
  });

  return (
    <div className="space-y-3.5">
      <PwaInstallBanner />

      <button
        type="button"
        onClick={() => onNavigate?.("profile")}
        className="flex w-full items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        aria-label="Open your profile"
      >
        {engagement?.profile.photoUrl ? (
          <img src={engagement.profile.photoUrl} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: withAlpha(brandColor, 0.12), color: brandColor }}
          >
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-stone-950">
            {engagement?.profile.firstName ?? customer.firstName}
          </span>
          <span className="block truncate text-xs text-stone-400">
            {[
              engagement?.profile.favoriteTableOrRoom,
              engagement?.profile.dietaryPreferences?.length
                ? engagement.profile.dietaryPreferences.join(", ")
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Tap to add preferences"}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-stone-300" aria-hidden="true" />
      </button>

      {activeReward ? (
        <RewardCard
          business={business}
          reward={{
            code: activeReward.code,
            title: activeReward.title,
            description: activeReward.description,
            terms: activeReward.terms,
            status: activeReward.status,
            expires_at: activeReward.expiresAt,
          }}
          customerFirstName={customer.firstName}
          compact
          notchColor="#FAFAF9"
        />
      ) : (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-card">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
            <Gift className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-stone-950">
            No active reward yet
          </p>
          <p className="mt-1 text-xs leading-5 text-stone-500">
            Keep visiting {business.name} to unlock your next gift.
          </p>
        </section>
      )}

      {engagement && onRedeem ? (
        <GuestLoyaltyWallet
          engagement={engagement}
          brandColor={brandColor}
          onRedeem={onRedeem}
        />
      ) : null}

      {stampCard ? (
        <section>
          <StampCard
            stampsEarned={stampCard.stampsEarned}
            visitsRequired={stampCard.visitsRequired}
            stampsUntilNext={stampCard.stampsUntilNext}
            nextRewardTitle={stampCard.nextRewardTitle}
            brandColor={brandColor}
          />
        </section>
      ) : (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
          <p className="text-sm font-semibold text-stone-950">Visit progress</p>
          <p className="mt-1 text-xs leading-5 text-stone-500">
            {business.name} hasn't set up a stamp card yet. Your visits are still
            counted.
          </p>
        </section>
      )}

      {stampCard && stampCard.stampsUntilNext > 0 ? (
        <div
          className="rounded-2xl px-4 py-3"
          style={{ backgroundColor: withAlpha(brandColor, 0.08) }}
        >
          <p className="text-sm font-semibold text-stone-900">
            {stampCard.stampsUntilNext === 1
              ? `One more visit unlocks ${stampCard.nextRewardTitle}`
              : `${stampCard.stampsUntilNext} more visits unlock ${stampCard.nextRewardTitle}`}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-stone-600">
            Come back and show your code at the counter.
          </p>
        </div>
      ) : null}

      {engagement && favoriteItems.length > 0 ? (
        <section aria-label="Your favorites">
          <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Favorites & alerts
          </p>
          <ul className="space-y-2">
            {favoriteItems.map(({ fav, item }) => {
              const priceDropped =
                fav.priceAtSaveCents != null &&
                item.price_cents != null &&
                item.price_cents < fav.priceAtSaveCents;
              return (
                <li
                  key={fav.itemId}
                  className="rounded-2xl border border-stone-200 bg-white p-3 shadow-card"
                >
                  <div className="flex items-start gap-3">
                    {item.image_url ? (
                      <img src={item.image_url} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-stone-950">{item.name}</p>
                      <p className="text-xs text-stone-500">
                        {formatGuestMoney(item.price_cents, item.currency)}
                        {priceDropped ? (
                          <span className="ml-1 font-bold text-emerald-600">
                            ↓ was {formatGuestMoney(fav.priceAtSaveCents, item.currency)}
                          </span>
                        ) : null}
                        {item.stock_quantity != null && item.stock_quantity <= 5 ? (
                          <span className="ml-1 font-semibold text-amber-600">
                            · only {item.stock_quantity} left
                          </span>
                        ) : null}
                      </p>
                    </div>
                    {onAddItem ? (
                      <button
                        type="button"
                        onClick={() => onAddItem(item)}
                        aria-label={`Add ${item.name} to order`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                        style={{ backgroundColor: brandColor, color: textOnBrand }}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={fav.alertRestock}
                      onClick={() => onSetAlert?.(item.id, { alertRestock: !fav.alertRestock })}
                      className={
                        "inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                        (fav.alertRestock ? "border-transparent text-white" : "border-stone-200 bg-white text-stone-600")
                      }
                      style={fav.alertRestock ? { backgroundColor: brandColor, color: textOnBrand } : undefined}
                    >
                      <BellPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Restock alert
                    </button>
                    <button
                      type="button"
                      aria-pressed={fav.alertPriceDrop}
                      onClick={() => onSetAlert?.(item.id, { alertPriceDrop: !fav.alertPriceDrop })}
                      className={
                        "inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                        (fav.alertPriceDrop ? "border-transparent text-white" : "border-stone-200 bg-white text-stone-600")
                      }
                      style={fav.alertPriceDrop ? { backgroundColor: brandColor, color: textOnBrand } : undefined}
                    >
                      <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Price-drop alert
                    </button>
                    {onToggleFavorite ? (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleFavorite(item);
                          toast.success(`${item.name} removed from favorites`);
                        }}
                        className="inline-flex h-8 items-center rounded-full border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                        aria-label={`Remove ${item.name} from favorites`}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section>
        <div className="mb-2 flex items-center gap-1.5">
          <History className="h-3.5 w-3.5 text-stone-400" aria-hidden="true" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Visit history
          </p>
        </div>
        {visitHistory.length > 0 ? (
          <VisitHistory visits={visitHistory} />
        ) : (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-card">
            <p className="text-sm font-medium text-stone-700">No visits yet</p>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              Your first visit will show up here.
            </p>
          </div>
        )}
      </section>

      <p className="px-1 text-center text-[11px] leading-5 text-stone-400">
        Member since {formatMemberSince(customer.memberSince)} ·{" "}
        {customer.visitCount} {customer.visitCount === 1 ? "visit" : "visits"}
      </p>
    </div>
  );
}
