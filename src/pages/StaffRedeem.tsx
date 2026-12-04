import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Delete,
  KeyRound,
  Loader2,
  QrCode as QrCodeIcon,
  ScanLine,
  ShieldAlert,
  Volume2,
  VolumeX,
} from "lucide-react";

import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeHexColor } from "@/lib/color";
import { useSound } from "@/lib/sound";
import { getBusinessBySlug } from "@/lib/queries";
import {
  redeemReward,
  RedeemError,
  type StaffRedeemResult,
} from "@/lib/rewards";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Business } from "@/lib/types";
import { cn } from "@/lib/utils";

const CODE_PATTERN = /^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/;
const SESSION_MS = 8 * 60 * 60 * 1000;

type Step = "pin" | "code" | "confirm" | "done";
type LoadState =
  | { status: "loading" }
  | { status: "ready"; business: Business }
  | { status: "not-found" }
  | { status: "error" };

function sessionKey(slug: string): string {
  return `loopqr_staff_pin:${slug}`;
}

function readStaffSession(slug: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(sessionKey(slug));
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as { pin?: string; expiresAt?: number };
    if (
      typeof parsed.pin === "string" &&
      typeof parsed.expiresAt === "number" &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed.pin;
    }

    window.sessionStorage.removeItem(sessionKey(slug));
  } catch {
    // Ignore corrupt or unavailable session storage.
  }

  return null;
}

function writeStaffSession(slug: string, pin: string): void {
  try {
    window.sessionStorage.setItem(
      sessionKey(slug),
      JSON.stringify({ pin, expiresAt: Date.now() + SESSION_MS }),
    );
  } catch {
    // Private mode can block session storage; the PIN still works in memory.
  }
}

function clearStaffSession(slug: string): void {
  try {
    window.sessionStorage.removeItem(sessionKey(slug));
  } catch {
    // Ignore.
  }
}

function formatCodeInput(value: string): string {
  const cleaned = value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);

  return cleaned.length > 2
    ? `${cleaned.slice(0, 2)}-${cleaned.slice(2)}`
    : cleaned;
}

function extractCode(text: string): string | null {
  const match = text.toUpperCase().match(/[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}/);
  if (match) {
    return match[0];
  }

  const formatted = formatCodeInput(text);
  return CODE_PATTERN.test(formatted) ? formatted : null;
}

