import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Gift, MessageSquareText, QrCode as QrCodeIcon, Star, TrendingUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  StatusPill,
} from "@/components/dashboard/ui";
import OverviewCharts from "@/components/dashboard/OverviewCharts";
import { useAuth } from "@/lib/auth/AuthProvider";
import { getOverview } from "@/lib/dashboard/api";
import type { OverviewData, RangeKey } from "@/lib/dashboard/types";

const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
];

function delta(current: number | null | undefined, previous: number | null | undefined): string | null {
  if (current == null || previous == null) {
    return null;
  }
  if (previous === 0) {
    if (current > 0) {
      return "+100%";
    }
    return "0%";
  }
  const change = Math.round(((current - previous) / previous) * 100);
  const sign = change > 0 ? "+" : "";
  if (change === 0) {
    return "0%";
  }
  return `${sign}${change}%`;
}

function DeltaBadge({ value }: { value: string | null }) {
  if (value == null) {
    return <span className="text-xs font-medium text-stone-400">No prior data</span>;
  }
  if (value === "0%") {
    return <span className="text-xs font-medium text-stone-400">No change</span>;
  }
  const negative = value.trim().startsWith("-");
  const positive = value.trim().startsWith("+");
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
        positive
          ? "bg-success-soft text-success"
          : negative
            ? "bg-danger-soft text-danger"
            : "bg-stone-100 text-stone-600"
      }`}
    >
      {positive ? (
        <TrendingUp className="h-3 w-3" aria-hidden="true" />
      ) : (
        <ArrowRight className="h-3 w-3 rotate-90 text-stone-400" aria-hidden="true" />
      )}
      {value}
    </span>
  );
}

function KpiCard({
  label,
  value,
  hint,
  deltaValue,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  deltaValue: string | null;
  tone?: "neutral" | "success" | "danger";
}) {
  const Icon = tone === "success" ? Gift : tone === "danger" ? Star : MessageSquareText;

  return (
    <DashboardCard className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-stone-500">{label}</p>
        <span className="rounded-full bg-stone-100 p-1.5 text-stone-500">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-stone-950">
        {value}
      </p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p className="text-xs text-stone-400">{hint}</p>
        <DeltaBadge value={deltaValue} />
      </div>
    </DashboardCard>
  );
}

function NeedsAttention({
  attention,
}: {
  attention: OverviewData["needs_attention"];
}) {
  const hasItems =
    attention.low_ratings.length > 0 ||
    attention.expiring_rewards.length > 0 ||
    attention.failed_messages.length > 0;

  if (!hasItems) {
    return (
      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Needs attention
        </h2>
        <p className="mt-4 text-sm text-stone-500">Nothing needs attention right now.</p>
      </DashboardCard>
    );
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">
        Needs attention
      </h2>
      <div className="mt-4 space-y-5">
        {attention.low_ratings.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-400">
              Low ratings
            </p>
            <ul className="mt-2 space-y-2">
              {attention.low_ratings.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-control bg-danger-soft px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900">
                      {item.customer_first_name ?? "A customer"} rated {item.rating} of 5
                    </p>
                    {item.comment ? (
                      <p className="mt-0.5 text-xs leading-5 text-stone-600">
                        &ldquo;{item.comment}&rdquo;
                      </p>
                    ) : null}
                  </div>
                  <StatusPill tone="danger">New</StatusPill>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {attention.expiring_rewards.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-400">
              Rewards expiring soon
            </p>
            <ul className="mt-2 space-y-2">
              {attention.expiring_rewards.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-control bg-warning-soft px-3 py-2.5"
                >
                  <p className="text-sm font-medium text-stone-900">
                    {item.customer_first_name ?? "A customer"}&apos;s reward
                    &ldquo;{item.title ?? "Reward"}&rdquo; expires in{" "}
                    {new Date(item.expires_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {attention.failed_messages.length > 0 ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-400">
              Failed messages
            </p>
            <ul className="mt-2 space-y-2">
              {attention.failed_messages.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-control bg-stone-50 px-3 py-2.5"
                >
                  <p className="text-sm font-medium text-stone-700">
                    {item.customer_first_name ? `${item.customer_first_name} · ` : ""}
                    {item.channel === "sms" ? "Text" : "Email"} failed to send
                  </p>
                  <StatusPill tone="danger">Failed</StatusPill>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </DashboardCard>
  );
}

export default function Overview() {
  const { activeMembership } = useAuth();
  const [range, setRange] = useState<RangeKey>(30);
  const businessId = activeMembership?.business_id;

  const query = useQuery<OverviewData>({
    queryKey: ["dashboard", "overview", businessId, range],
    queryFn: () => getOverview(businessId!, range),
    enabled: Boolean(businessId),
  });

  if (!businessId) {
    return (
      <div className="rounded-card border border-stone-200 bg-white p-8 text-center shadow-card">
        <h1 className="text-lg font-semibold tracking-tight text-stone-950">
          No business selected
        </h1>
        <p className="mt-2 text-sm leading-6 text-stone-500">
          This account is not linked to a business yet.
        </p>
      </div>
    );
  }

  const data = query.data;
  const loading = query.isPending;
  const error = query.isError;

  const current = data?.current;
  const previous = data?.previous;

  const scanDelta = delta(current?.scans, previous?.scans);
  const signupDelta = delta(current?.signups, previous?.signups);
  const redemptionDelta = delta(
    current?.rewards_redeemed,
    previous?.rewards_redeemed,
  );

  const scanToSignup = current?.scans
    ? Math.round(((current.signups ?? 0) / Math.max(1, current.scans)) * 100)
    : null;

  const previousScanToSignup = previous?.scans
    ? Math.round(((previous.signups ?? 0) / Math.max(1, previous.scans)) * 100)
    : null;

  const scanSignupDelta = delta(scanToSignup, previousScanToSignup);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`Here&apos;s what&apos;s happening at ${
          activeMembership?.business?.name ?? "your business"
        } in the last ${range} days.`}
        actions={
          <div
            className="inline-flex rounded-control border border-stone-200 bg-white p-1"
            role="group"
            aria-label="Date range"
          >
            {RANGES.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setRange(option.value)}
                aria-pressed={range === option.value}
                className={`h-9 rounded-control px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${
                  range === option.value
                    ? "bg-stone-900 text-white"
                    : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        }
      />

      {loading ? <LoadingBlock rows={6} /> : null}

      {error ? (
        <ErrorState
          title="Couldn&apos;t load your overview"
          description="Check the connection and try again."
          onRetry={() => void query.refetch()}
        />
      ) : null}

      {!loading && !error && data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Scans"
              value={String(current?.scans ?? 0)}
              hint="People who scanned a QR code"
              deltaValue={scanDelta}
            />
            <KpiCard
              label="Sign-ups"
              value={String(current?.signups ?? 0)}
              hint="New customers joined"
              deltaValue={signupDelta}
            />
            <KpiCard
              label="Scan-to-signup rate"
              value={scanToSignup == null ? "—" : `${scanToSignup.toFixed(1)}% of scans`}
              hint="Scans that turned into sign-ups"
              deltaValue={scanSignupDelta}
            />
            <KpiCard
              label="Rewards redeemed"
              value={String(current?.rewards_redeemed ?? 0)}
              hint={`${current?.rewards_issued ?? 0} rewards issued`}
              deltaValue={redemptionDelta}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Redemption rate"
              value={
                current?.redemption_rate == null
                  ? "—"
                  : `${current.redemption_rate.toFixed(1)}%`
              }
              hint="Redeemed out of all issued"
              deltaValue={null}
              tone={
                current?.redemption_rate != null && current.redemption_rate < 40
                  ? "danger"
                  : "success"
              }
            />
            <KpiCard
              label="Repeat-visit rate"
              value={
                current?.repeat_visit_rate == null
                  ? "—"
                  : `${current.repeat_visit_rate.toFixed(1)}%`
              }
              hint={`${current?.repeat_customers ?? 0} repeat customers`}
              tone="neutral"
              deltaValue={null}
            />
            <KpiCard
              label="Average rating"
              value={
                current?.average_rating == null
                  ? "—"
                  : `${current.average_rating.toFixed(1)} / 5`
              }
              hint={`${current?.feedback_count ?? 0} reviews in range`}
              tone={
                current && (current.average_rating ?? 5) <= 3 ? "danger" : "success"
              }
              deltaValue={null}
            />
            <KpiCard
              label="Messages sent"
              value={String(current?.messages_sent ?? 0)}
              hint={
                current && current.messages_failed > 0
                  ? `${current.messages_failed} failed`
                  : "Nothing stuck in the queue"
              }
              tone={current && current.messages_failed > 0 ? "danger" : "success"}
              deltaValue={null}
            />
          </div>

          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">
              Trends
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              Daily scans against new sign-ups.
            </p>
            {data.series.length === 0 ? (
              <EmptyState
                icon={QrCodeIcon}
                title="No scans yet"
                description="Print your QR code and place it where customers can see it."
                action={
                  <Button asChild variant="outline" className="h-11 bg-white">
                    <Link to="/dashboard/qr-codes">Create a QR code</Link>
                  </Button>
                }
              />
            ) : (
              <OverviewCharts
                series={data.series}
                rewardsSeries={data.rewards_series}
                qrScans={data.qr_scans}
                accent={activeMembership?.business?.brand_color ?? "#1C1917"}
              />
            )}
          </DashboardCard>

          <NeedsAttention attention={data.needs_attention} />
        </>
      ) : null}
    </div>
  );
}
