import { useMemo } from "react";

import { GuestOrder } from "@/components/guest/GuestOrder";
import { useGuest } from "@/pages/guest/GuestLayout";
import { recommendItems } from "@/lib/guestRecommendations";

export default function GuestOrderPage() {
  const guest = useGuest();

  const lastOrder = guest.engagement?.orders?.[0] ?? null;
  const suggestedItem = useMemo(() => {
    if (!guest.engagement || !guest.catalog) return null;
    const recs = recommendItems({
      items: guest.catalog.items,
      orderFrequency: guest.engagement.orderFrequency,
      favoriteIds: guest.engagement.favorites.map((f) => f.itemId),
      dietaryPreferences: guest.engagement.profile.dietaryPreferences,
      limit: 3,
    });
    return recs.find((r) => !guest.cartQtyById[r.item.id])?.item ?? null;
  }, [guest.engagement, guest.catalog, guest.cartQtyById]);

  return (
    <GuestOrder
      catalog={guest.catalog}
      businessName={guest.data.business.name}
      brandColor={guest.brandColor}
      lines={guest.cart}
      orderType={guest.orderType}
      name={guest.name}
      note={guest.note}
      submitting={guest.submitting}
      error={guest.orderError}
      receipt={guest.receipt}
      onSetOrderType={guest.setOrderType}
      onSetName={guest.setName}
      onSetNote={guest.setNote}
      onSetQty={guest.setQty}
      onSubmit={guest.submitOrder}
      onBrowseMenu={() => guest.navigateTab("menu")}
      onShareWhatsApp={guest.shareWhatsApp}
      onDismissReceipt={guest.dismissReceipt}
      onBookNext={() => guest.navigateTab("book")}
      suggestedItem={suggestedItem}
      onAddSuggested={suggestedItem ? () => guest.addItem(suggestedItem) : undefined}
      usualOrderLabel={
        lastOrder
          ? lastOrder.items.map((l) => `${l.qty}x ${l.name}`).join(", ")
          : undefined
      }
      onReorderUsual={lastOrder ? () => guest.reorderOrder(lastOrder) : undefined}
    />
  );
}
