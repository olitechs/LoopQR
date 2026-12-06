import { useState } from "react";
import { BadgePercent, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { GuestEngagement } from "@/lib/guestEngagement";
import { formatGuestDate } from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

const KIND_LABEL: Record<string, string> = {
  welcome: "Welcome offer",
  birthday: "Birthday treat",
  happy_hour: "Happy hour",
  seasonal: "Seasonal",
  referral: "Referral",
  boutique_discount: "Boutique discount",
  room_upgrade: "Room upgrade",
  free_item: "Free item",
  other: "Offer",
};

export function GuestOffers({
  engagement,
  brandColor,
  runAction,
}: {
  engagement: GuestEngagement;
  brandColor: string;
  runAction: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function claim(offerId: string) {
    setBusyId(offerId);
    try {
      const result = (await runAction("claim_offer", { offerId })) as {
        alreadyClaimed?: boolean;
        pointsAwarded?: number;
      };
      if (result?.alreadyClaimed) {
        toast.success("You've already claimed this offer");
      } else if (result?.pointsAwarded && result.pointsAwarded > 0) {
        toast.success(`Claimed — +${result.pointsAwarded} points added`);
      } else {
        toast.success("Offer claimed — show it at the counter");
      }
    } catch {
      toast.error("Couldn't claim that offer. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (engagement.offers.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <BadgePercent className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-semibold text-stone-950">No offers right now</p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          Check back soon — seasonal treats and member offers land here first.
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-2.5">
      {engagement.offers.map((offer) => (
        <li
          key={offer.id}
          className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-card"
        >
          <div className="p-4 pb-3">
            <div className="flex items-center gap-2">
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: withAlpha(color, 0.12), color }}
              >
                {KIND_LABEL[offer.kind] ?? "Offer"}
              </span>
              {offer.endsAt ? (
                <span className="text-[11px] font-medium text-stone-400">
                  Ends {formatGuestDate(offer.endsAt)}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-base font-semibold text-stone-950">{offer.title}</p>
            {offer.description ? (
              <p className="mt-0.5 text-sm leading-6 text-stone-500">{offer.description}</p>
            ) : null}
            {offer.pointsBonus > 0 ? (
              <p className="mt-1 text-xs font-semibold text-emerald-700">
                +{offer.pointsBonus} bonus points when you claim
              </p>
            ) : null}
          </div>
          <div className="px-4 pb-4">
            {offer.claimed ? (
              <p className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-50 px-3 text-xs font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Claimed — show this offer at the counter
              </p>
            ) : (
              <button
                type="button"
                disabled={busyId === offer.id}
                onClick={() => void claim(offer.id)}
                className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                style={{ backgroundColor: color, color: text }}
              >
                {busyId === offer.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                Claim offer
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
