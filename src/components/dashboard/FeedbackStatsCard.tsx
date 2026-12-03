import { useQuery } from "@tanstack/react-query";

import { DashboardCard, LoadingBlock } from "@/components/dashboard/ui";
import { feedbackStats, type FeedbackStats } from "@/lib/dashboard/feedbackReviewsApi";

export function FeedbackStatsCard({ businessId }: { businessId: string }) {
  const query = useQuery<FeedbackStats>({
    queryKey: ["dashboard", "feedback-stats", businessId],
    queryFn: () => feedbackStats(businessId),
  });
  const s = query.data;
  if (query.isPending) return <DashboardCard><LoadingBlock rows={2} /></DashboardCard>;
  if (!s) return null;
  const stars = [5, 4, 3, 2, 1] as const;
  return (
    <DashboardCard>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Feedback overview</h2>
        <span className="text-xs text-stone-400">Private feedback</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Average rating" value={s.averageRating == null ? "—" : `${s.averageRating} / 5`} />
        <Stat label="Submissions" value={String(s.total)} />
        <Stat label="Awaiting review" value={String(s.awaitingReview)} />
        <Stat label="External clicks" value={String(s.externalClicks)} />
      </div>
      <div className="mt-4 space-y-1.5">
        {stars.map((star) => {
          const count = s.distribution[star];
          const pct = s.total ? Math.round((count / s.total) * 100) : 0;
          return (
            <div key={star} className="flex items-center gap-2 text-xs">
              <span className="w-10 shrink-0 text-stone-500">{star}★</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
                <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-8 shrink-0 text-right text-stone-500">{count}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-stone-400">Private feedback stats. Public review counts are not shown unless synced.</p>
    </DashboardCard>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control border border-stone-100 bg-stone-50 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-stone-400">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-stone-950">{value}</p>
    </div>
  );
}
