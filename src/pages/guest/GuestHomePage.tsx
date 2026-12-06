import { GuestHome } from "@/components/guest/GuestHome";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestHomePage() {
  const guest = useGuest();
  return (
    <GuestHome
      data={guest.data}
      onNavigate={guest.navigateTab}
      engagement={guest.engagement}
      catalogItems={guest.catalog?.items ?? []}
      onAddItem={guest.addItem}
      onReorder={guest.reorderOrder}
      favoritesById={guest.favoritesById}
      onToggleFavorite={guest.toggleFavorite}
      runAction={guest.runEngagementAction}
    />
  );
}
