type Visit = {
  visitNumber: number;
  date: string | null;
  rewardCode: string;
  rewardTitle: string;
};

export default function VisitHistory({ visits }: { visits: Visit[] }) {
  return (
    <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
      {visits.map((v) => (
        <div key={`${v.visitNumber}-${v.rewardCode}`} className="flex items-center gap-3 px-4 py-3">
          <div
            className={
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium " +
              (v.visitNumber === visits[0].visitNumber
                ? "bg-stone-950 text-white"
                : "bg-stone-100 text-stone-500")
            }
          >
            {v.visitNumber}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-stone-950">
              {v.date
                ? new Date(v.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
                : "—"}
            </p>
            <p className="mt-0.5 text-xs text-blue-600">Redeemed: {v.rewardTitle}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
