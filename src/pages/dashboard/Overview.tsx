import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Banknote, Gift, Percent, QrCode, Repeat2, ScanLine, Send, Star, TrendingUp, UserPlus, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DashboardCard, EmptyState, ErrorState, LoadingBlock, PageHeader } from "@/components/dashboard/ui";
import OverviewCharts from "@/components/dashboard/OverviewCharts";
import { useAuth } from "@/lib/auth/AuthProvider";
import { getOverview } from "@/lib/dashboard/api";
import { listSpendCurrencies } from "@/lib/dashboard/posApi";
import type { OverviewData, RangeKey } from "@/lib/dashboard/types";

const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: 7, label: "7d" },
  { value: 30, label: "30d" },
  { value: 90, label: "90d" },
];

type Metric = { label: string; value: string; hint: string; icon: LucideIcon; change?: string | null };
type Tone = "blue" | "green" | "amber" | "violet";

function percentChange(current?: number | null, previous?: number | null) {
  if (current == null || previous == null) return null;
  if (previous === 0) return current > 0 ? "+100%" : "0%";
  const value = Math.round(((current - previous) / previous) * 100);
  return (value > 0 ? "+" : "") + value + "%";
}

function MetricCard({ metric, tone }: { metric: Metric; tone: Tone }) {
  const Icon = metric.icon;
  const positive = metric.change?.startsWith("+");
  const negative = metric.change?.startsWith("-");
  const iconTone: Record<Tone, string> = {
    blue: "bg-sky-50 text-sky-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return (
    <article className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 transition-colors hover:border-stone-300">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[13px] font-medium text-stone-500">{metric.label}</p>
        <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-lg " + iconTone[tone]}>
          <Icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
        </span>
      </div>
      <p className="text-[27px] font-semibold leading-none tracking-tight text-stone-950 tabular-nums">{metric.value}</p>
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
        {metric.change == null ? (
          <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium text-stone-500">No comparison</span>
        ) : (
          <span className={"text-[11px] font-semibold " + (positive ? "text-emerald-700" : negative ? "text-rose-700" : "text-stone-500")}>{metric.change}</span>
        )}
        <span className="text-[11px] text-stone-400">{metric.hint}</span>
      </div>
    </article>
  );
}

function SectionLabel({ children }: { children: string }) {
  return <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">{children}</h2>;
}

function formatMoney(
  cents: number | null | undefined,
  currency = "USD",
): string {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  });
}