function formatDate(value: string | null): string {
  if (!value) {
    return "";
  }

  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function StaffRedeem() {
  const { slug = "" } = useParams<{ slug: string }>();
  const { play, muted, toggleMuted } = useSound();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [step, setStep] = useState<Step>("pin");
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [lookup, setLookup] = useState<StaffRedeemResult | null>(null);
  const [done, setDone] = useState<StaffRedeemResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [posActive, setPosActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    document.title = "Staff redeem · LoopQR";

    if (!isSupabaseConfigured) {
      setLoadState({ status: "error" });
      return;
    }

    setLoadState({ status: "loading" });

    getBusinessBySlug(slug)
      .then((business) => {
        if (cancelled) {
          return;
        }
        setLoadState(
          business ? { status: "ready", business } : { status: "not-found" },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState({ status: "error" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug, reloadKey]);

  useEffect(() => {
    if (loadState.status !== "ready") {
      return;
    }

    const savedPin = readStaffSession(slug);
    if (savedPin) {
      setPin(savedPin);
      setStep("code");
    }
  }, [loadState.status, slug]);

  useEffect(() => {
    if (loadState.status !== "ready" || !supabase) {
      return;
    }
    let cancelled = false;
    void Promise.resolve(supabase.rpc("business_has_active_pos", { p_slug: slug }))
      .then(({ data }) => {
        if (!cancelled) setPosActive(Boolean(data));
      })
      .catch(() => {
        if (!cancelled) setPosActive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadState, slug]);

  function appendDigit(digit: string) {
    setPin((current) => (current.length >= 8 ? current : current + digit));
    setError(null);
  }

  function removeDigit() {
    setPin((current) => current.slice(0, -1));
    setError(null);
  }

  function handlePinContinue() {
    if (pin.length < 4) {
      setError("Enter at least 4 digits.");
      return;
    }

    writeStaffSession(slug, pin);
    setError(null);
    setStep("code");
  }

  function handleForgetPin() {
    clearStaffSession(slug);
    setPin("");
    setCode("");
    setLookup(null);
    setError(null);
    setStep("pin");
  }

  function resetToCode() {
    setCode("");
    setLookup(null);
    setError(null);
    setStep("code");
  }

  async function runLookup(codeToUse: string) {
    if (busy) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const result = await redeemReward({
        businessSlug: slug,
        pin,
        code: codeToUse,
        action: "lookup",
      });
      setLookup(result);
      setStep("confirm");
      play("tap");
    } catch (lookupError) {
      if (lookupError instanceof RedeemError) {
        if (lookupError.code === "incorrect_pin") {
          clearStaffSession(slug);
          setPin("");
          setStep("pin");
          setError("Incorrect PIN. Try again.");
          play("error");
        } else if (lookupError.code === "unknown") {
          setError("We couldn't check this reward. Check your connection.");
          play("error");
        } else {
          setError(lookupError.message);
          play("error");
        }
      } else {
        setError("We couldn't check this reward. Try again.");
        play("error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRedeem() {
    if (!lookup || busy) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const result = await redeemReward({
        businessSlug: slug,
        pin,
        code: lookup.reward.code,
        action: "redeem",
      });
      setDone(result);
      setStep("done");
      play("redeemed");
    } catch (redeemError) {
      if (redeemError instanceof RedeemError) {
        if (redeemError.code === "incorrect_pin") {
          clearStaffSession(slug);
          setPin("");
          setStep("pin");
          setError("Incorrect PIN. Try again.");
          play("error");
        } else if (redeemError.code === "already_redeemed") {
          setLookup((current) =>
            current
              ? {
                  ...current,
                  reward: {
                    ...current.reward,
                    status: "redeemed",
                    redeemed_at: redeemError.redeemedAt ?? null,
                  },
                }
              : current,
          );
          setError("This reward was already redeemed.");
          play("error");
        } else if (redeemError.code === "expired") {
          setLookup((current) =>
            current
              ? {
                  ...current,
                  reward: { ...current.reward, status: "expired" },
                }
              : current,
          );
          setError("This reward has expired.");
          play("error");
        } else {
          setError(redeemError.message);
          play("error");
        }
      } else {
        setError("We couldn't redeem this reward. Try again.");
        play("error");
      }
    } finally {
      setBusy(false);
    }
  }

  function handleScanResult(text: string) {
    setScanning(false);
    const scannedCode = extractCode(text);

    if (!scannedCode) {
      setError("That QR code isn't a LoopQR reward.");
      return;
    }

    setCode(scannedCode);
    void runLookup(scannedCode);
  }

  const business = loadState.status === "ready" ? loadState.business : null;
  const brandColor = business ? normalizeHexColor(business.brand_color) : "#1C1917";
  const codeReady = CODE_PATTERN.test(code);

  return (
    <div className="min-h-[100svh] bg-stone-100">
      <header className="border-b border-stone-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[480px] items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMuted}
              aria-pressed={muted}
              aria-label={muted ? "Turn sounds on" : "Turn sounds off"}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              {muted ? (
                <VolumeX className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <Link
              to="/dashboard/qr-codes"
              className="flex h-10 items-center gap-1.5 text-sm font-medium text-stone-500 hover:text-stone-900"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Dashboard
            </Link>
          </div>

          {business ? (
            <div className="flex min-w-0 items-center gap-2">
              <BrandLogo
                name={business.name}
                logoUrl={business.logo_url}
                brandColor={business.brand_color}
                className="h-7 w-7 rounded-lg text-[10px]"
              />
              <span className="truncate text-xs font-semibold text-stone-700">
                {business.name}
              </span>
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[480px] px-4 pb-12 pt-6">
        {loadState.status === "loading" ? (
          <div className="flex flex-col items-center py-24">
            <Loader2 className="h-6 w-6 text-stone-400" aria-hidden="true" />
            <p className="mt-3 text-sm text-stone-500">Loading…</p>
          </div>
        ) : null}

        {loadState.status === "not-found" ? (
          <StatusCard
            title="Business not found"
            description="Check the staff link from the admin QR page."
          />
        ) : null}

        {loadState.status === "error" ? (
          <StatusCard
            title="Couldn't load this page"
            description="Check your connection and try again."
            action={
              <Button
                type="button"
                variant="outline"
                className="mt-4 bg-white"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Try again
              </Button>
            }
          />
        ) : null}

        {business && step === "pin" ? (
          <div>
            <div className="flex flex-col items-center text-center">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-sm"
                style={{ backgroundColor: brandColor }}
              >
                <KeyRound className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-stone-950">
                Staff PIN
              </h1>
              <p className="mt-1.5 max-w-xs text-sm leading-6 text-stone-500">
                Enter the PIN for {business.name}. It stays on this device for 8
                hours.
              </p>
            </div>

            <div
              className="mt-7 flex h-16 items-center justify-center rounded-2xl border border-stone-200 bg-white shadow-sm"
              aria-label={`${pin.length} digits entered`}
            >
              {pin.length === 0 ? (
                <span className="text-2xl tracking-[0.5em] text-stone-300">
                  ••••
                </span>
              ) : (
                <span className="text-3xl tracking-[0.45em] text-stone-900">
                  {"•".repeat(pin.length)}
                </span>
              )}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                <KeypadButton
                  key={digit}
                  label={digit}
                  onClick={() => appendDigit(digit)}
                />
              ))}
              <div aria-hidden="true" />
              <KeypadButton label="0" onClick={() => appendDigit("0")} />
              <KeypadButton
                label="Delete"
                ariaLabel="Delete last digit"
                onClick={removeDigit}
              >
                <Delete className="h-5 w-5" aria-hidden="true" />
              </KeypadButton>
            </div>

            {error ? (
              <p role="alert" className="mt-4 text-center text-sm text-red-600">
                {error}
              </p>
            ) : null}

            <Button
              type="button"
              size="lg"
              disabled={pin.length < 4}
              onClick={handlePinContinue}
              className="mt-5 h-14 w-full rounded-2xl text-base font-semibold text-white hover:opacity-90 disabled:hover:opacity-100"
              style={{ backgroundColor: brandColor }}
            >
              Continue
            </Button>
          </div>
        ) : null}

        {business && step === "code" ? (
          <div>
            <div className="text-center">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
                Scan or enter a code
              </h1>
              <p className="mt-1.5 text-sm leading-6 text-stone-500">
                Reads the customer&apos;s reward QR, or type the 6-character
                code.
              </p>
            </div>

            <div className="mt-6 rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
              <label
                htmlFor="reward-code"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-stone-400"
              >
                Reward code
              </label>
              <Input
                id="reward-code"
                value={code}
                onChange={(event) => {
                  setCode(formatCodeInput(event.target.value));
                  setError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && codeReady && !busy) {
                    void runLookup(code);
                  }
                }}
                placeholder="MJ-7K2Q"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="h-16 text-center font-mono text-3xl tracking-[0.16em] uppercase focus-visible:ring-[color:var(--staff-brand)]"
                style={
                  {
                    "--staff-brand": brandColor,
                  } as CSSProperties
                }
                aria-invalid={Boolean(error)}
              />

              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setError(null);
                  setScanning(true);
                }}
                className="mt-3 h-12 w-full rounded-xl"
              >
                <ScanLine className="h-4 w-4" aria-hidden="true" />
                Scan QR
              </Button>

              {error ? (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700"
                >
                  {error}
                </p>
              ) : null}

              <Button
                type="button"
                size="lg"
                disabled={!codeReady || busy}
                onClick={() => void runLookup(code)}
                className="mt-3 h-14 w-full rounded-2xl text-base font-semibold text-white hover:opacity-90 disabled:hover:opacity-100"
                style={{ backgroundColor: brandColor }}
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 " aria-hidden="true" />
                    Looking up
                  </>
                ) : (
                  "Look up reward"
                )}
              </Button>
            </div>

            {posActive ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-5 text-emerald-800">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" aria-hidden="true" />
                <span>Connected POS can redeem rewards automatically at checkout.</span>
              </div>
            ) : null}

            <div className="mt-4 flex items-center justify-between px-1 text-xs text-stone-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                PIN saved for 8 hours
              </span>
              <button
                type="button"
                onClick={handleForgetPin}
                className="rounded-md px-1 py-2 font-medium text-stone-500 underline-offset-4 hover:text-stone-800 hover:underline"
              >
                Forget PIN
              </button>
            </div>
          </div>
        ) : null}

        {business && step === "confirm" && lookup ? (
          <div>
            <div className="text-center">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-950">
                Confirm reward
              </h1>
              <p className="mt-1.5 text-sm text-stone-500">
                Check the customer and reward before redeeming.
              </p>
            </div>

            <div className="mt-6 overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-sm">
              <div
                className="px-5 py-4 text-white"
                style={{ backgroundColor: brandColor }}
              >
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70">
                  {business.name}
                </p>
                <p className="mt-0.5 font-mono text-xl font-semibold tracking-[0.14em]">
                  {lookup.reward.code}
                </p>
              </div>

              <div className="p-5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                  Customer
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-stone-950">
                  {lookup.reward.customer_first_name}
                </p>

                <div className="mt-4 rounded-2xl bg-stone-50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                        Reward
                      </p>
                      <p className="mt-1 text-base font-semibold leading-snug text-stone-900">
                        {lookup.reward.title}
                      </p>
                    </div>
                    <StatusBadge status={lookup.reward.status} />
                  </div>
                  <p className="mt-3 text-xs text-stone-500">
                    {lookup.reward.status === "active" ? "Expires " : "Expired "}
                    {formatDate(lookup.reward.expires_at)}
                  </p>
                  {lookup.reward.redeemed_at ? (
                    <p className="mt-1 text-xs text-stone-500">
                      Redeemed {formatDate(lookup.reward.redeemed_at)}
                    </p>
                  ) : null}
                </div>

                {error ? (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700"
                  >
                    {error}
                  </p>
                ) : null}

                {lookup.reward.status === "active" ? (
                  <Button
                    type="button"
                    size="lg"
                    disabled={busy}
                    onClick={() => void handleRedeem()}
                    className="mt-5 h-14 w-full rounded-2xl bg-emerald-600 text-base font-semibold text-white hover:bg-emerald-700"
                  >
                    {busy ? (
                      <>
                        <Loader2
                          className="h-4 w-4 "
                          aria-hidden="true"
                        />
                        Redeeming
                      </>
                    ) : (
                      "Mark as redeemed"
                    )}
                  </Button>
                ) : (
                  <div className="mt-5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-3 text-center text-sm text-stone-500">
                    {lookup.reward.status === "redeemed"
                      ? "This reward was already redeemed."
                      : "This reward has expired and can't be redeemed."}
                  </div>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  onClick={resetToCode}
                  className="mt-2 h-11 w-full text-sm text-stone-500"
                >
                  Scan another code
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {business && step === "done" && done ? (
          <div className="mt-10 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 motion-safe:animate-check-pop">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600">
                <Check
                  className="h-8 w-8 text-white motion-safe:animate-check-draw"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              </div>
            </div>

            <h1 className="mt-6 text-2xl font-semibold tracking-tight text-stone-950">
              Redeemed
            </h1>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              {done.reward.title} for {done.reward.customer_first_name}.
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-stone-400">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {done.reward.code} · {formatDate(done.reward.redeemed_at)}
            </p>

            <Button
              type="button"
              size="lg"
              onClick={resetToCode}
              className="mt-8 h-14 w-full rounded-2xl text-base font-semibold text-white hover:opacity-90"
              style={{ backgroundColor: brandColor }}
            >
              Next customer
            </Button>
          </div>
        ) : null}
      </main>

      {scanning ? (
        <QrScanner
          onResult={handleScanResult}
          onClose={() => setScanning(false)}
        />
      ) : null}
    </div>
  );
}

function KeypadButton({
  label,
  ariaLabel,
  onClick,
  children,
}: {
  label: string;
  ariaLabel?: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel ?? label}
      onClick={onClick}
      className="flex h-16 items-center justify-center rounded-2xl border border-stone-200 bg-white text-2xl font-medium text-stone-900 shadow-sm transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2 active:bg-stone-100"
    >
      {children ?? label}
    </button>
  );
}

function StatusCard({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mt-10 rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
        <QrCodeIcon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-lg font-semibold tracking-tight text-stone-950">
        {title}
      </h1>
      <p className="mt-2 text-sm leading-6 text-stone-500">{description}</p>
      {action}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em]",
        status === "active" && "bg-emerald-100 text-emerald-800",
        status === "redeemed" && "bg-stone-200 text-stone-600",
        status === "expired" && "bg-rose-100 text-rose-700",
      )}
    >
      {status}
    </span>
  );
}

function QrScanner({
  onResult,
  onClose,
}: {
  onResult: (text: string) => void;
  onClose: () => void;
}) {
  const elementId = useRef(
    `loopqr-scanner-${Math.random().toString(36).slice(2)}`,
  ).current;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let scanner: import("html5-qrcode").Html5Qrcode | null = null;
    let handled = false;

    async function start() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) {
          return;
        }

        scanner = new Html5Qrcode(elementId);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 232, height: 232 } },
          (decoded) => {
            if (handled) {
              return;
            }
            handled = true;
            onResultRef.current(decoded);
          },
          () => {
            // Per-frame decode misses are expected; ignore them.
          },
        );
      } catch {
        if (!cancelled) {
          setError(
            "Camera unavailable. Allow camera access or enter the code manually.",
          );
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (scanner) {
        const current = scanner;
        current
          .stop()
          .catch(() => undefined)
          .finally(() => {
            try {
              current.clear();
            } catch {
              // Scanner may already be cleared.
            }
          });
      }
    };
  }, [elementId]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-stone-950">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="text-sm font-semibold">Scan reward QR</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white"
        >
          Close
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center px-4">
        <div
          id={elementId}
          className="min-h-[260px] w-full max-w-sm overflow-hidden rounded-3xl bg-black"
        />
        <p className="mt-4 max-w-xs text-center text-xs leading-5 text-stone-400">
          Point the camera at the customer&apos;s reward QR code.
        </p>
        {error ? (
          <p className="mt-3 max-w-xs text-center text-xs leading-5 text-rose-300">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
