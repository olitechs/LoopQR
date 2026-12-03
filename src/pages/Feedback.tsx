import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  Check,
  Heart,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Star,
} from "lucide-react";

import { BrandLogo } from "@/components/BrandLogo";
import { PoweredByFooter } from "@/components/PoweredByFooter";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useSound } from "@/lib/sound";
import { normalizeHexColor } from "@/lib/color";
import type { ReviewBusinessDisplay } from "@/lib/reviews";
import {
  getReviewContext,
  recordPlatformClick,
  ReviewError,
  submitFeedback,
  type ReviewPlatformOption,
  type ValidReviewContext,
} from "@/lib/reviews";

type Step = "rating" | "high" | "low" | "thanks";

type ViewState =
  | { status: "loading" }
  | {
      status: "error";
      code: "invalid" | "expired" | "used" | "rate_limited" | "unknown";
      message: string;
      business?: ReviewBusinessDisplay;
    }
  | { status: "ready"; context: ValidReviewContext };

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function StatusCard({
  title,
  message,
  icon,
  business,
}: {
  title: string;
  message: string;
  icon: "expired" | "used" | "invalid" | "rate" | "unknown";
  business?: ReviewBusinessDisplay;
}) {
  const symbol =
    icon === "used" ? (
      <Heart className="h-6 w-6" aria-hidden="true" />
    ) : icon === "invalid" ? (
      <MessageSquare className="h-6 w-6" aria-hidden="true" />
    ) : icon === "rate" ? (
      <ShieldCheck className="h-6 w-6" aria-hidden="true" />
    ) : (
      <Star className="h-6 w-6" aria-hidden="true" />
    );

  return (
    <div className="rounded-3xl border border-stone-200 bg-white p-7 text-center shadow-sm motion-safe:animate-reward-in sm:p-8">
      {business ? (
        <div className="mb-5 flex justify-center">
          <BrandLogo
            name={business.name}
            logoUrl={business.logo_url}
            brandColor={business.brand_color}
            className="h-14 w-14 rounded-2xl text-base"
          />
        </div>
      ) : (
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          {symbol}
        </div>
      )}

      <h1 className="text-xl font-semibold tracking-tight text-stone-950">
        {title}
      </h1>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
        {message}
      </p>

      <Link
        to="/"
        className="mt-6 inline-flex h-11 items-center justify-center rounded-xl border border-stone-200 px-4 text-sm font-medium text-stone-700 hover:bg-stone-50"
      >
        Go to LoopQR
      </Link>
    </div>
  );
}