function NeedsAttention({ attention }: { attention: OverviewData["needs_attention"] }) {
  const itemsExist = attention.low_ratings.length + attention.expiring_rewards.length + attention.failed_messages.length > 0;
  return (
    <DashboardCard className="rounded-xl border-stone-200 p-4 shadow-none">
      <div className="flex items-start gap-3">
        <span className={"mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg " + (itemsExist ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700")}>
          {itemsExist ? <TrendingUp className="h-4 w-4" /> : <span aria-hidden="true">✓</span>}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-stone-900">{itemsExist ? "Items to review" : "All clear"}</h3>
          {!itemsExist ? <p className="mt-1 text-xs leading-5 text-stone-500">There are no outstanding issues for this period.</p> : (
            <div className="mt-3 space-y-3">
              {attention.low_ratings.length > 0 ? <div>
                <p className="text-xs font-medium text-stone-600">Low ratings</p>
                {attention.low_ratings.map((item) => <p key={item.id} className="mt-1 text-xs text-stone-500">{item.customer_first_name ?? "A customer"} · {item.rating}/5{item.comment ? " — " + item.comment : ""}</p>)}
              </div> : null}
              {attention.expiring_rewards.length > 0 ? <div>
                <p className="text-xs font-medium text-stone-600">Rewards expiring soon</p>
                {attention.expiring_rewards.map((item) => <p key={item.id} className="mt-1 text-xs text-stone-500">{item.customer_first_name ?? "A customer"} · {item.title ?? "Reward"} · {new Date(item.expires_at).toLocaleDateString("en", { month: "short", day: "numeric" })}</p>)}
              </div> : null}
              {attention.failed_messages.length > 0 ? <div>
                <p className="text-xs font-medium text-stone-600">Failed messages</p>
                {attention.failed_messages.map((item) => <p key={item.id} className="mt-1 text-xs text-stone-500">{item.customer_first_name ? item.customer_first_name + " · " : ""}{item.channel === "sms" ? "SMS" : "Email"} could not be sent</p>)}
              </div> : null}
            </div>
          )}
        </div>
      </div>
    </DashboardCard>
  );
}

export default function Overview() {
  const { activeMembership } = useAuth();
  const [range, setRange] = useState<RangeKey>(30);
  const [currency, setCurrency] = useState<string>("");
  const businessId = activeMembership?.business_id;
  const currenciesQuery = useQuery<string[]>({
    queryKey: ["dashboard", "spend-currencies", businessId],
    queryFn: () => listSpendCurrencies(businessId!),
    enabled: Boolean(businessId),
    retry: false,
  });
  const currencies = currenciesQuery.data ?? [];

  // Never sum mixed currencies. Always pick one concrete currency once we know
  // which ones exist; default to the first available.
  useEffect(() => {
    if (currencies.length === 0) return;
    if (!currency || !currencies.includes(currency)) setCurrency(currencies[0]);
  }, [currency, currencies]);

  const effectiveCurrency = currency || currencies[0] || null;
  const query = useQuery<OverviewData>({
    queryKey: ["dashboard", "overview", businessId, range, effectiveCurrency],
    queryFn: () => getOverview(businessId!, range, effectiveCurrency),
    enabled: Boolean(businessId) && !currenciesQuery.isPending,
  });

  if (!businessId) return (
    <div className="rounded-xl border border-stone-200 bg-white p-8 text-center">
      <h1 className="text-lg font-semibold text-stone-950">No business selected</h1>
      <p className="mt-2 text-sm text-stone-500">This account is not linked to a business yet.</p>
    </div>
  );

  const data = query.data;
  const current = data?.current;
  const previous = data?.previous;
  const acquisition: Metric[] = [
    { label: "Scans", value: String(current?.scans ?? 0), hint: "QR scans in range", icon: ScanLine, change: percentChange(current?.scans, previous?.scans) },
    { label: "Sign-ups", value: String(current?.signups ?? 0), hint: "New customers", icon: UserPlus, change: percentChange(current?.signups, previous?.signups) },
    { label: "Scan-to-sign-up", value: current?.scan_to_signup_rate == null ? "—" : current.scan_to_signup_rate.toFixed(1) + "%", hint: "Scan conversion", icon: TrendingUp, change: percentChange(current?.scan_to_signup_rate, previous?.scan_to_signup_rate) },
    { label: "Messages sent", value: String(current?.messages_sent ?? 0), hint: current?.messages_failed ? current.messages_failed + " failed" : "Successfully sent", icon: Send, change: percentChange(current?.messages_sent, previous?.messages_sent) },
  ];
  const loyalty: Metric[] = [
    { label: "Rewards redeemed", value: String(current?.rewards_redeemed ?? 0), hint: (current?.rewards_issued ?? 0) + " issued", icon: Gift, change: percentChange(current?.rewards_redeemed, previous?.rewards_redeemed) },
    { label: "Redemption rate", value: current?.redemption_rate == null ? "—" : current.redemption_rate.toFixed(1) + "%", hint: "Redeemed out of issued", icon: Percent, change: percentChange(current?.redemption_rate, previous?.redemption_rate) },
    { label: "Repeat visits", value: current?.repeat_customers == null ? "—" : String(current.repeat_customers), hint: current?.repeat_visit_rate == null ? "Returning customers" : current.repeat_visit_rate.toFixed(1) + "% of customers", icon: Repeat2, change: percentChange(current?.repeat_customers, previous?.repeat_customers) },
    { label: "Average rating", value: current?.average_rating == null ? "—" : current.average_rating.toFixed(1) + " / 5", hint: (current?.feedback_count ?? 0) + " reviews in range", icon: Star, change: percentChange(current?.average_rating, previous?.average_rating) },
  ];
  const tones: Tone[] = ["blue", "green", "amber", "violet"];
  const spend = data?.spend;
  const spendCurrency = spend?.currency || effectiveCurrency || "USD";
  const spendMetrics: Metric[] = [
    {
      label: "Average spend per visit",
      value: spend?.has_data ? formatMoney(spend.average_spend_cents, spendCurrency) : "—",
      hint: spend?.has_data ? `${spend.paid_visits} paid visits in range` : "Connect a POS or simulate a purchase",
      icon: Banknote,
      change: null,
    },
    {
      label: "Revenue from repeat customers",
      value: spend?.has_data ? formatMoney(spend.repeat_revenue_cents, spendCurrency) : "—",
      hint: spend?.has_data ? `${spend.repeat_visits} repeat-customer visits` : "Shows once spend data exists",
      icon: Repeat2,
      change: null,
    },
  ];

  return (
    <div className="space-y-7">
      <PageHeader
        title="Overview"
        description={"Activity at " + (activeMembership?.business?.name ?? "your business") + "."}
        actions={<div className="flex flex-wrap items-center gap-2">
          {currencies.length > 1 ? (
            <select
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              aria-label="Spend currency"
              className="h-9 rounded-lg border border-stone-200 bg-white px-2 text-xs font-semibold text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              {currencies.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          ) : null}
          <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-1" role="group" aria-label="Date range">
            {RANGES.map((option) => <button key={option.value} type="button" onClick={() => setRange(option.value)} aria-pressed={range === option.value} className={"min-w-10 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " + (range === option.value ? "bg-stone-900 text-white" : "text-stone-500 hover:bg-stone-100 hover:text-stone-900")}>{option.label}</button>)}
          </div>
        </div>}
      />

      {query.isPending ? <LoadingBlock rows={5} /> : null}
      {query.isError ? <ErrorState title="Could not load the overview" description="Check your connection and try again." onRetry={() => void query.refetch()} /> : null}

      {!query.isPending && !query.isError && data ? <>
        <section>
          <SectionLabel>Acquisition</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {acquisition.map((metric, index) => <MetricCard key={metric.label} metric={metric} tone={tones[index]} />)}
          </div>
        </section>
        <section>
          <SectionLabel>Loyalty</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {loyalty.map((metric, index) => <MetricCard key={metric.label} metric={metric} tone={index === 0 ? "green" : tones[index]} />)}
          </div>
        </section>
        <section>
          <SectionLabel>Spend</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {spendMetrics.map((metric, index) => <MetricCard key={metric.label} metric={metric} tone={index === 0 ? "green" : "violet"} />)}
          </div>
        </section>
        <section>
          <SectionLabel>Trends</SectionLabel>
          <OverviewCharts series={data.series} rewardsSeries={data.rewards_series} accent={activeMembership?.business?.brand_color ?? "#1C1917"} />
        </section>
        <section>
          <SectionLabel>Scans by QR code</SectionLabel>
          <DashboardCard className="rounded-xl border-stone-200 p-0 shadow-none">
            {data.qr_scans.length > 0 ? <div className="overflow-x-auto">
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead className="border-b border-stone-200 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  <tr><th className="px-4 py-3">QR label</th><th className="px-4 py-3 text-right">Scans</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.qr_scans.map((row) => <tr key={row.label} className="text-stone-700"><td className="px-4 py-3 font-medium">{row.label}</td><td className="px-4 py-3 text-right tabular-nums">{row.scans.toLocaleString()}</td></tr>)}
                </tbody>
              </table>
            </div> : <EmptyState icon={QrCode} title="No QR scans yet" description="Create a QR code and place it on tables, receipts or signage to start collecting scan data." action={<Button asChild variant="outline" className="h-10 bg-white"><Link to="/dashboard/qr-codes">Manage QR codes</Link></Button>} compact />}
          </DashboardCard>
        </section>
        <section>
          <SectionLabel>Needs attention</SectionLabel>
          <NeedsAttention attention={data.needs_attention} />
        </section>
      </> : null}
    </div>
  );
}
