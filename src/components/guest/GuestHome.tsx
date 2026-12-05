import {
  Bot,
  CreditCard,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

import { PwaInstallBanner } from "@/components/guest/PwaInstallBanner";
import { GuestRewardSummary } from "@/components/guest/GuestRewardSummary";
import StampCard from "@/components/StampCard";
import type { GuestDashboardData, GuestTab } from "@/lib/guest";
import { formatMemberSince } from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

type GuestHomeProps = {
  data: GuestDashboardData;
  onNavigate: (tab: GuestTab) => void;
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

export function GuestHome({ data, onNavigate }: GuestHomeProps) {
  const { customer, business, stampCard, activeReward } = data;
  const brandColor = normalizeHexColor(business.brand_color);
  const visitsUntilReward = stampCard?.stampsUntilNext ?? 0;

  return (
    <div className="space-y-3.5">
      <PwaInstallBanner />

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

      <section>
        <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Quick actions
        </p>
        <div className="grid grid-cols-2 gap-2">
          <QuickAction
            icon={UtensilsCrossed}
            label="View menu"
            brandColor={brandColor}
            onClick={() => onNavigate("menu")}
          />
          <QuickAction
            icon={ShoppingBag}
            label="Order takeaway"
            brandColor={brandColor}
            onClick={() => onNavigate("order")}
          />
          <QuickAction
            icon={Bot}
            label="Ask concierge"
            accent
            brandColor={brandColor}
            onClick={() => onNavigate("ai")}
          />
          <QuickAction
            icon={CreditCard}
            label="My card"
            brandColor={brandColor}
            onClick={() => onNavigate("card")}
          />
        </div>
      </section>

      <p className="px-1 text-center text-[11px] leading-5 text-stone-400">
        Visit {customer.visitCount} · member since{" "}
        {formatMemberSince(customer.memberSince)}
      </p>
    </div>
  );
}