function StarRating({
  value,
  brandColor,
  onChange,
}: {
  value: number | null;
  brandColor: string;
  onChange: (rating: number) => void;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = hovered ?? value ?? 0;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    let next: number | null = null;

    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = Math.min(5, current + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = Math.max(1, current - 1);
    } else if (event.key === "Home") {
      next = 1;
    } else if (event.key === "End") {
      next = 5;
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      onChange(current);
      return;
    }

    if (next !== null) {
      event.preventDefault();
      onChange(next);
      buttonRefs.current[next - 1]?.focus();
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label="Rate your visit from 1 to 5 stars"
      className="mt-8 flex items-center justify-center gap-2 sm:gap-2.5"
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const selected = value === star;
        const filled = star <= active;
        const tabbable = value ? selected : star === 1;

        return (
          <button
            key={star}
            ref={(element) => {
              buttonRefs.current[star - 1] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${star} out of 5 stars`}
            tabIndex={tabbable ? 0 : -1}
            onClick={() => onChange(star)}
            onKeyDown={(event) => handleKeyDown(event, star)}
            onMouseEnter={() => setHovered(star)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(star)}
            onBlur={() => setHovered(null)}
            className="flex h-14 w-14 items-center justify-center rounded-2xl transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:h-16 sm:w-16"
            style={{
              color: filled ? brandColor : "#D6D3D1",
              backgroundColor: filled
                ? "rgba(255,255,255,0.7)"
                : "rgba(255,255,255,0.42)",
              boxShadow: filled
                ? "inset 0 0 0 1px rgba(28,25,23,0.06), 0 8px 18px -14px rgba(28,25,23,0.5)"
                : "inset 0 0 0 1px rgba(28,25,23,0.05)",
            }}
          >
            <Star
              className={
                selected && !prefersReducedMotion()
                  ? "h-7 w-7 motion-safe:animate-star-pop sm:h-8 sm:w-8"
                  : "h-7 w-7 sm:h-8 sm:w-8"
              }
              fill={filled ? "currentColor" : "none"}
              strokeWidth={filled ? 1.5 : 1.8}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}

function PlatformButtons({
  platforms,
  brandColor,
  primary = false,
  onSelect,
}: {
  platforms: ReviewPlatformOption[];
  brandColor: string;
  primary?: boolean;
  onSelect: (platform: ReviewPlatformOption) => void;
}) {
  return (
    <div className="space-y-2.5">
      {platforms.map((platform, index) => {
        const isPrimary = primary && index === 0;

        return (
          <a
            key={platform.id}
            href={platform.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onSelect(platform)}
            className={
              isPrimary
                ? "flex h-13 min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-semibold text-white shadow-sm transition-transform hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.99]"
                : "flex h-13 min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white px-5 text-[15px] font-semibold text-stone-800 shadow-sm transition-colors hover:border-stone-300 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
            }
            style={
              isPrimary
                ? {
                    backgroundColor: brandColor,
                    boxShadow: "0 14px 26px -20px rgba(28,25,23,0.8)",
                  }
                : undefined
            }
          >
            <span>Share on {platform.label}</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        );
      })}
    </div>
  );
}

export default function Feedback() {
  const { token: rawToken = "" } = useParams<{ token: string }>();
  const token = rawToken.trim();
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [step, setStep] = useState<Step>("rating");
  const [rating, setRating] = useState<number | null>(null);
  const [noteMode, setNoteMode] = useState(false);
  const [comment, setComment] = useState("");
  const [contactOk, setContactOk] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [platformOpened, setPlatformOpened] = useState(false);

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);

    const previousTitle = document.title;
    document.title = "How was your visit? · LoopQR";

    return () => {
      meta.remove();
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!token || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      setView({
        status: "error",
        code: "invalid",
        message: "This review link isn't valid. Check the link or ask the business for a new one.",
      });
      return;
    }

    setView({ status: "loading" });

    getReviewContext(token)
      .then((context) => {
        if (cancelled) {
          return;
        }

        if (context.valid) {
          setView({ status: "ready", context });
          document.title = `How was your visit to ${context.business.name}? · LoopQR`;
          return;
        }

        setView({
          status: "error",
          code:
            context.state === "expired"
              ? "expired"
              : context.state === "used"
                ? "used"
                : "invalid",
          message: context.message,
          business: context.business,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        if (error instanceof ReviewError) {
          if (error.code === "rate_limited") {
            setView({
              status: "error",
              code: "rate_limited",
              message: error.message,
            });
            return;
          }
          if (error.code === "invalid") {
            setView({
              status: "error",
              code: "invalid",
              message: error.message,
            });
            return;
          }
        }

        setView({
          status: "error",
          code: "unknown",
          message: "We couldn't load this review link. Check your connection and try again.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const context = view.status === "ready" ? view.context : null;
  const business = context?.business ?? (view.status === "error" ? view.business : undefined);
  const brandColor = normalizeHexColor(business?.brand_color);
  const firstName = context?.customer_first_name ?? "there";
  const platforms = context?.platforms ?? [];
  const highRating = (rating ?? 0) >= 4;
  const { play } = useSound();

  function showError(error: unknown) {
    if (error instanceof ReviewError) {
      if (error.code === "expired" || error.code === "used" || error.code === "invalid") {
        setView({
          status: "error",
          code: error.code,
          message: error.message,
          business,
        });
        return;
      }
      if (error.code === "rate_limited") {
        setSubmitError(error.message);
        return;
      }
    }

    setSubmitError("We couldn't save your feedback. Please try again.");
  }

  function handleRate(nextRating: number) {
    setRating(nextRating);
    setSubmitError(null);
    play("tap");

    const delay = prefersReducedMotion() ? 0 : 170;
    window.setTimeout(() => {
      if (nextRating >= 4) {
        if (platforms.length === 0) {
          // No public review link is configured: record the rating and finish.
          void submitFeedback({ token, rating: nextRating }).catch(() => undefined);
          setStep("thanks");
        } else {
          setStep("high");
        }
      } else {
        setStep("low");
      }
    }, delay);
  }

  async function submitPrivateFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating || busy) {
      return;
    }

    setBusy(true);
    setSubmitError(null);

    try {
      await submitFeedback({
        token,
        rating,
        comment,
        contactOk,
        honeypot,
      });
      play("send");
      setStep("thanks");
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  }

  function handlePlatformClick(platform: ReviewPlatformOption) {
    if (!rating) {
      return;
    }

    recordPlatformClick(token, rating, platform.id);
    setPlatformOpened(true);

    if (highRating) {
      setStep("thanks");
    }
  }

  function handleMaybeLater() {
    if (rating) {
      void submitFeedback({ token, rating }).catch(() => undefined);
    }
    setStep("thanks");
  }

  return (
    <div
      className="flex min-h-[100svh] flex-col"
      style={{
        
      }}
    >
      <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col justify-center px-4 py-8 sm:px-5">
        <div aria-live="polite">
          {view.status === "loading" ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div
                className="h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800"
                aria-label="Loading review form"
              />
              <p className="mt-4 text-sm text-stone-500">Loading…</p>
            </div>
          ) : null}

          {view.status === "error" ? (
            <StatusCard
              title={
                view.code === "expired"
                  ? "This link has expired"
                  : view.code === "used"
                    ? "Already submitted"
                    : view.code === "rate_limited"
                      ? "One moment"
                      : view.code === "invalid"
                        ? "Link not found"
                        : "We couldn't open this page"
              }
              message={view.message}
              icon={
                view.code === "expired"
                  ? "expired"
                  : view.code === "used"
                    ? "used"
                    : view.code === "rate_limited"
                      ? "rate"
                      : view.code === "invalid"
                        ? "invalid"
                        : "unknown"
              }
              business={view.business}
            />
          ) : null}

          {view.status === "ready" && step === "rating" ? (
            <div className="rounded-3xl border border-stone-200 bg-white/95 p-6 text-center shadow-sm motion-safe:animate-reward-in sm:p-7">
              <div className="flex justify-center">
                <BrandLogo
                  name={view.context.business.name}
                  logoUrl={view.context.business.logo_url}
                  brandColor={view.context.business.brand_color}
                  className="h-16 w-16 rounded-2xl text-lg"
                />
              </div>

              <p className="mt-4 text-[13px] font-semibold tracking-tight text-stone-500">
                {view.context.business.name}
              </p>
              <h1 className="mt-2 text-balance text-[1.6rem] font-semibold leading-[1.2] tracking-[-0.03em] text-stone-950">
                How was your visit{firstName !== "there" ? `, ${firstName}` : ""}?
              </h1>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
                Tap a star. It takes about ten seconds.
              </p>

              <StarRating
                value={rating}
                brandColor={brandColor}
                onChange={handleRate}
              />

              <p className="mt-6 inline-flex items-center gap-1.5 text-[11px] text-stone-400">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                No login. Your contact details stay private.
              </p>
            </div>
          ) : null}

          {view.status === "ready" && step === "high" ? (
            <div className="rounded-3xl border border-stone-200 bg-white/95 p-6 text-center shadow-sm motion-safe:animate-reward-in sm:p-7">
              <div
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-full"
                style={{ backgroundColor: `${brandColor}1A`, color: brandColor }}
              >
                <Heart className="h-6 w-6" aria-hidden="true" />
              </div>

              <h1 className="mt-4 text-balance text-[1.55rem] font-semibold leading-[1.2] tracking-[-0.03em] text-stone-950">
                Thank you, {firstName}!
              </h1>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
                {platforms.length
                  ? `Would you share that on ${platforms[0].label}?`
                  : "We're glad you had a good visit."}
              </p>

              {platforms.length ? (
                <div className="mt-6">
                  <PlatformButtons
                    platforms={platforms}
                    brandColor={brandColor}
                    primary
                    onSelect={handlePlatformClick}
                  />
                </div>
              ) : null}

              <div className="mt-5">
                {noteMode ? (
                  <form onSubmit={submitPrivateFeedback} className="text-left">
                    <label
                      htmlFor="private-note"
                      className="block text-xs font-semibold uppercase tracking-[0.12em] text-stone-400"
                    >
                      Private note
                    </label>
                    <textarea
                      id="private-note"
                      value={comment}
                      onChange={(event) => {
                        setComment(event.target.value);
                        setSubmitError(null);
                      }}
                      maxLength={2000}
                      rows={4}
                      placeholder="Anything you'd like the team to know?"
                      className="mt-2 w-full resize-none rounded-2xl border border-stone-200 bg-white px-3.5 py-3 text-base leading-6 text-stone-900 shadow-sm placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
                    />
                    <input
                      type="text"
                      name="website"
                      value={honeypot}
                      onChange={(event) => setHoneypot(event.target.value)}
                      tabIndex={-1}
                      autoComplete="off"
                      aria-hidden="true"
                      className="sr-only"
                    />

                    {submitError ? (
                      <p role="alert" className="mt-3 text-sm text-red-600">
                        {submitError}
                      </p>
                    ) : null}

                    <div className="mt-3 flex gap-2">
                      <Button
                        type="submit"
                        size="lg"
                        disabled={busy}
                        className="h-12 flex-1 rounded-xl text-sm font-semibold text-white hover:opacity-90"
                        style={{ backgroundColor: brandColor }}
                      >
                        {busy ? (
                          <>
                            <Loader2 className="h-4 w-4 " aria-hidden="true" />
                            Sending
                          </>
                        ) : (
                          "Send private note"
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-12 rounded-xl px-3 text-sm text-stone-500"
                        onClick={() => {
                          setNoteMode(false);
                          setSubmitError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setNoteMode(true)}
                    className="rounded-lg px-2 py-2 text-sm font-medium text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                  >
                    Leave a private note
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleMaybeLater}
                className="mt-2 rounded-lg px-3 py-2 text-xs font-medium text-stone-400 hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
              >
                Maybe later
              </button>
            </div>
          ) : null}

          {view.status === "ready" && step === "low" ? (
            <div className="rounded-3xl border border-stone-200 bg-white/95 p-6 shadow-sm motion-safe:animate-reward-in sm:p-7">
              <div className="text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                  <MessageSquare className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="mt-4 text-balance text-[1.55rem] font-semibold leading-[1.2] tracking-[-0.03em] text-stone-950">
                  We&apos;re sorry we missed the mark.
                </h1>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
                  Tell {view.context.business.name} what went wrong. This note is private.
                </p>
              </div>

              <form onSubmit={submitPrivateFeedback} className="mt-6">
                <label
                  htmlFor="private-feedback"
                  className="block text-xs font-semibold uppercase tracking-[0.12em] text-stone-400"
                >
                  What could we do better?
                </label>
                <textarea
                  id="private-feedback"
                  value={comment}
                  onChange={(event) => {
                    setComment(event.target.value);
                    setSubmitError(null);
                  }}
                  maxLength={2000}
                  rows={4}
                  placeholder="Share as much or as little as you like."
                  className="mt-2 w-full resize-none rounded-2xl border border-stone-200 bg-white px-3.5 py-3 text-base leading-6 text-stone-900 shadow-sm placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
                />
                <input
                  type="text"
                  name="website"
                  value={honeypot}
                  onChange={(event) => setHoneypot(event.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="sr-only"
                />

                <label
                  htmlFor="contact-ok"
                  className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-stone-200 bg-stone-50/60 px-3.5 py-3"
                >
                  <Checkbox
                    id="contact-ok"
                    checked={contactOk}
                    onCheckedChange={(checked) => setContactOk(checked === true)}
                    className="mt-0.5"
                  />
                  <span className="text-sm leading-5 text-stone-700">
                    Please contact me about this
                    <span className="mt-0.5 block text-xs leading-5 text-stone-400">
                      We&apos;ll use the phone number we already have.
                    </span>
                  </span>
                </label>

                {submitError ? (
                  <p role="alert" className="mt-3 text-sm text-red-600">
                    {submitError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  size="lg"
                  disabled={busy}
                  className="mt-4 h-14 w-full rounded-2xl text-base font-semibold text-white hover:opacity-90"
                  style={{ backgroundColor: brandColor }}
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 " aria-hidden="true" />
                      Sending
                    </>
                  ) : (
                    "Send private note"
                  )}
                </Button>
              </form>

              {platforms.length ? (
                <div className="mt-7 border-t border-stone-200 pt-6">
                  <h2 className="text-center text-[15px] font-semibold text-stone-900">
                    Prefer to post a public review?
                  </h2>
                  <p className="mx-auto mt-1 max-w-xs text-center text-xs leading-5 text-stone-500">
                    It only takes a minute and helps other people find {view.context.business.name}.
                  </p>
                  <div className="mt-4">
                    <PlatformButtons
                      platforms={platforms}
                      brandColor={brandColor}
                      onSelect={handlePlatformClick}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {view.status === "ready" && step === "thanks" ? (
            <div className="rounded-3xl border border-stone-200 bg-white/95 p-7 text-center shadow-sm motion-safe:animate-reward-in">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 motion-safe:animate-check-pop">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600">
                  <Check
                    className="h-6 w-6 text-white motion-safe:animate-check-draw"
                    strokeWidth={3}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <h1 className="mt-5 text-balance text-[1.55rem] font-semibold leading-[1.2] tracking-[-0.03em] text-stone-950">
                {highRating ? `Thank you, ${firstName}!` : "Thank you for telling us."}
              </h1>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
                {highRating
                  ? platformOpened
                    ? "Thanks for sharing your experience. It means a lot to the team."
                    : "Your feedback helps the team keep improving."
                  : `Your private note is with ${view.context.business.name}. They'll use it to make the next visit better.`}
              </p>

              <p className="mt-6 inline-flex items-center gap-1.5 text-[11px] text-stone-400">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                You can close this page now.
              </p>
            </div>
          ) : null}
        </div>
      </main>

      <PoweredByFooter />
    </div>
  );
}
