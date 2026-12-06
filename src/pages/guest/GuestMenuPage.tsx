import { GuestMenu } from "@/components/guest/GuestMenu";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestMenuPage() {
  const guest = useGuest();

  return (
    <GuestMenu
      catalog={guest.catalog}
      loading={guest.catalogLoading || (!guest.catalog && !guest.catalogError)}
      error={guest.catalogError}
      brandColor={guest.brandColor}
      cart={guest.cartQtyById}
      onAdd={guest.addItem}
      onRetry={guest.reloadCatalog}
      onAsk={() => guest.navigateTab("ai")}
      favoritesById={guest.favoritesById}
      orderFrequency={guest.engagement?.orderFrequency ?? {}}
      dietaryPreferences={guest.engagement?.profile.dietaryPreferences ?? []}
      onToggleFavorite={guest.toggleFavorite}
    />
  );
}
