import { GuestProfile } from "@/components/guest/GuestProfile";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestProfilePage() {
  const { engagement, engagementLoading, brandColor, runEngagementAction, reloadEngagement } = useGuest();

  if (!engagement) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card" role="status">
        <p className="text-sm font-semibold text-stone-950">
          {engagementLoading ? "Loading your profile…" : "Couldn't load your profile"}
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
    <GuestProfile
      engagement={engagement}
      brandColor={brandColor}
      runAction={runEngagementAction}
    />
  );
}
