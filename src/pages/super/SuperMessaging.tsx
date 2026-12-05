import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Mail, MessageSquareText } from "lucide-react";

import { dateTime, getSuperMessaging } from "@/lib/superadmin";
import { Badge, ErrorNote, LoadingRows, PageHeader, Panel, StatCard, Td, Th } from "@/pages/super/SuperUi";

export default function SuperMessaging() {
  const query = useQuery({ queryKey: ["super", "messaging"], queryFn: getSuperMessaging });
  const data = query.data;

  return (
    <div>
      <PageHeader title="Messaging" description="Provider mode and recent message-log activity." />

      {query.isPending ? <LoadingRows rows={4} /> : null}
      {query.isError ? <ErrorNote>Could not load messaging. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {data ? (
        <div className="space-y-4">
          <div
            className={
              "flex items-start gap-3 rounded-xl border p-4 " +
              (data.mode === "live"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900")
            }
          >
            {data.mode === "live" ? (
              <MessageSquareText className="mt-0.5 h-4 w-4" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-semibold">
                MESSAGING_MODE={data.mode} · TEST_MODE={data.test_mode}
              </p>
              <p className="mt-0.5 text-xs opacity-80">
                {data.mode === "live"
                  ? "Real provider configured. Confirm allowlists before sending."
                  : "Mock/test mode. No real SMS or email leaves the system."}
              </p>
              {data.allowlist ? <p className="mt-1 text-xs opacity-80">Allowlist: {data.allowlist}</p> : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Messages (latest 200)" value={data.stats.total} tone="stone" icon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />} />
            <StatCard label="Sent" value={data.stats.sent} tone="emerald" />
            <StatCard label="Queued" value={data.stats.queued} tone="blue" />
            <StatCard label="Failed" value={data.stats.failed} tone="rose" />
            <StatCard label="Skipped" value={data.stats.skipped} tone="amber" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Panel className="flex items-center gap-3 p-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs text-stone-500">SMS</p>
                <p className="text-lg font-semibold tabular-nums text-stone-950">{data.stats.sms}</p>
              </div>
            </Panel>
            <Panel className="flex items-center gap-3 p-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs text-stone-500">Email</p>
                <p className="text-lg font-semibold tabular-nums text-stone-950">{data.stats.email}</p>
              </div>
            </Panel>
          </div>

          <Panel className="overflow-hidden">
            <div className="border-b border-stone-100 px-4 py-3">
              <p className="text-sm font-semibold text-stone-950">Recent messages</p>
              <p className="text-xs text-stone-500">Latest 200 across all businesses. Bodies are not shown.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead className="border-b border-stone-100 bg-stone-50/60">
                  <tr>
                    <Th>Business</Th>
                    <Th>Automation</Th>
                    <Th>Channel</Th>
                    <Th>Status</Th>
                    <Th>Created</Th>
                    <Th>Sent</Th>
                    <Th>Error / skip</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.recent.map((message) => (
                    <tr key={message.id} className="hover:bg-stone-50">
                      <Td>
                        <span className="block font-medium text-stone-900">{message.business?.name ?? "—"}</span>
                        <span className="block text-[11px] text-stone-400">{message.business?.slug ?? ""}</span>
                      </Td>
                      <Td className="font-mono text-[11px]">{message.automation_key}</Td>
                      <Td className="uppercase">{message.channel}</Td>
                      <Td><Badge tone={message.status}>{message.status}</Badge></Td>
                      <Td className="text-stone-500">{dateTime(message.created_at)}</Td>
                      <Td className="text-stone-500">{dateTime(message.sent_at)}</Td>
                      <Td className="max-w-[260px] truncate text-stone-500">{message.error ?? message.skip_reason ?? "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.recent.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No messages logged yet.</p> : null}
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
