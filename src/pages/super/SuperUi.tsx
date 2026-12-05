import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-950">{title}</h1>
        {description ? <p className="mt-1 text-sm text-stone-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("rounded-xl border border-stone-200 bg-white", className)}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "stone",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: ReactNode;
  tone?: "stone" | "emerald" | "amber" | "rose" | "blue";
}) {
  const toneClass = {
    stone: "bg-stone-100 text-stone-600",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700",
    blue: "bg-blue-50 text-blue-700",
  }[tone];

  return (
    <Panel className="p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-stone-500">{label}</p>
        {icon ? (
          <span className={cn("flex h-7 w-7 items-center justify-center rounded-md", toneClass)}>
            {icon}
          </span>
        ) : null}
      </div>
      <p className="text-2xl font-semibold tracking-tight text-stone-950 tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-stone-500">{hint}</p> : null}
    </Panel>
  );
}

const STATUS_TONE: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  trialing: "bg-amber-50 text-amber-700 border-amber-200",
  past_due: "bg-rose-50 text-rose-700 border-rose-200",
  paused: "bg-stone-100 text-stone-600 border-stone-200",
  canceled: "bg-stone-100 text-stone-500 border-stone-200",
  paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  open: "bg-blue-50 text-blue-700 border-blue-200",
  draft: "bg-stone-100 text-stone-600 border-stone-200",
  void: "bg-stone-100 text-stone-500 border-stone-200",
  uncollectable: "bg-rose-50 text-rose-700 border-rose-200",
  sent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-rose-50 text-rose-700 border-rose-200",
  skipped: "bg-stone-100 text-stone-600 border-stone-200",
  queued: "bg-blue-50 text-blue-700 border-blue-200",
};

export function Badge({
  children,
  tone,
  className,
}: {
  children: ReactNode;
  tone?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone ? STATUS_TONE[tone] ?? "border-stone-200 bg-stone-100 text-stone-600" : "border-stone-200 bg-stone-100 text-stone-600",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PlanBadge({ planKey, name }: { planKey: string | null; name: string | null }) {
  const tone: Record<string, string> = {
    starter: "border-stone-200 bg-stone-100 text-stone-700",
    growth: "border-blue-200 bg-blue-50 text-blue-700",
    pro: "border-violet-200 bg-violet-50 text-violet-700",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone[planKey ?? ""] ?? "border-stone-200 bg-stone-100 text-stone-700",
      )}
    >
      {name ?? planKey ?? "No plan"}
    </span>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="h-12 animate-pulse rounded-lg bg-stone-100" />
      ))}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
      {children}
    </p>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-stone-500">{children}</p>;
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th className={cn("whitespace-nowrap px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-stone-400", className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("px-3 py-2.5 align-middle text-stone-700", className)}>{children}</td>;
}
