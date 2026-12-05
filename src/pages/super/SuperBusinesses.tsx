import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Link } from "react-router-dom";

import { getSuperDashboard, money, shortDate, statusLabel } from "@/lib/superadmin";
import { Badge, ErrorNote, LoadingRows, PageHeader, Panel, PlanBadge, Td, Th } from "@/pages/super/SuperUi";

export default function SuperBusinesses() {
  const [search, setSearch] = useState("");
  const [onlySuspended, setOnlySuspended] = useState(false);
  const query = useQuery({ queryKey: ["super", "businesses"], queryFn: () => getSuperDashboard() });

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (query.data?.businesses ?? []).filter((row) => {
      if (onlySuspended && !row.suspended) return false;
      if (!needle) return true;
      return `${row.name} ${row.slug} ${row.plan_key ?? ""} ${row.status ?? ""}`.toLowerCase().includes(needle);
    });
  }, [onlySuspended, query.data?.businesses, search]);

  return (
    <div>
      <PageHeader title="Businesses" description="Every tenant, their plan, status, and usage." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, slug, plan, status"
            className="h-9 w-72 rounded-lg border border-stone-200 bg-white pl-8 pr-3 text-sm"
          />
        </div>
        <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={onlySuspended}
            onChange={(event) => setOnlySuspended(event.target.checked)}
            className="h-4 w-4 rounded border-stone-300"
          />
          Suspended only
        </label>
        <span className="text-xs text-stone-500">{rows.length} businesses</span>
      </div>

      {query.isPending ? <LoadingRows rows={6} /> : null}
      {query.isError ? <ErrorNote>Could not load businesses. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {query.data ? (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="border-b border-stone-100 bg-stone-50/60">
                <tr>
                  <Th>Business</Th>
                  <Th>Type</Th>
                  <Th>Plan</Th>
                  <Th>Status</Th>
                  <Th>Customers</Th>
                  <Th>SMS</Th>
                  <Th>MRR</Th>
                  <Th>Created</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    <Td>
                      <Link to={`/super/businesses/${row.id}`} className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-100 text-[10px] font-semibold text-stone-600">
                          {row.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-stone-950">{row.name}</span>
                          <span className="block truncate text-[11px] text-stone-400">{row.slug}</span>
                        </span>
                      </Link>
                    </Td>
                    <Td className="capitalize">{row.business_type}</Td>
                    <Td><PlanBadge planKey={row.plan_key} name={row.plan_name} /></Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={row.status ?? undefined}>{statusLabel(row.status)}</Badge>
                        {row.suspended ? <Badge tone="past_due">suspended</Badge> : null}
                        {row.cancel_at_period_end ? <Badge tone="void">cancel@end</Badge> : null}
                      </div>
                    </Td>
                    <Td className="tabular-nums">{row.customer_count}</Td>
                    <Td className="tabular-nums">{row.sms_sent}</Td>
                    <Td className="tabular-nums">{money(row.mrr_cents)}</Td>
                    <Td className="text-[11px] text-stone-500">{shortDate(row.created_at)}</Td>
                    <Td>
                      <Link to={`/super/businesses/${row.id}`} className="text-[11px] font-semibold text-stone-900 underline-offset-4 hover:underline">
                        Manage →
                      </Link>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No businesses match those filters.</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}
