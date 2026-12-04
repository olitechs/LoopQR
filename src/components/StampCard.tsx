import type { RewardStatus } from "@/lib/rewards";

type StampCardProps = {
  stampsEarned: number;
  visitsRequired: number;
  stampsUntilNext?: number;
  nextRewardTitle: string;
  brandColor?: string;
};

// No looping animation. Progress transitions are static/one-shot.
export default function StampCard({
  stampsEarned,
  visitsRequired,
  nextRewardTitle,
  brandColor,
}: StampCardProps) {
  const stamps = Array.from({ length: visitsRequired }, (_, i) => i < stampsEarned);
  const pct = visitsRequired > 0 ? Math.round((stampsEarned / visitsRequired) * 100) : 0;

  return (
    <div className="rounded-xl border border-stone-200 bg-white px-4 py-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-stone-950">Your visits</p>
          <p className="mt-0.5 text-xs text-stone-500">{nextRewardTitle}</p>
        </div>
        <span className="text-xs font-semibold tabular-nums text-stone-950">
          {stampsEarned} / {visitsRequired}
        </span>
      </div>

      <div className="mb-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${visitsRequired}, 1fr)` }}>
        {stamps.map((filled, i) => {
          const isNext = !filled && stamps.slice(0, i).every(Boolean);
          return (
            <div
              key={i}
              aria-label={filled ? `Visit ${i + 1} complete` : isNext ? "Next visit" : "Upcoming visit"}
              className={
                "flex aspect-square items-center justify-center rounded-full text-xs transition-all " +
                (filled
                  ? "bg-stone-950 text-white"
                  : isNext
                    ? "border-2 border-dashed border-blue-400 bg-blue-50"
                    : "border border-dashed border-stone-200 bg-stone-100")
              }
            >
              {filled ? (
                <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : i === visitsRequired - 1 ? (
                <span aria-hidden="true">🎁</span>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="h-1 overflow-hidden rounded-full bg-stone-100">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: brandColor ?? "#1C1917" }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-stone-500">
        <span>{stampsEarned} visits</span>
        <span>🎁 {nextRewardTitle} at {visitsRequired}</span>
      </div>
    </div>
  );
}

export type { RewardStatus };
