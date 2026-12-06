import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  Send,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import type {
  GuestCatalog,
  GuestCatalogItem,
  GuestOrderLine,
  GuestOrderReceipt,
  GuestOrderType,
} from "@/lib/guest";
import {
  formatGuestMoney,
  orderTotal,
} from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

type GuestOrderProps = {
  catalog: GuestCatalog | null;
  businessName: string;
  brandColor: string;
  lines: GuestOrderLine[];
  orderType: GuestOrderType;
  name: string;
  note: string;
  submitting: boolean;
  error: string | null;
  receipt: GuestOrderReceipt | null;
  onSetOrderType: (value: GuestOrderType) => void;
  onSetName: (value: string) => void;
  onSetNote: (value: string) => void;
  onSetQty: (itemId: string, qty: number) => void;
  onSubmit: () => void;
  onBrowseMenu: () => void;
  onShareWhatsApp: () => void;
  onDismissReceipt: () => void;
  onBookNext?: () => void;
  suggestedItem?: GuestCatalogItem | null;
  onAddSuggested?: () => void;
  usualOrderLabel?: string;
  onReorderUsual?: () => void;
};

export function GuestOrder({
  catalog,
  businessName,
  brandColor,
  lines,
  orderType,
  name,
  note,
  submitting,
  error,
  receipt,
  onSetOrderType,
  onSetName,
  onSetNote,
  onSetQty,
  onSubmit,
  onBrowseMenu,
  onShareWhatsApp,
  onDismissReceipt,
  onBookNext,
  suggestedItem,
  onAddSuggested,
  usualOrderLabel,
  onReorderUsual,
}: GuestOrderProps) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const { totalCents, currency, hasUnpriced } = orderTotal(lines);
  const ordering = catalog?.allow_ordering !== false;

  if (receipt) {
    return (
      <div className="space-y-3.5">
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-3 text-base font-semibold text-emerald-950">
            Order sent
          </p>
          <p className="mt-1 text-sm leading-6 text-emerald-800">
            Show this confirmation to our team. We'll get it ready for you.
          </p>
          <p className="mt-2 text-xs font-medium uppercase tracking-[0.12em] text-emerald-700">
            {receipt.orderType === "dine-in" ? "Dine in" : "Takeaway"}
            {receipt.name ? ` · ${receipt.name}` : ""}
          </p>
          {receipt.pointsAwarded != null && receipt.pointsAwarded > 0 ? (
            <p
              className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-white"
              style={{ backgroundColor: color }}
            >
              +{receipt.pointsAwarded} loyalty points earned
            </p>
          ) : null}
        </section>

        {onBookNext || suggestedItem ? (
          <section
            aria-label="While you wait"
            className="rounded-2xl border px-4 py-3"
            style={{
              borderColor: withAlpha(color, 0.25),
              backgroundColor: withAlpha(color, 0.06),
            }}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-500">
              While you wait
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {onBookNext ? (
                <button
                  type="button"
                  onClick={onBookNext}
                  className="inline-flex h-9 items-center rounded-xl px-3 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  style={{ backgroundColor: color, color: text }}
                >
                  Book your next visit
                </button>
              ) : null}
              {suggestedItem && onAddSuggested ? (
                <button
                  type="button"
                  onClick={onAddSuggested}
                  className="inline-flex h-9 items-center rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  aria-label={`Add ${suggestedItem.name} to a new order`}
                >
                  Add {suggestedItem.name} next time
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Your order
          </p>
          <ul className="mt-2 divide-y divide-stone-100">
            {receipt.lines.map((line) => (
              <li
                key={line.item_id}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-stone-900">
                    {line.qty}x {line.name}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium text-stone-600">
                  {line.price_cents == null
                    ? "Price on request"
                    : formatGuestMoney(
                        line.price_cents * line.qty,
                        line.currency || currency,
                      )}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between border-t border-stone-100 pt-3">
            <span className="text-sm font-semibold text-stone-950">Total</span>
            <span className="text-sm font-semibold text-stone-950">
              {formatGuestMoney(receipt.totalCents, receipt.currency)}
            </span>
          </div>
          {receipt.note ? (
            <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2 text-xs leading-5 text-stone-600">
              <span className="font-semibold">Note:</span> {receipt.note}
            </p>
          ) : null}
        </section>

        <button
          type="button"
          onClick={onShareWhatsApp}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Send order on WhatsApp
        </button>
        <p className="text-center text-[11px] leading-5 text-stone-400">
          Opens WhatsApp with your order pre-filled. Send it to the business to
          confirm.
        </p>

        <button
          type="button"
          onClick={onDismissReceipt}
          className="inline-flex h-11 w-full items-center justify-center rounded-2xl border border-stone-200 bg-white text-sm font-semibold text-stone-700 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        >
          Start another order
        </button>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <ShoppingBag className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-semibold text-stone-950">
          Your order is empty
        </p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          Browse the menu and add a few dishes to get started.
        </p>
        <button
          type="button"
          onClick={onBrowseMenu}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
          Browse menu
        </button>
        {usualOrderLabel && onReorderUsual ? (
          <button
            type="button"
            onClick={onReorderUsual}
            className="mt-4 block w-full rounded-2xl border px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            style={{
              borderColor: withAlpha(color, 0.3),
              backgroundColor: withAlpha(color, 0.06),
            }}
            aria-label={`Reorder your usual: ${usualOrderLabel}`}
          >
            <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-500">
              Your usual order
            </span>
            <span className="mt-0.5 block truncate text-sm font-semibold text-stone-900">
              {usualOrderLabel}
            </span>
            <span className="mt-1 block text-xs font-bold" style={{ color }}>
              Tap to add it all →
            </span>
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex gap-2" role="group" aria-label="Order type">
          {(
            [
              { id: "takeaway", label: "Takeaway" },
              { id: "dine-in", label: "Dine in" },
            ] as Array<{ id: GuestOrderType; label: string }>
          ).map((option) => {
            const active = orderType === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSetOrderType(option.id)}
                aria-pressed={active}
                className={
                  "h-10 flex-1 rounded-xl border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                  (active
                    ? "border-transparent text-white shadow-sm"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50")
                }
                style={active ? { backgroundColor: color, color: text } : undefined}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Your order
        </p>
        <ul className="mt-1 divide-y divide-stone-100">
          {lines.map((line) => (
            <li key={line.item_id} className="flex items-center gap-3 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-500">
                <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-950">
                  {line.name}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">
                  {line.price_cents == null
                    ? "Price on request"
                    : formatGuestMoney(line.price_cents, line.currency || currency)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetQty(line.item_id, line.qty - 1)}
                  aria-label={`Decrease ${line.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span className="w-5 text-center text-sm font-semibold tabular-nums text-stone-900">
                  {line.qty}
                </span>
                <button
                  type="button"
                  onClick={() => onSetQty(line.item_id, line.qty + 1)}
                  aria-label={`Increase ${line.name}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-1 flex items-center justify-between border-t border-stone-100 pt-3">
          <span className="text-sm font-semibold text-stone-950">Total</span>
          <span className="text-sm font-semibold text-stone-950">
            {formatGuestMoney(totalCents, currency)}
          </span>
        </div>
        {hasUnpriced ? (
          <p className="mt-1 text-[11px] leading-5 text-stone-400">
            Some items are priced by the team. The final total is confirmed when
            they receive your order.
          </p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <label
          htmlFor="guest-order-note"
          className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400"
        >
          Order notes
        </label>
        <textarea
          id="guest-order-note"
          value={note}
          onChange={(event) => onSetNote(event.target.value.slice(0, 500))}
          rows={3}
          placeholder="Allergies, special requests…"
          className="mt-2 w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        />
      </section>

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <label
          htmlFor="guest-order-name"
          className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400"
        >
          Your name
        </label>
        <p className="mt-0.5 text-[11px] leading-5 text-stone-400">
          Sent with the order to the kitchen.
        </p>
        <input
          id="guest-order-name"
          type="text"
          value={name}
          onChange={(event) => onSetName(event.target.value.slice(0, 80))}
          autoComplete="given-name"
          placeholder="Your name"
          className="mt-2 h-11 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        />
      </section>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={onSubmit}
        disabled={submitting || !ordering}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
        style={{ backgroundColor: color, color: text }}
      >
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Send className="h-4 w-4" aria-hidden="true" />
        )}
        {submitting ? "Sending…" : `Send order to ${businessName}`}
      </button>

      <p className="text-center text-[11px] leading-5 text-stone-400">
        This sends your order request to the team. No payment is taken here.
      </p>

      {!ordering ? (
        <p
          className="rounded-2xl px-3 py-2 text-center text-xs leading-5 text-stone-600"
          style={{ backgroundColor: withAlpha(color, 0.08) }}
        >
          Online ordering is turned off for this business. Please ask the team
          to order.
        </p>
      ) : null}
    </div>
  );
}
