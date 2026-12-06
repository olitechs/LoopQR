import { GuestOrder } from "@/components/guest/GuestOrder";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestOrderPage() {
  const guest = useGuest();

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
    />
  );
}
