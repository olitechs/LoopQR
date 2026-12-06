import { Check, Clock3, XCircle } from "lucide-react";

import type { GuestCatalogItem } from "@/lib/guest";
import { formatGuestMoney } from "@/lib/guest";
import {
  estimatePrepMinutes,
  normalizeOrderStatus,
  type GuestTrackedOrder,
} from "@/lib/guestEngagement";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

const STEPS = [
  { id: "received", label: "Received" },
  { id: "accepted", label: "Accepted" },
  { id: "ready", label: "Ready" },
  { id: "done", label: "Completed" },
] as const;

export function GuestOrderTracking({
  order,
  items,
  brandColor,
}: {
  order: GuestTrackedOrder;
  items: GuestCatalogItem[];
  brandColor: string;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const current = normalizeOrderStatus(order.status);
  const durations = Object.fromEntries(items.map((i) => [i.id, i.duration_minutes]));
  const eta = estimatePrepMinutes(order, durations);
  const cancelled = current === "cancelled";
  const currentIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.id === current),
  );

  return (
    <section
      aria-label="Active order"
      className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Your order
        </p>
        {order.totalCents != null ? (
          <p className="text-xs font-semibold text-stone-700">
            {formatGuestMoney(order.totalCents, order.currency)}
          </p>
        ) : null}
      </div>

      {cancelled ? (
        <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-rose-600">
          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          This order was cancelled. Please ask the team if you need help.
        </p>
      ) : (
        <>
          <ol className="mt-3 flex items-start" aria-label={`Order status: ${current}`}>
            {STEPS.map((step, index) => {
              const done = index < currentIndex;
              const active = index === currentIndex;
              return (
                <li key={step.id} className="relative flex flex-1 flex-col items-center">
                  {index > 0 ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-1/2 top-3 h-0.5 w-full"
                      style={{
                        backgroundColor:
                          index <= currentIndex ? color : "rgba(0,0,0,0.08)",
                      }}
                    />
                  ) : null}
                  <span
                    className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold"
                    style={
                      active || done
                        ? { backgroundColor: color, color: text }
                        : { backgroundColor: "rgba(0,0,0,0.06)", color: "#78716C" }
                    }
                    aria-hidden="true"
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </span>
                  <span
                    className={
                      "mt-1 text-center text-[10px] font-semibold " +
                      (active ? "text-stone-900" : "text-stone-400")
                    }
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
          {eta ? (
            <p
              className="mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: withAlpha(color, 0.1), color: "#44403C" }}
            >
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              Ready in about {eta} min
            </p>
          ) : null}
        </>
      )}

      <p className="mt-2 truncate text-xs text-stone-500">
        {order.items.map((l) => `${l.qty}x ${l.name}`).join(" · ")}
      </p>
    </section>
  );
}
