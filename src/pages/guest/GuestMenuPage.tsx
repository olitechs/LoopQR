import { GuestMenu } from "@/components/guest/GuestMenu";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestMenuPage() {
  const {
    catalog,
    catalogLoading,
    catalogError,
    brandColor,
    cartQtyById,
    addItem,
    reloadCatalog,
    navigateTab,
  } = useGuest();

  return (
    <GuestMenu
      catalog={catalog}
      loading={catalogLoading || (!catalog && !catalogError)}
      error={catalogError}
      brandColor={brandColor}
      cart={cartQtyById}
      onAdd={addItem}
      onRetry={reloadCatalog}
      onAsk={() => navigateTab("ai")}
    />
  );
}
