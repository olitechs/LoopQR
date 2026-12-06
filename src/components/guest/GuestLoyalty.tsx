import { useRef, useState } from "react";
import { Check, Copy, Gift, Loader2, Sparkles, Star } from "lucide-react";
import { toast } from "sonner";

import type { GuestEngagement, GuestRewardCatalogItem } from "@/lib/guestEngagement";
import { formatGuestDate } from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";

const REASON_LABEL: Record<string, string> = {
  order_earn: "Order points",
  review: "Review points",
  birthday: "Birthday points",
  referral: "Referral points",
  offer_claim: "Offer bonus",
  redemption: "Reward redeemed",
  expiry: "Points expired",
  adjustment: "Adjustment",
};

export function GuestLoyaltySummary({
  engagement,
  brandColor,
  onOpenWallet,
}: {
  engagement: GuestEngagement;
  brandColor: string;
  onOpenWallet: () => void;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const { loyalty } = engagement;
  if (!loyalty.enabled) return null;

  const pct = Math.round(Math.min(1, Math.max(0, loyalty.progress)) * 100);

  return (
    <button
      type="button"
      onClick={onOpenWallet}
      aria-label={`Loyalty wallet, ${loyalty.balance} points, ${loyalty.tier} tier`}
      className="w-full rounded-2xl p-4 text-left shadow-card transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
      style={{ backgroundColor: color, color: text }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] opacity-70">
            Loyalty points
          </p>
          <p className="mt-0.5 text-2xl font-bold leading-tight tabular-nums">
            {loyalty.balance.toLocaleString()}
          </p>
        </div>
        <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold">
          {loyalty.tier}
        </span>
      </div>
      {loyalty.nextTier && loyalty.pointsToNextTier != null ? (
        <>
          <div
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/25"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progress to ${loyalty.nextTier}`}
          >
            <div
              className="h-full rounded-full bg-white transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs opacity-80">
            {loyalty.pointsToNextTier.toLocaleString()} pts to {loyalty.nextTier}
          </p>
        </>
      ) : (
        <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Top tier reached — enjoy the perks
        </p>
      )}
      <span className="sr-only">Tap to open your loyalty wallet</span>
      <span aria-hidden="true" className="mt-1 block text-[11px] font-semibold opacity-70">
        Tap to open wallet →
      </span>
    </button>
  );
}

export function GuestLoyaltyWallet({
  engagement,
  brandColor,
  onRedeem,
}: {
  engagement: GuestEngagement;
  brandColor: string;
  onRedeem: (item: GuestRewardCatalogItem, idempotencyKey: string) => Promise<void>;
}) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const { loyalty } = engagement;
  const [busyId, setBusyId] = useState<string | null>(null);
  const keysRef = useRef(new Map<string, string>());

  if (!loyalty.enabled) {
    return (
      <section className="rounded-2xl border border-stone-200 bg-white p-5 text-center shadow-card">
        <p className="text-sm font-semibold text-stone-950">Points are coming soon</p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          This venue hasn't turned on points yet. Your visit stamps still count.
        </p>
      </section>
    );
  }

  async function handleRedeem(item: GuestRewardCatalogItem) {
    const existing = keysRef.current.get(item.id);
    const key = existing ?? crypto.randomUUID();
    keysRef.current.set(item.id, key);
    setBusyId(item.id);
    try {
      await onRedeem(item, key);
      keysRef.current.delete(item.id);
    } catch {
      // keep the same key so a retry can't double-spend
    } finally {
      setBusyId(null);
    }
  }

  const activeVouchers = loyalty.vouchers.filter((v) => v.status === "active");

  return (
    <div className="space-y-3.5">
      <section
        className="rounded-2xl p-4 shadow-card"
        style={{ backgroundColor: color, color: text }}
        aria-label="Points balance"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] opacity-70">
              Points balance
            </p>
            <p className="text-3xl font-bold tabular-nums">{loyalty.balance.toLocaleString()}</p>
          </div>
          <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold">
            {loyalty.tier}
          </span>
        </div>
        {loyalty.nextTier && loyalty.pointsToNextTier != null ? (
          <p className="mt-1 text-xs opacity-80">
            Earn {loyalty.pointsToNextTier.toLocaleString()} more pts to reach {loyalty.nextTier}
          </p>
        ) : null}
      </section>

      {activeVouchers.length > 0 ? (
        <section aria-label="Your vouchers">
          <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
            Your vouchers
          </p>
          <ul className="space-y-2">
            {activeVouchers.map((voucher) => (
              <li
                key={voucher.id}
                className="flex items-center gap-3 rounded-2xl border border-dashed border-stone-300 bg-white p-3 shadow-card"
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: withAlpha(color, 0.12), color }}
                >
                  <Gift className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-stone-950">{voucher.title}</p>
                  <p className="text-xs font-semibold tracking-wider text-stone-600">{voucher.code}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Copy voucher code ${voucher.code}`}
                  onClick={() => {
                    void navigator.clipboard?.writeText(voucher.code);
                    toast.success("Voucher code copied");
                  }}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Redeem points">
        <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Redeem points
        </p>
        {loyalty.rewardCatalog.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-500 shadow-card">
            No rewards available yet. Keep earning — new rewards appear here.
          </div>
        ) : (
          <ul className="space-y-2">
            {loyalty.rewardCatalog.map((item) => {
              const affordable = loyalty.balance >= item.pointsCost;
              return (
                <li
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-card"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-950">{item.title}</p>
                    {item.description ? (
                      <p className="mt-0.5 line-clamp-1 text-xs text-stone-500">{item.description}</p>
                    ) : null}
                    <p className="mt-0.5 text-xs font-semibold text-stone-600">
                      {item.pointsCost.toLocaleString()} pts
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!affordable || busyId === item.id}
                    onClick={() => void handleRedeem(item)}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                    style={{ backgroundColor: color, color: text }}
                    aria-label={affordable ? `Redeem ${item.title} for ${item.pointsCost} points` : `${item.title} needs ${item.pointsCost} points`}
                  >
                    {busyId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    {affordable ? "Redeem" : "Locked"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Points history">
        <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
          Points history
        </p>
        {loyalty.history.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-500 shadow-card">
            No points yet — your first order will start earning.
          </div>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-4 shadow-card">
            {loyalty.history.slice(0, 15).map((tx) => (
              <li key={tx.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-stone-900">
                    {REASON_LABEL[tx.reason] ?? tx.reason}
                    {tx.note ? <span className="text-stone-400"> · {tx.note}</span> : null}
                  </p>
                  <p className="text-[11px] text-stone-400">{formatGuestDate(tx.createdAt)}</p>
                </div>
                <span
                  className={
                    "text-sm font-bold tabular-nums " +
                    (tx.delta >= 0 ? "text-emerald-600" : "text-stone-500")
                  }
                >
                  {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function GuestReviewForm({
  brandColor,
  title,
  onSubmit,
}: {
  brandColor: string;
  title: string;
  onSubmit: (rating: number, comment: string) => Promise<number>;
}) {
  const color = normalizeHexColor(brandColor);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [donePoints, setDonePoints] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (rating < 1 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const pts = await onSubmit(rating, comment.trim());
      setDonePoints(pts);
    } catch {
      setError("Couldn't post your review. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (donePoints !== null) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
        <Check className="mx-auto h-5 w-5 text-emerald-600" aria-hidden="true" />
        <p className="mt-1 text-sm font-semibold text-emerald-950">Thanks for your review!</p>
        {donePoints > 0 ? (
          <p className="text-xs text-emerald-800">You earned {donePoints} points.</p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card" aria-label={title}>
      <p className="text-sm font-semibold text-stone-950">{title}</p>
      <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} star${value === 1 ? "" : "s"}`}
            onClick={() => setRating(value)}
            className="flex h-10 w-10 items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          >
            <Star
              className="h-6 w-6"
              style={{
                color: value <= rating ? color : "#D6D3D1",
                fill: value <= rating ? color : "transparent",
              }}
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value.slice(0, 2000))}
        rows={2}
        placeholder="How was it? (optional)"
        aria-label="Review comment"
        className="mt-2 w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
      />
      {error ? (
        <p role="alert" className="mt-2 text-xs text-rose-600">{error}</p>
      ) : null}
      <button
        type="button"
        disabled={rating < 1 || busy}
        onClick={() => void submit()}
        className="mt-2 inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        style={{ backgroundColor: color, color: readableTextColor(color) }}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
        Post review
      </button>
    </section>
  );
}
