import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { DashboardCard, ErrorState, LoadingBlock, PageHeader } from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { buySmsCredits, getBilling, openPortal, startCheckout, type BillingPlan, type PlanKey } from "@/lib/dashboard/billingApi";

function money(cents: number, yearly = false): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }) + (yearly ? "/yr" : "/mo");
}
function statusLabel(s: string | null | undefined): string {
  switch (s) {
    case "trialing": return "Trialing";
    case "active": return "Active";
    case "past_due": return "Past due";
    case "canceled": return "Canceled";
    case "paused": return "Paused";
    default: return "Unknown";
  }
}

export default function Billing() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const [interval, setInterval] = useState<"monthly" | "yearly">("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const [params] = useSearchParams();

  const query = useQuery({
    queryKey: ["dashboard", "billing", businessId],
    queryFn: () => getBilling(businessId!),
    enabled: Boolean(businessId),
  });

  const data = query.data;
  const sub = data?.subscription;
  const sms = data?.sms;

  async function checkout(planKey: PlanKey) {
    if (!businessId) return;
    setBusy(planKey);
    try { const { url } = await startCheckout(businessId, planKey, interval); if (url) window.location.href = url; }
    finally { setBusy(null); }
  }
  async function portal() {
    if (!businessId) return; setBusy("portal");
    try { const { url } = await openPortal(businessId); if (url) window.location.href = url; } finally { setBusy(null); }
  }
  async function topup(credits: number) {
    if (!businessId) return; setBusy("topup" + credits);
    try { const { url } = await buySmsCredits(businessId, credits); if (url) window.location.href = url; } finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Billing" description="Plan, renewal, SMS credits, and invoices." actions={
        <Button type="button" variant="outline" className="h-10 bg-white" disabled={!businessId || busy !== null} onClick={() => void portal()}>
          {busy === "portal" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />} Manage billing
        </Button>
      } />

      {params.get("checkout") === "success" ? <Banner tone="green">Checkout received. Your plan updates once Stripe confirms payment.</Banner> : null}
      {params.get("topup") === "success" ? <Banner tone="green">SMS credit top-up received. Credits are added once Stripe confirms payment.</Banner> : null}

      {query.isPending ? <LoadingBlock rows={4} /> : null}
      {query.isError ? <ErrorState title="Could not load billing" description="Check your connection and try again." onRetry={() => void query.refetch()} /> : null}

      {data ? <>
        <DashboardCard className="rounded-xl border-stone-200 p-5 shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Current plan</p>
              <p className="mt-1 text-xl font-semibold text-stone-950">{data.plan?.name ?? sub?.plan_key ?? "Starter"}</p>
              <p className="mt-1 text-sm text-stone-500">{statusLabel(sub?.status)}</p>
            </div>
            <div className="text-right text-sm text-stone-500">
              {sub?.status === "trialing" && data.trial_days_left != null ? <p>Trial: {data.trial_days_left} day{data.trial_days_left === 1 ? "" : "s"} left</p> : null}
              {sub?.current_period_end ? <p>Renews / ends {new Date(sub.current_period_end).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p> : null}
              {sub?.cancel_at_period_end ? <p className="text-amber-700">Cancels at period end</p> : null}
              {sub?.status === "past_due" ? <p className="text-amber-700">Past due. Update card to avoid interruption. {sub.grace_period_ends_at ? `Grace until ${new Date(sub.grace_period_ends_at).toLocaleDateString()}.` : ""}</p> : null}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-9 bg-white" disabled={busy !== null} onClick={() => void portal()}>Manage billing</Button>
            <Button type="button" variant="outline" className="h-9 bg-white" disabled={busy !== null} onClick={() => void portal()}>Invoices</Button>
          </div>
        </DashboardCard>

        {/* SMS credits */}
        <DashboardCard className="rounded-xl border-stone-200 p-5 shadow-none">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">SMS credits</p>
          <p className="mt-1 text-sm text-stone-600">{sms?.used ?? 0} used / {sms?.total ?? 0} included{sms ? ` Â· ${sms.remaining} remaining` : ""}</p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-900" style={{ width: `${Math.min(100, sms?.percent ?? 0)}%` }} />
          </div>
          {(sms?.percent ?? 0) >= 80 ? <Banner tone="amber">You've used {sms?.percent ?? 0}% of your SMS credits.</Banner> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {[500, 1000, 2500].map((n) => (
              <Button key={n} type="button" variant="outline" className="h-9 bg-white" disabled={busy !== null} onClick={() => void topup(n)}>
                {busy === "topup" + n ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null} +{n}
              </Button>
            ))}
          </div>
        </DashboardCard>

        {/* Plan comparison */}
        <DashboardCard className="rounded-xl border-stone-200 p-5 shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-stone-950">Plans</p>
            <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
              <button type="button" onClick={() => setInterval("monthly")} className={"h-8 rounded-md px-3 text-xs font-semibold " + (interval === "monthly" ? "bg-stone-900 text-white" : "text-stone-500")}>Monthly</button>
              <button type="button" onClick={() => setInterval("yearly")} className={"h-8 rounded-md px-3 text-xs font-semibold " + (interval === "yearly" ? "bg-stone-900 text-white" : "text-stone-500")}>Yearly</button>
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {data.plans.map((plan: BillingPlan) => {
              const price = interval === "yearly" ? plan.price_yearly_cents : plan.price_monthly_cents;
              const saving = plan.price_monthly_cents * 12 - plan.price_yearly_cents;
              return (
                <div key={plan.key} className={"rounded-xl border p-4 " + (plan.key === sub?.plan_key ? "border-stone-900" : "border-stone-200")}>
                  <p className="text-sm font-semibold text-stone-950">{plan.name}</p>
                  <p className="mt-1 text-lg font-semibold text-stone-950">{money(price, interval === "yearly")}</p>
                  {interval === "yearly" && saving > 0 ? <p className="text-xs text-emerald-700">Save {money(saving)}</p> : null}
                  <ul className="mt-3 space-y-1 text-xs text-stone-600">
                    <li>{plan.limits.locations ?? "Unlimited"} location{plan.limits.locations === 1 ? "" : "s"}</li>
                    <li>{plan.limits.sms_credits_monthly ?? 0} SMS credits / month</li>
                    <li>{plan.limits.customers_max ?? "Unlimited"} customers</li>
                    {(plan.limits.features ?? []).map((f) => <li key={f}>{featureLabel(f)}</li>)}
                  </ul>
                  <Button type="button" className="mt-4 h-9 w-full bg-stone-900 text-white hover:bg-stone-800" disabled={busy !== null || plan.key === sub?.plan_key} onClick={() => void checkout(plan.key)}>
                    {busy === plan.key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                    {plan.key === sub?.plan_key ? "Current plan" : "Choose"}
                  </Button>
                </div>
              );
            })}
          </div>
        </DashboardCard>
      </> : null}
    </div>
  );
}

function featureLabel(f: string): string {
  switch (f) {
    case "ai_assistant": return "AI assistant";
    case "referrals": return "Referrals";
    case "pos": return "POS";
    case "csv_export": return "CSV export";
    case "review_routing": return "Review routing";
    default: return f;
  }
}
function Banner({ tone, children }: { tone: "green" | "amber"; children: ReactNode }) {
  return <div className={"mt-3 rounded-lg border px-3 py-2 text-sm " + (tone === "green" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>{children}</div>;
}

