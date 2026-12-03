import { useState } from "react";
import { Check, Copy, Wallet } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { BrandLogo } from "@/components/BrandLogo";
import { useSound } from "@/lib/sound";
import {
  hexToRgb,
  normalizeHexColor,
} from "@/lib/color";
import type { RewardStatus } from "@/lib/rewards";
import { cn } from "@/lib/utils";

export interface RewardCardReward {
  code: string;
  title: string;
  description: string | null;
  terms: string | null;
  status: RewardStatus;
  expires_at: string;
  redeemed_at?: string | null;
}

interface RewardCardProps {
  business: {
    name: string;
    logo_url: string | null;
    brand_color: string;
  };
  reward: RewardCardReward;
  customerFirstName?: string;
  compact?: boolean;
  notchColor?: string;
  className?: string;
}

const STATUS_STYLES: Record<RewardStatus, string> = {
  active: "bg-emerald-300/95 text-emerald-950 ring-emerald-100/40",
  redeemed: "bg-white/90 text-stone-600 ring-white/40",
  expired: "bg-rose-200/95 text-rose-950 ring-rose-100/40",
};

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function darken(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

export function RewardCard({
  business,
  reward,
  customerFirstName,
  compact = false,
  notchColor = "#F8F7F5",
  className,
}: RewardCardProps) {
  const { play } = useSound();
  const [copied, setCopied] = useState(false);
  const color = normalizeHexColor(business.brand_color);
  const isActive = reward.status === "active";
  const qrSize = compact ? 136 : 160;

  async function handleCopy() {
    try {
      await copyText(reward.code);
      play("copy");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className={cn(
        "relative rounded-3xl bg-white shadow-[0_28px_60px_-30px_rgba(28,25,23,0.35),0_8px_20px_-12px_rgba(28,25,23,0.12)] ring-1 ring-black/5 motion-safe:animate-reward-in",
        !isActive && "opacity-80",
        className,
      )}
    >
      {/* Header */}
      <div
        className={cn(
          "relative rounded-t-3xl px-6 pb-6 pt-5 text-white",
          compact && "px-5 pb-5",
        )}
        style={{
          backgroundImage: `linear-gradient(135deg, ${color} 0%, ${darken(color, 0.7)} 100%)`,
        }}
      >
        <div
          className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-white/10"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-16 left-8 h-24 w-24 rounded-full bg-white/5"
          aria-hidden="true"
        />

        <div className="relative flex items-center gap-3">
          <div className="rounded-2xl bg-white p-1 shadow-sm">
            <BrandLogo
              name={business.name}
              logoUrl={business.logo_url}
              brandColor={color}
              className="h-10 w-10 rounded-xl text-sm"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/70">
              Digital gift card
            </p>
            <p className="mt-0.5 truncate text-[15px] font-semibold tracking-tight">
              {business.name}
            </p>
          </div>
          <span
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ring-1",
              STATUS_STYLES[reward.status],
            )}
          >
            {reward.status}
          </span>
        </div>
      </div>

      {/* Body */}
      <div className={cn("px-6 pb-6 pt-5", compact && "px-5 pb-5 pt-4")}>
        {customerFirstName ? (
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-400">
            For {customerFirstName}
          </p>
        ) : null}

        <h2
          className={cn(
            "mt-1 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-stone-950",
            compact && "text-xl",
          )}
        >
          {reward.title}
        </h2>

        {reward.description ? (
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            {reward.description}
          </p>
        ) : null}

        {/* Ticket divider */}
        <div className="relative my-5">
          <div className="border-t border-dashed border-stone-200" />
          <span
            className="absolute -left-9 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full"
            style={{ backgroundColor: notchColor }}
            aria-hidden="true"
          />
          <span
            className="absolute -right-9 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full"
            style={{ backgroundColor: notchColor }}
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
              Reward code
            </p>
            <p className="mt-1 font-mono text-[26px] font-semibold tracking-[0.16em] text-stone-950">
              {reward.code}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
            aria-label={`Copy reward code ${reward.code}`}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>

        <div className="mt-4 flex justify-center">
          <div className="rounded-2xl border border-stone-100 bg-white p-3 shadow-sm">
            <QRCodeSVG
              value={reward.code}
              size={qrSize}
              level="M"
              marginSize={2}
              bgColor="#FFFFFF"
              fgColor="#1C1917"
              title={`Reward code ${reward.code}`}
            />
          </div>
        </div>

        <p className="mt-3 text-center text-xs text-stone-400">
          {isActive
            ? "Show this to our team to redeem."
            : reward.status === "redeemed"
              ? "This reward has already been redeemed."
              : "This reward is no longer valid."}
        </p>

        <div className="mt-4 flex items-center justify-between gap-3 text-xs">
          <span className="text-stone-500">
            {reward.status === "expired" ? "Expired " : "Valid until "}
            <time dateTime={reward.expires_at}>
              {formatDate(reward.expires_at)}
            </time>
          </span>
          {reward.status === "redeemed" && reward.redeemed_at ? (
            <span className="text-stone-400">
              Redeemed {formatDate(reward.redeemed_at)}
            </span>
          ) : null}
        </div>

        {reward.terms ? (
          <p className="mt-2 text-[11px] leading-4 text-stone-400">
            {reward.terms}
          </p>
        ) : null}

        <button
          type="button"
          disabled
          className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-stone-200 bg-stone-50 px-3 text-[11px] font-semibold text-stone-400"
          aria-disabled="true"
        >
          <Wallet className="h-4 w-4" aria-hidden="true" />
          Add to Apple/Google Wallet
          <span className="rounded-full bg-stone-200/80 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-stone-500">
            Coming soon
          </span>
        </button>
      </div>

      {reward.status === "redeemed" ? (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="-rotate-[10deg] rounded-lg border-[3px] border-stone-400/50 bg-white/10 px-4 py-1.5 text-center">
            <p className="text-lg font-black uppercase tracking-[0.22em] text-stone-500/70">
              Redeemed
            </p>
            {reward.redeemed_at ? (
              <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-stone-500/60">
                {formatDate(reward.redeemed_at)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {reward.status === "expired" ? (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="-rotate-[10deg] rounded-lg border-[3px] border-rose-300/60 bg-white/10 px-4 py-1.5">
            <p className="text-lg font-black uppercase tracking-[0.22em] text-rose-500/70">
              Expired
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export { copyText as copyRewardLink };
