import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ClipboardList,
  MessageCircle,
  RefreshCw,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  StatusPill,
  formatDateTime,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  listOrderRequests,
  updateOrderStatus,
  type OrderRequest,
  type OrderStatus,
} from "@/lib/dashboard/assistantApi";
import { useSound } from "@/lib/sound";
import { cn } from "@/lib/utils";

type NormalizedStatus = "pending" | "confirmed" | "ready" | "collected" | "cancelled";

const FILTERS: Array<{ id: "all" | NormalizedStatus; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "New" },
  { id: "confirmed", label: "Confirmed" },
  { id: "ready", label: "Ready" },
  { id: "collected", label: "Collected" },
  { id: "cancelled", label: "Cancelled" },
];

function normalizeStatus(status: OrderStatus): NormalizedStatus {
  switch (status) {
    case "new":
    case "pending":
      return "pending";
    case "acknowledged":
    case "confirmed":
      return "confirmed";
    case "ready":
      return "ready";
    case "done":
    case "collected":
      return "collected";
    case "cancelled":
      return "cancelled";
    default:
      return "pending";
  }
}

const STATUS_LABEL: Record<NormalizedStatus, string> = {
  pending: "New",
  confirmed: "Confirmed",
  ready: "Ready",
  collected: "Collected",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<
  NormalizedStatus,
  "neutral" | "success" | "warning" | "danger" | "info"
> = {
  pending: "warning",
  confirmed: "info",
  ready: "success",
  collected: "neutral",
  cancelled: "danger",
};

function formatMoney(cents: number | null, currency: string | null): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  const code = (currency || "USD").toUpperCase();
  const amount = cents / 100;
  return `${code} ${new Intl.NumberFormat("en-US", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}

function orderLabel(orderType: string | null): string {
  if (orderType === "dine_in" || orderType === "dine-in") return "Dine in";
  if (orderType === "takeaway") return "Takeaway";
  return "Order";
}

export default function Orders() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const { play } = useSound();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useQuery<OrderRequest[]>({
    queryKey: ["dashboard", "order-requests", businessId],
    queryFn: () => listOrderRequests(businessId as string),
    enabled: Boolean(businessId),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const orders = useMemo(
    () =>
      [...(query.data ?? [])].sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      ),
    [query.data],
  );

  const counts = useMemo(() => {
    const result: Record<NormalizedStatus, number> = {
      pending: 0,
      confirmed: 0,
      ready: 0,
      collected: 0,
      cancelled: 0,
    };
    for (const order of orders) result[normalizeStatus(order.status)] += 1;
    return result;
  }, [orders]);

  const visible = useMemo(
    () =>
      filter === "all"
        ? orders
        : orders.filter((order) => normalizeStatus(order.status) === filter),
    [orders, filter],
  );

  async function act(order: OrderRequest, status: OrderStatus) {
    setBusyId(order.id);
    try {
      await updateOrderStatus(order.id, status);
      await query.refetch();
      play("success");
      toast.success(`Order marked ${STATUS_LABEL[normalizeStatus(status)].toLowerCase()}`);
    } catch (caught) {
      play("error");
      toast.error(
        caught instanceof Error ? caught.message : "Could not update the order.",
      );
    } finally {
      setBusyId(null);
    }
  }

  if (!businessId) {
    return (
      <DashboardCard>
        <EmptyState
          icon={ShoppingBag}
          title="No business selected"
          description="This account is not linked to a business yet."
        />
      </DashboardCard>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        description="Guest orders arrive here. Auto-refreshes every 30 seconds."
        actions={
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-2 bg-white"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              className={cn("h-4 w-4", query.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Refresh
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => {
          const active = filter === item.id;
          const count =
            item.id === "all" ? orders.length : counts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={active}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors",
                active
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
              )}
            >
              {item.label}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px]",
                  active ? "bg-white/15 text-white" : "bg-stone-100 text-stone-500",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {query.isPending ? (
        <LoadingBlock rows={4} />
      ) : query.isError ? (
        <DashboardCard>
          <ErrorState
            title="Couldn't load orders"
            description={
              query.error instanceof Error
                ? query.error.message
                : "Check your connection and try again."
            }
            onRetry={() => void query.refetch()}
          />
        </DashboardCard>
      ) : visible.length === 0 ? (
        <DashboardCard>
          <EmptyState
            icon={ClipboardList}
            title={
              filter === "all"
                ? "No orders yet"
                : `No ${STATUS_LABEL[filter as NormalizedStatus].toLowerCase()} orders`
            }
            description="Orders sent from the guest menu will appear here."
          />
        </DashboardCard>
      ) : (
        <ul className="space-y-3">
          {visible.map((order) => {
            const status = normalizeStatus(order.status);
            const busy = busyId === order.id;
            const total =
              order.subtotal_cents ??
              order.items.reduce(
                (sum, line) =>
                  sum + (line.price_cents ?? 0) * Math.max(1, line.qty),
                0,
              );
            return (
              <li key={order.id}>
                <DashboardCard className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-stone-950">
                          <UtensilsCrossed
                            className="h-4 w-4 text-stone-400"
                            aria-hidden="true"
                          />
                          {orderLabel(order.order_type)}
                        </span>
                        <StatusPill tone={STATUS_TONE[status]}>
                          {STATUS_LABEL[status]}
                        </StatusPill>
                        {order.whatsapp_sent ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600">
                            <MessageCircle
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            WhatsApp
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm font-medium text-stone-800">
                        {order.customer_name?.trim() || "Guest"}
                      </p>
                      <p className="text-[11px] text-stone-400">
                        {formatDateTime(order.created_at)} · #
                        {order.id.slice(0, 8).toUpperCase()}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-stone-950">
                        {formatMoney(total, order.currency)}
                      </p>
                      <p className="text-[11px] text-stone-400">
                        {order.items.reduce(
                          (sum, line) => sum + Math.max(1, line.qty),
                          0,
                        )}{" "}
                        items
                      </p>
                    </div>
                  </div>

                  <ul className="divide-y divide-stone-100 rounded-xl border border-stone-100 bg-stone-50/60 px-3">
                    {order.items.map((line, index) => (
                      <li
                        key={`${line.item_id}-${index}`}
                        className="flex items-center justify-between gap-3 py-2 text-sm"
                      >
                        <span className="min-w-0 truncate text-stone-700">
                          <span className="font-semibold text-stone-900">
                            {line.qty}×
                          </span>{" "}
                          {line.name}
                        </span>
                        <span className="shrink-0 text-xs text-stone-500">
                          {line.price_cents == null
                            ? "Price on request"
                            : formatMoney(
                                line.price_cents * line.qty,
                                order.currency,
                              )}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {order.note ? (
                    <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                      <span className="font-semibold">Note:</span> {order.note}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    {status === "pending" ? (
                      <>
                        <Button
                          type="button"
                          className="h-9 bg-stone-900 px-3 text-xs text-white hover:bg-stone-800"
                          disabled={busy}
                          onClick={() => void act(order, "confirmed")}
                        >
                          Confirm
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 bg-white px-3 text-xs"
                          disabled={busy}
                          onClick={() => void act(order, "cancelled")}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {status === "confirmed" ? (
                      <>
                        <Button
                          type="button"
                          className="h-9 bg-stone-900 px-3 text-xs text-white hover:bg-stone-800"
                          disabled={busy}
                          onClick={() => void act(order, "ready")}
                        >
                          Mark ready
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 bg-white px-3 text-xs"
                          disabled={busy}
                          onClick={() => void act(order, "cancelled")}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : null}
                    {status === "ready" ? (
                      <Button
                        type="button"
                        className="h-9 bg-stone-900 px-3 text-xs text-white hover:bg-stone-800"
                        disabled={busy}
                        onClick={() => void act(order, "collected")}
                      >
                        Mark collected
                      </Button>
                    ) : null}
                    {status === "cancelled" ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 bg-white px-3 text-xs"
                        disabled={busy}
                        onClick={() => void act(order, "confirmed")}
                      >
                        Reopen
                      </Button>
                    ) : null}
                  </div>
                </DashboardCard>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
