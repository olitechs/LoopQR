import { useState } from "react";

import { submitFeedback } from "@/lib/reviews";
import { useSound } from "@/lib/sound";

// Responsive, dismissible feedback invitation. NEVER blocks reward redemption
// or reward claiming; private feedback and public reviews are separate; no
// gating; no incentives. Dismissible; not repeatedly shown (caller controls
// frequency + feedback_requests tracking server-side).

export function FeedbackInvitation({
  token,
  onClose,
  businessName,
}: {
  token: string;
  onClose: () => void;
  businessName?: string;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [service, setService] = useState(0);
  const [food, setFood] = useState(0);
  const [atmosphere, setAtmosphere] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [showPublic, setShowPublic] = useState(false);
  const { play } = useSound();

  async function handleSubmit() {
    if (rating < 1 || submitting) return;
    setSubmitting(true);
    try {
      await submitFeedback({
        token,
        rating,
        comment: comment.trim() || null,
        serviceRating: service || null,
        foodRating: food || null,
        atmosphereRating: atmosphere || null,
      });
      play("send");
      setDone(true);
      // Public review step is separate; shown to EVERYONE regardless of rating.
      setShowPublic(true);
    } catch {
      // private feedback failure must not block anything
    } finally {
      setSubmitting(false);
    }
  }

  function dismiss() {
    // caller should persist dismissal in feedback_requests (status=dismissed)
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/40 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How was your experience?"
    >
      <button type="button" aria-label="Close" onClick={dismiss} className="absolute inset-0" />
      <div className="relative z-10 w-full max-w-md rounded-t-3xl bg-white p-5 shadow-overlay sm:rounded-3xl safe-bottom">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-stone-950">How was your experience?</h2>
            <p className="mt-1 text-sm leading-5 text-stone-500">Your feedback helps us improve our service.</p>
          </div>
          <button type="button" onClick={dismiss} aria-label="Dismiss" className="h-10 w-10 rounded-control text-stone-500 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400">✕</button>
        </div>

        {!done ? (
          <>
            <div className="mt-4 flex justify-center gap-1" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={rating === star}
                  aria-label={`${star} star${star === 1 ? "" : "s"}`}
                  onClick={() => { setRating(star); play("tap"); }}
                  className={`h-11 w-11 rounded-control text-2xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${rating >= star ? "text-amber-500" : "text-stone-300"}`}
                >★</button>
              ))}
            </div>

            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Comment (optional)"
              aria-label="Comment"
              className="mt-3 w-full rounded-control border border-stone-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            />

            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-stone-600">Optional: service, food, atmosphere</summary>
              <div className="mt-2 space-y-2">
                {([["Service", service, setService], ["Food", food, setFood], ["Atmosphere", atmosphere, setAtmosphere]] as const).map(([label, value, set]) => (
                  <label key={label} className="flex items-center justify-between text-xs text-stone-600">
                    {label}
                    <select value={value} onChange={(e) => (set as (n: number) => void)(Number(e.target.value))} className="h-9 rounded-control border border-stone-200 bg-white px-2 text-sm">
                      <option value={0}>—</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </details>

            <div className="mt-4 flex gap-2">
              <button type="button" onClick={dismiss} className="h-11 flex-1 rounded-control border border-stone-200 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50">Not now</button>
              <button type="button" disabled={rating < 1 || submitting} onClick={() => void handleSubmit()} className="h-11 flex-1 rounded-control bg-stone-900 text-sm font-semibold text-white disabled:opacity-50">{submitting ? "Sending…" : "Submit"}</button>
            </div>
          </>
        ) : null}

        {showPublic ? (
          <div className="mt-4 border-t border-stone-100 pt-4">
            <p className="text-sm font-semibold text-stone-950">Would you also like to share your experience publicly?</p>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              Open {businessName ?? "the restaurant"}&apos;s review page. We don&apos;t publish for you, and we don&apos;t collect external passwords. Everyone gets the same option; honest reviews are welcome.
            </p>
            <p className="mt-3 text-xs text-stone-400">No rewards for reviews; no review gating.</p>
            <button type="button" onClick={onClose} className="mt-4 h-11 w-full rounded-control bg-stone-900 text-sm font-semibold text-white">Done</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
