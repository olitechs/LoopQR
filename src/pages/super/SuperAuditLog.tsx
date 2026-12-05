import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";

import { dateTime, getSuperAudit } from "@/lib/superadmin";
import { ErrorNote, LoadingRows, PageHeader, Panel, Td, Th } from "@/pages/super/SuperUi";

export default function SuperAuditLog() {
  const query = useQuery({ queryKey: ["super", "audit"], queryFn: getSuperAudit });
  const [search, setSearch] = useState("");

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return query.data ?? [];
    return (query.data ?? []).filter((row) =>
      `${row.actor_name} ${row.action} ${row.target_type} ${row.target_id ?? ""}`.toLowerCase().includes(needle),
    );
  }, [query.data, search]);

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Append-only record of super-admin writes."
        actions={
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search actor, action, target"
              className="h-9 w-72 rounded-lg border border-stone-200 bg-white pl-8 pr-3 text-sm"
            />
          </div>
        }
      />

      {query.isPending ? <LoadingRows rows={6} /> : null}
      {query.isError ? <ErrorNote>Could not load the audit log. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {query.data ? (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-stone-100 bg-stone-50/60">
                <tr>
                  <Th>When</Th>
                  <Th>Actor</Th>
                  <Th>Action</Th>
                  <Th>Target</Th>
                  <Th>Details</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50">
                    <Td className="whitespace-nowrap text-stone-500">{dateTime(row.created_at)}</Td>
                    <Td className="font-medium text-stone-900">{row.actor_name}</Td>
                    <Td><span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-700">{row.action}</span></Td>
                    <Td className="text-stone-500">{row.target_type}{row.target_id ? ` · ${row.target_id.slice(0, 8)}` : ""}</Td>
                    <Td>
                      <code className="block max-w-[440px] truncate text-[11px] text-stone-500">
                        {JSON.stringify(row.metadata)}
                      </code>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No audit entries yet.</p> : null}
        </Panel>
      ) : null}
    </div>
  );
}
