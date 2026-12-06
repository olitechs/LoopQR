import { GuestBookings } from "@/components/guest/GuestBookings";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestBookPage() {
  const { engagement, engagementLoading, brandColor, runEngagementAction, reloadEngagement } = useGuest();

  if (!engagement) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card" role="status">
        <p className="text-sm font-semibold text-stone-950">
          {engagementLoading ? "Loading your bookings…" : "Couldn't load bookings"}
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
    <GuestBookings
      engagement={engagement}
      brandColor={brandColor}
      runAction={runEngagementAction}
    />
  );
}
