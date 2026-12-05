import { Gift, History } from "lucide-react";

import { PwaInstallBanner } from "@/components/guest/PwaInstallBanner";
import { RewardCard } from "@/components/rewards/RewardCard";
import StampCard from "@/components/StampCard";
import VisitHistory from "@/components/VisitHistory";
import type { GuestDashboardData } from "@/lib/guest";
import { formatMemberSince } from "@/lib/guest";
import { normalizeHexColor, withAlpha } from "@/lib/color";

export function GuestCard({ data }: { data: GuestDashboardData }) {
  const { customer, business, stampCard, activeReward, visitHistory } = data;
  const brandColor = normalizeHexColor(business.brand_color);

  return (
    <div className="space-y-3.5">
      <PwaInstallBanner />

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
