import { Bell, BellOff, CheckCheck } from "lucide-react";

import type { GuestEngagement } from "@/lib/guestEngagement";
import { formatGuestDate } from "@/lib/guest";

export function GuestNotifications({
  engagement,
  runAction,
  onOpenPath,
}: {
  engagement: GuestEngagement;
  runAction: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  onOpenPath: (path: string | null) => void;
}) {
  if (engagement.notifications.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <BellOff className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-semibold text-stone-950">All quiet</p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          Order updates, booking confirmations and offers will show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-0.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          {engagement.unreadCount} unread
        </p>
        <button
          type="button"
          disabled={engagement.unreadCount === 0}
          onClick={() => void runAction("mark_notification_read", {})}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        >
          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Mark all read
        </button>
      </div>
      <ul className="space-y-2">
        {engagement.notifications.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => {
                if (!n.read) void runAction("mark_notification_read", { id: n.id });
                onOpenPath(n.path);
              }}
              className={
                "flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                (n.read
                  ? "border-stone-200 bg-white hover:bg-stone-50"
                  : "border-stone-300 bg-stone-100 hover:bg-stone-50")
              }
              aria-label={`${n.title}${n.read ? "" : ", unread"}`}
            >
              <span
                className={
                  "mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full " +
                  (n.read ? "bg-stone-100 text-stone-400" : "bg-stone-900 text-white")
                }
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-stone-950">{n.title}</span>
                {n.body ? (
                  <span className="mt-0.5 block text-xs leading-5 text-stone-500">{n.body}</span>
                ) : null}
                <span className="mt-0.5 block text-[11px] text-stone-400">
                  {formatGuestDate(n.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              </span>
              {!n.read ? (
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
