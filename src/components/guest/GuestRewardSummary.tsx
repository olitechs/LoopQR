import { useEffect, useState } from "react";
import { Copy, Check, QrCode, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";

import { copyRewardLink } from "@/components/rewards/RewardCard";
import { normalizeHexColor, readableTextColor } from "@/lib/color";
import { formatGuestDate } from "@/lib/guest";
import { useSound } from "@/lib/sound";

type GuestRewardSummaryProps = {
  brandColor: string;
  reward: {
    code: string;
    title: string;
    description: string | null;
    expiresAt: string;
    status: "active" | "redeemed" | "expired";
  };
};

export function GuestRewardSummary({
  brandColor,
  reward,
}: GuestRewardSummaryProps) {
  const color = normalizeHexColor(brandColor);
  const buttonText = readableTextColor(color);
  const { play } = useSound();
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    if (!qrOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQrOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [qrOpen]);

  async function copyCode() {
    try {
      await copyRewardLink(reward.code);
      play("copy");
      setCopied(true);
      toast.success("Reward code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy the code");
    }
  }

  return (
    <>
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-stone-950">Your reward</p>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700 ring-1 ring-emerald-100">
            {reward.status}
          </span>
        </div>

        <p className="mt-3 font-mono text-[26px] font-semibold leading-none tracking-[0.14em] text-stone-950">
          {reward.code}
        </p>
        <p className="mt-2 text-sm font-medium text-stone-700">{reward.title}</p>
        {reward.description ? (
          <p className="mt-0.5 text-xs leading-5 text-stone-500">
            {reward.description}
          </p>
        ) : null}
        <p className="mt-2 text-xs text-stone-500">
          Valid until{" "}
          <time dateTime={reward.expiresAt}>
            {formatGuestDate(reward.expiresAt, {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </time>
        </p>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              play("tap");
              setQrOpen(true);
            }}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
            style={{ backgroundColor: color, color: buttonText }}
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            Show QR
          </button>
          <button
            type="button"
            onClick={() => void copyCode()}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
          >
            {copied ? (
              <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
      </section>

      {qrOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-5 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Reward code ${reward.code}`}
        >
          <button
            type="button"
            aria-label="Close QR code"
            onClick={() => setQrOpen(false)}
            className="absolute inset-0 cursor-default"
          />
          <div className="relative z-10 w-full max-w-xs rounded-3xl bg-white p-5 text-center shadow-overlay">
            <button
              type="button"
              onClick={() => setQrOpen(false)}
              aria-label="Close"
              className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">
              Show this to our team
            </p>
            <p className="mt-1 text-base font-semibold text-stone-950">
              {reward.title}
            </p>
            <div className="mt-4 flex justify-center rounded-2xl border border-stone-100 bg-white p-3 shadow-sm">
              <QRCodeSVG
                value={reward.code}
                size={208}
                level="M"
                marginSize={2}
                bgColor="#FFFFFF"
                fgColor="#1C1917"
                title={`Reward code ${reward.code}`}
              />
            </div>
            <p className="mt-3 font-mono text-xl font-semibold tracking-[0.16em] text-stone-950">
              {reward.code}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Valid until{" "}
              {formatGuestDate(reward.expiresAt, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
