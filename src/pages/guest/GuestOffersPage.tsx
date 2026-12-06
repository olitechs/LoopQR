import { GuestOffers } from "@/components/guest/GuestOffers";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestOffersPage() {
  const { engagement, engagementLoading, brandColor, runEngagementAction, reloadEngagement } = useGuest();

  if (!engagement) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card" role="status">
        <p className="text-sm font-semibold text-stone-950">
          {engagementLoading ? "Loading offers…" : "Couldn't load offers"}
        </p>
        {!engagementLoading ? (
          <button
            type="button"
            onClick={reloadEngagement}
            className="mt-3 text-xs font-semibold underline underline-offset-4"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <GuestOffers
      engagement={engagement}
      brandColor={brandColor}
      runAction={runEngagementAction}
    />
  );
}
