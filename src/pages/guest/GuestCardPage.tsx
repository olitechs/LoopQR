import { toast } from "sonner";

import { GuestCard } from "@/components/guest/GuestCard";
import { useGuest } from "@/pages/guest/GuestLayout";
import type { GuestRewardCatalogItem } from "@/lib/guestEngagement";
import { GuestApiError } from "@/lib/guest";

export default function GuestCardPage() {
  const guest = useGuest();

  async function redeem(item: GuestRewardCatalogItem, idempotencyKey: string) {
    try {
      const result = await guest.runEngagementAction("redeem_points", {
        catalogId: item.id,
        idempotencyKey,
      });
      const voucher = result.voucher as { code?: string; title?: string } | undefined;
      toast.success(
        voucher?.code
          ? `${voucher.title ?? item.title} — code ${voucher.code}`
          : "Reward redeemed — see your vouchers above",
      );
    } catch (caught) {
      toast.error(
        caught instanceof GuestApiError
          ? caught.message
          : "Couldn't redeem those points.",
      );
      throw caught;
    }
  }

  return (
    <GuestCard
      data={guest.data}
      engagement={guest.engagement}
      catalogItems={guest.catalog?.items ?? []}
      onNavigate={guest.navigateTab}
      onAddItem={guest.addItem}
      onToggleFavorite={guest.toggleFavorite}
      onSetAlert={(itemId, patch) => {
        void guest
          .runEngagementAction("toggle_favorite", { itemId, ...patch })
          .catch(() => toast.error("Couldn't update that alert."));
      }}
      onRedeem={redeem}
    />
  );
}
