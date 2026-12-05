import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CreditCard,
  MessageSquareText,
  ShieldAlert,
  TrendingUp,
  Users,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import {
  getSuperDashboard,
  money,
  shortDate,
  statusLabel,
  type SuperBusinessRow,
} from "@/lib/superadmin";
import {
  Badge,
  ErrorNote,
  LoadingRows,
  PageHeader,
  Panel,
  PlanBadge,
  StatCard,
  Td,
  Th,
} from "@/pages/super/SuperUi";

export default function SuperDashboard() {
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["super", "dashboard"],
    queryFn: () => getSuperDashboard(),
  });

  const data = query.data;
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = data?.businesses ?? [];
    if (!needle) return list;
    return list.filter((row) =>
      `${row.name} ${row.slug} ${row.plan_key ?? ""} ${row.status ?? ""}`.toLowerCase().includes(needle),
    );
  }, [data?.businesses, search]);

  const maxMrr = Math.max(1, ...(data?.mrr_history ?? []).map((point) => point.mrr_cents));

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Platform health, subscriptions, and businesses."
        actions={
          <>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search businesses"
              className="h-9 w-56 rounded-lg border border-stone-200 bg-white px-3 text-sm"
            />
            <Link
              to="/platform"
              className="inline-flex h-9 items-center rounded-lg border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
            >
              Read-only view
            </Link>
          </>
        }
      />

      {query.isPending ? <LoadingRows rows={3} /> : null}
      {query.isError ? <ErrorNote>Could not load the platform dashboard. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {data ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total businesses"
              value={data.stats.total_businesses}
              hint={`${data.stats.suspended_businesses} suspended`}
              icon={<Building2 className="h-4 w-4" aria-hidden="true" />}
              tone="blue"
            />
            <StatCard
              label="Active subscriptions"
              value={data.stats.active_subscriptions}
              hint={`${data.stats.trialing_subscriptions} trialing`}
              icon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
              tone="emerald"
            />
            <StatCard
              label="MRR"
              value={money(data.stats.mrr_cents)}
              hint="Active and past-due subscriptions"
              icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
              tone="amber"
            />
            <StatCard
              label="Total customers"
              value={data.stats.total_customers}
              hint={`${data.stats.total_sms_sent} SMS sent this period`}
              icon={<Users className="h-4 w-4" aria-hidden="true" />}
              tone="stone"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <Panel className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-stone-950">MRR trend</p>
                  <p className="text-xs text-stone-500">Paid manual/platform invoices, last 6 months.</p>
                </div>
                <span className="text-xs font-medium text-stone-500">Current: {money(data.stats.mrr_cents)}</span>
              </div>
              <div className="flex h-32 items-end gap-2">
                {data.mrr_history.map((point) => (
                  <div key={point.month} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex w-full flex-1 items-end">
                      <div
                        className="w-full rounded-t-md bg-stone-900/80"
                        style={{ height: `${Math.max(4, (point.mrr_cents / maxMrr) * 100)}%` }}
                        title={`${point.label}: ${money(point.mrr_cents)}`}
                      />
                    </div>
                    <span className="text-[10px] text-stone-400">{point.label}</span>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel className="p-4">
              <p className="mb-3 text-sm font-semibold text-stone-950">Plan distribution</p>
              <div className="space-y-2">
                {data.plan_dist.map((plan) => {
                  const total = Math.max(1, data.plan_dist.reduce((sum, p) => sum + p.count, 0));
                  return (
                    <div key={plan.key} className="flex items-center gap-2">
                      <span className="w-20 shrink-0 text-xs text-stone-500">{plan.name}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-stone-900"
                          style={{ width: `${Math.max(3, (plan.count / total) * 100)}%` }}
                        />
                      </div>
                      <span className="w-6 text-right text-xs font-semibold tabular-nums text-stone-700">
                        {plan.count}
                      </span>
                      {!plan.active ? <Badge tone="void">off</Badge> : null}
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>

          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
              <p className="text-sm font-semibold text-stone-950">Businesses</p>
              <span className="text-xs text-stone-500">{rows.length} shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-stone-100 bg-stone-50/60">
                  <tr>
                    <Th>Business</Th>
                    <Th>Plan</Th>
                    <Th>Status</Th>
                    <Th>Customers</Th>
                    <Th>MRR</Th>
                    <Th>Trial / renewal</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((row) => (
                    <BusinessRow key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No businesses match that search.</p> : null}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel className="p-4">
              <div className="mb-3 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-stone-950">Needs attention</p>
              </div>
              <div className="divide-y divide-stone-100">
                {data.expiring_trials.map((trial) => (
                  <Link
                    key={trial.business_id}
                    to={`/super/businesses/${trial.business_id}`}
                    className="flex items-start gap-3 py-2.5 hover:bg-stone-50"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-stone-900">{trial.business_name} trial</span>
                      <span className="block text-[11px] text-stone-500">
                        {trial.plan_name} · {trial.days_left == null ? "unknown" : trial.days_left < 0 ? `${Math.abs(trial.days_left)} days overdue` : `${trial.days_left} days left`}
                      </span>
                    </span>
                  </Link>
                ))}
                {data.expiring_trials.length === 0 ? (
                  <p className="py-4 text-xs text-stone-500">No trials ending in the next 14 days.</p>
                ) : null}
              </div>
            </Panel>

            <Panel className="p-4">
              <div className="mb-3 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-stone-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-stone-950">System alerts</p>
              </div>
              <div className="divide-y divide-stone-100">
                {data.alerts.map((alert) => (
                  <div key={alert.key} className="flex items-start gap-3 py-2.5">
                    <span className={alert.severity === "warning" ? "mt-0.5 text-amber-600" : "mt-0.5 text-stone-400"}>
                      <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-stone-900">{alert.title}</p>
                      <p className="text-[11px] text-stone-500">{alert.description}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-stone-400">
                Messaging mode: {data.messaging_mode} · Test mode: {data.test_mode}
              </p>
            </Panel>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BusinessRow({ row }: { row: SuperBusinessRow }) {
  const navigate = useNavigate();
  const detailPath = `/super/businesses/${row.id}`;

  return (
    <tr
      className="cursor-pointer hover:bg-stone-50"
      onClick={() => navigate(detailPath)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          navigate(detailPath);
        }
      }}
      tabIndex={0}
    >
      <Td>
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-100 text-[10px] font-semibold text-stone-600">
            {row.name.slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-medium text-stone-950">{row.name}</span>
            <span className="block truncate text-[11px] text-stone-400">{row.slug}</span>
          </span>
          {row.suspended ? <Badge tone="past_due">suspended</Badge> : null}
        </div>
      </Td>
      <Td><PlanBadge planKey={row.plan_key} name={row.plan_name} /></Td>
      <Td>
        <Badge tone={row.status ?? undefined}>{statusLabel(row.status)}</Badge>
      </Td>
      <Td className="tabular-nums">{row.customer_count}</Td>
      <Td className="tabular-nums">{money(row.mrr_cents)}</Td>
      <Td className="text-[11px] text-stone-500">
        {row.trial_ends_at ? `Trial ends ${shortDate(row.trial_ends_at)}` : row.current_period_end ? shortDate(row.current_period_end) : "—"}
      </Td>
      <Td>
        <Link
          to={detailPath}
          onClick={(event) => event.stopPropagation()}
          className="text-[11px] font-semibold text-stone-900 underline-offset-4 hover:underline"
        >
          Manage →
        </Link>
      </Td>
    </tr>
  );
}
