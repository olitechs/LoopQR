import { useNavigate } from "react-router-dom";

import { GuestNotifications } from "@/components/guest/GuestNotifications";
import { useGuest } from "@/pages/guest/GuestLayout";

export default function GuestNotificationsPage() {
  const { engagement, engagementLoading, runEngagementAction, reloadEngagement, token } = useGuest();
  const navigate = useNavigate();

  if (!engagement) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card" role="status">
        <p className="text-sm font-semibold text-stone-950">
          {engagementLoading ? "Loading notifications…" : "Couldn't load notifications"}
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
    <GuestNotifications
      engagement={engagement}
      runAction={runEngagementAction}
      onOpenPath={(path) => {
        if (path) navigate(`/me/${encodeURIComponent(token)}${path}`);
      }}
    />
  );
}
