import { GuestConcierge } from "@/components/guest/GuestConcierge";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestConciergePage() {
  const guest = useGuest();

  return (
    <GuestConcierge
      catalog={guest.catalog}
      businessSlug={guest.data.business.slug}
      businessName={guest.data.business.name}
      customerFirstName={guest.data.customer.firstName}
      brandColor={guest.brandColor}
      sessionId={guest.sessionId}
      catalogError={guest.catalogError}
      active
      onAdd={guest.addItem}
      onBrowseMenu={() => guest.navigateTab("menu")}
    />
  );
}
