import { useMemo } from "react";
import {
  BadgePercent,
  Bot,
  CalendarClock,
  CreditCard,
  Heart,
  Plus,
  ShoppingBag,
  Sparkles,
  Star,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { PwaInstallBanner } from "@/components/guest/PwaInstallBanner";
import { GuestLoyaltySummary, GuestReviewForm } from "@/components/guest/GuestLoyalty";
import { GuestOrderTracking } from "@/components/guest/GuestOrderTracking";
import { GuestRewardSummary } from "@/components/guest/GuestRewardSummary";
import StampCard from "@/components/StampCard";
import type {
  GuestCatalogItem,
  GuestDashboardData,
  GuestTab,
} from "@/lib/guest";
import { formatGuestDate, formatGuestMoney, formatMemberSince } from "@/lib/guest";
import type {
  GuestActionResult,
  GuestEngagement,
  GuestTrackedOrder,
} from "@/lib/guestEngagement";
import { recommendItems } from "@/lib/guestRecommendations";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

type GuestHomeProps = {
  data: GuestDashboardData;
  onNavigate: (tab: GuestTab) => void;
  engagement?: GuestEngagement | null;
  catalogItems?: GuestCatalogItem[];
  onAddItem?: (item: GuestCatalogItem) => void;
  onReorder?: (order: GuestTrackedOrder) => void;
  favoritesById?: Record<string, { itemId: string }>;
  onToggleFavorite?: (item: GuestCatalogItem) => void;
  runAction?: (
    action: string,
    payload?: Record<string, unknown>,
  ) => Promise<GuestActionResult>;
};

function QuickAction({
  icon: Icon,
  label,
  onClick,
  accent,
  brandColor,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  accent?: boolean;
  brandColor: string;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[74px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
      style={
        accent
          ? {
              borderColor: withAlpha(color, 0.35),
              backgroundColor: withAlpha(color, 0.08),
            }
          : undefined
      }
    >
      <span
        className={
          accent
            ? "flex h-8 w-8 items-center justify-center rounded-full"
            : "flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-stone-600"
        }
        style={accent ? { backgroundColor: color, color: text } : undefined}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span
        className={
          "text-xs font-semibold " + (accent ? "text-stone-900" : "text-stone-700")
        }
      >
        {label}
      </span>
    </button>
  );
}

export function GuestHome({
  data,
  onNavigate,
  engagement,
  catalogItems = [],
  onAddItem,
  onReorder,
  favoritesById = {},
  onToggleFavorite,
  runAction,
}: GuestHomeProps) {
  const { customer, business, stampCard, activeReward } = data;
  const brandColor = normalizeHexColor(business.brand_color);
  const textOnBrand = readableTextColor(brandColor);
  const visitsUntilReward = stampCard?.stampsUntilNext ?? 0;
  const isBoutique = engagement?.businessType === "boutique";

  const recommendations = useMemo(() => {
    if (!engagement || catalogItems.length === 0) return [];
    return recommendItems({
      items: catalogItems,
      orderFrequency: engagement.orderFrequency,
      favoriteIds: engagement.favorites.map((f) => f.itemId),
      dietaryPreferences: engagement.profile.dietaryPreferences,
      limit: 4,
    });
  }, [engagement, catalogItems]);

  const upcomingBooking = engagement?.bookings.find(
    (b) => ["new", "contacted", "confirmed", "waitlisted"].includes(b.status),
  );
  const latestCompletedOrder = engagement?.orders.find((o) =>
    ["done", "collected"].includes(o.status),
  );
  const reviewedOrderIds = useMemo(
    () => new Set((engagement?.myReviews ?? []).map((r) => r.orderId).filter(Boolean)),
    [engagement],
  );
  const showReviewPrompt = Boolean(
    engagement && latestCompletedOrder && !reviewedOrderIds.has(latestCompletedOrder.id),
  );
  const firstUnclaimedOffer = engagement?.offers.find((o) => !o.claimed);

  return (
    <div className="space-y-3.5">
      <PwaInstallBanner />

      {engagement?.activeOrder ? (
        <GuestOrderTracking
          order={engagement.activeOrder}
          items={catalogItems}
          brandColor={brandColor}
        />
      ) : null}

      {engagement && engagement.loyalty.enabled ? (
        <GuestLoyaltySummary
          engagement={engagement}
          brandColor={brandColor}
          onOpenWallet={() => onNavigate("card")}
        />
      ) : null}

      {upcomingBooking ? (
        <button
          type="button"
          onClick={() => onNavigate("book")}
          className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left shadow-card transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{
            borderColor: withAlpha(brandColor, 0.3),
            backgroundColor: withAlpha(brandColor, 0.06),
          }}
          aria-label={`Upcoming booking, ${upcomingBooking.kind}, ${formatGuestDate(upcomingBooking.date)}`}
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: brandColor, color: textOnBrand }}
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold capitalize text-stone-950">
              {upcomingBooking.kind} · {upcomingBooking.status === "new" ? "pending confirmation" : upcomingBooking.status}
            </span>
            <span className="block text-xs text-stone-500">
              {formatGuestDate(upcomingBooking.date)}
              {upcomingBooking.time ? ` at ${upcomingBooking.time}` : ""}
              {upcomingBooking.partySize ? ` · ${upcomingBooking.partySize} guests` : ""}
            </span>
          </span>
        </button>
      ) : null}

      {activeReward ? (
        <GuestRewardSummary
          brandColor={brandColor}
          reward={{
            code: activeReward.code,
            title: activeReward.title,
            description: activeReward.description,
            expiresAt: activeReward.expiresAt,
            status: activeReward.status,
          }}
        />
      ) : (
        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-stone-500">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-stone-950">
                No active reward yet
              </p>
              <p className="mt-0.5 text-xs leading-5 text-stone-500">
                Keep visiting {business.name} to unlock your next gift.
              </p>
            </div>
          </div>
        </section>
      )}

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
      ) : null}

      {stampCard && visitsUntilReward > 0 ? (
        <div
          className="rounded-2xl border px-4 py-3"
          style={{
            borderColor: withAlpha(brandColor, 0.22),
            backgroundColor: withAlpha(brandColor, 0.06),
          }}
        >
          <p className="text-sm font-semibold text-stone-900">
            {visitsUntilReward === 1
              ? "One more visit unlocks your next reward"
              : `${visitsUntilReward} more visits unlock your next reward`}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-stone-600">
            {stampCard.nextRewardTitle} · show your code at the counter.
          </p>
        </div>
      ) : null}

      {firstUnclaimedOffer ? (
        <button
          type="button"
          onClick={() => onNavigate("offers")}
          className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          aria-label={`Offer available: ${firstUnclaimedOffer.title}`}
        >
          <BadgePercent className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-stone-950">
              {firstUnclaimedOffer.title}
            </span>
            <span className="block text-xs text-stone-500">
              Tap to claim{firstUnclaimedOffer.pointsBonus > 0 ? ` · +${firstUnclaimedOffer.pointsBonus} pts` : ""}
            </span>
          </span>
        </button>
      ) : null}

      <section>
        <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Quick actions
        </p>
        <div className="grid grid-cols-2 gap-2">
          <QuickAction icon={UtensilsCrossed} label="View menu" brandColor={brandColor} onClick={() => onNavigate("menu")} />
          <QuickAction icon={ShoppingBag} label="Order takeaway" brandColor={brandColor} onClick={() => onNavigate("order")} />
          <QuickAction icon={Bot} label="Ask concierge" accent brandColor={brandColor} onClick={() => onNavigate("ai")} />
          <QuickAction icon={CreditCard} label="My card" brandColor={brandColor} onClick={() => onNavigate("card")} />
          <QuickAction icon={CalendarClock} label="Book a table" brandColor={brandColor} onClick={() => onNavigate("book")} />
          <QuickAction icon={BadgePercent} label="Offers" brandColor={brandColor} onClick={() => onNavigate("offers")} />
        </div>
      </section>

      {recommendations.length > 0 && onAddItem ? (
        <section aria-label="Recommended for you">
          <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Recommended for you
          </p>
          <ul className="space-y-2">
            {recommendations.map(({ item, label }) => {
              const isFav = Boolean(favoritesById[item.id]);
              return (
                <li
                  key={item.id}
                  className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-card"
                >
                  {item.image_url ? (
                    <img src={item.image_url} alt="" loading="lazy" className="mt-0.5 h-12 w-12 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-500">
                      <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-stone-950">{item.name}</p>
                    <p className="text-[11px] font-semibold" style={{ color: brandColor }}>{label}</p>
                    <p className="mt-0.5 text-xs font-semibold text-stone-700">
                      {formatGuestMoney(item.price_cents, item.currency)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAddItem(item)}
                      aria-label={`Add ${item.name} to order`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                      style={{ backgroundColor: brandColor, color: textOnBrand }}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {onToggleFavorite ? (
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(item)}
                        aria-label={isFav ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
                        aria-pressed={isFav}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                      >
                        <Heart
                          className="h-4 w-4"
                          style={{ color: isFav ? brandColor : "#A8A29E", fill: isFav ? brandColor : "transparent" }}
                          aria-hidden="true"
                        />
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {engagement && engagement.orders.length > 0 ? (
        <section aria-label="Recent orders">
          <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Recent orders
          </p>
          <ul className="space-y-2">
            {engagement.orders.slice(0, 3).map((order) => (
              <li
                key={order.id}
                className="rounded-2xl border border-stone-200 bg-white p-3 shadow-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-stone-950">
                    {order.items.map((l) => `${l.qty}x ${l.name}`).join(", ") || "Order"}
                  </p>
                  {order.totalCents != null ? (
                    <span className="shrink-0 text-xs font-semibold text-stone-700">
                      {formatGuestMoney(order.totalCents, order.currency)}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-400">
                    {formatGuestDate(order.createdAt)} · {order.status}
                  </span>
                  {onReorder ? (
                    <button
                      type="button"
                      onClick={() => onReorder(order)}
                      className="inline-flex h-8 items-center rounded-lg px-2.5 text-[11px] font-bold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                      style={{ backgroundColor: brandColor, color: textOnBrand }}
                      aria-label={`Reorder: ${order.items.map((l) => l.name).join(", ")}`}
                    >
                      {isBoutique ? "Buy again" : "Reorder"}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {showReviewPrompt && latestCompletedOrder && runAction ? (
        <GuestReviewForm
          brandColor={brandColor}
          title="How was your last order?"
          onSubmit={async (rating, comment) => {
            const result = await runAction("create_review", {
              orderId: latestCompletedOrder.id,
              rating,
              comment: comment || null,
            });
            toast.success("Thanks for the feedback");
            return typeof result.pointsAwarded === "number" ? result.pointsAwarded : 0;
          }}
        />
      ) : null}

      {engagement && engagement.recentReviews.length > 0 ? (
        <section aria-label="Recent guest reviews">
          <p className="mb-2 flex items-center gap-1.5 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            Guests say
          </p>
          <ul className="space-y-2">
            {engagement.recentReviews.slice(0, 2).map((review) => (
              <li key={review.id} className="rounded-2xl border border-stone-200 bg-white p-3 shadow-card">
                <div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star
                      key={i}
                      className="h-3.5 w-3.5"
                      style={{
                        color: i < review.rating ? brandColor : "#D6D3D1",
                        fill: i < review.rating ? brandColor : "transparent",
                      }}
                      aria-hidden="true"
                    />
                  ))}
                  <span className="ml-1 text-[11px] text-stone-400">
                    {review.authorFirstName ?? "Guest"} · {formatGuestDate(review.createdAt)}
                  </span>
                </div>
                {review.comment ? (
                  <p className="mt-1 text-sm leading-6 text-stone-700">“{review.comment}”</p>
                ) : null}
                {review.managementResponse ? (
                  <p className="mt-1.5 rounded-xl bg-stone-50 px-3 py-2 text-xs leading-5 text-stone-600">
                    <span className="font-semibold">Venue reply:</span> {review.managementResponse}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="px-1 text-center text-[11px] leading-5 text-stone-400">
        Visit {customer.visitCount} · member since{" "}
        {formatMemberSince(customer.memberSince)}
      </p>
    </div>
  );
}
