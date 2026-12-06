import { Bell } from "lucide-react";

import type { GuestBusiness } from "@/lib/guest";
import { normalizeHexColor, readableTextColor } from "@/lib/color";
import { BrandLogo } from "@/components/BrandLogo";

type GuestHeaderProps = {
  business: GuestBusiness;
  title: string;
  subtitle?: string | null;
  eyebrow?: string | null;
  unreadCount?: number;
  onNotifications?: () => void;
  onProfile?: () => void;
  profileFirstName?: string | null;
  profilePhotoUrl?: string | null;
};

function darken(hex: string, factor: number): string {
  const normalized = normalizeHexColor(hex).slice(1);
  const channels = [0, 2, 4].map((offset) =>
    Math.max(0, Math.min(255, Math.round(Number.parseInt(normalized.slice(offset, offset + 2), 16) * factor))),
  );
  return `rgb(${channels.join(", ")})`;
}

export function GuestHeader({
  business,
  title,
  subtitle,
  eyebrow,
  unreadCount = 0,
  onNotifications,
  onProfile,
  profileFirstName,
  profilePhotoUrl,
}: GuestHeaderProps) {
  const color = normalizeHexColor(business.brand_color);
  const textColor = readableTextColor(color);
  const mutedColor =
    textColor === "#FFFFFF" ? "rgba(255,255,255,0.68)" : "rgba(28,25,23,0.62)";

  return (
    <header
      className="relative overflow-hidden px-5 pb-6 pt-[max(1.25rem,env(safe-area-inset-top))]"
      style={{
        backgroundImage: `linear-gradient(135deg, ${color} 0%, ${darken(color, 0.72)} 100%)`,
        color: textColor,
      }}
    >
      <div
        className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-white/10"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-20 left-6 h-32 w-32 rounded-full bg-white/5"
        aria-hidden="true"
      />

      <div className="relative flex items-center gap-2.5">
        <div className="rounded-xl bg-white/95 p-1 shadow-sm">
          <BrandLogo
            name={business.name}
            logoUrl={business.logo_url}
            brandColor={color}
            className="h-8 w-8 rounded-lg text-[11px]"
          />
        </div>
        <div className="min-w-0">
          <p
            className="truncate text-[11px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: mutedColor }}
          >
            {eyebrow ?? business.name}
          </p>
          {eyebrow ? (
            <p className="truncate text-xs font-medium" style={{ color: mutedColor }}>
              {business.name}
            </p>
          ) : null}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {onNotifications ? (
            <button
              type="button"
              onClick={onNotifications}
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
              className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              style={{ color: textColor }}
            >
              <Bell className="h-4.5 w-4.5" aria-hidden="true" />
              {unreadCount > 0 ? (
                <span
                  className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white"
                  aria-hidden="true"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </button>
          ) : null}
          {onProfile ? (
            <button
              type="button"
              onClick={onProfile}
              aria-label="Your profile"
              className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-white/20 text-xs font-bold transition-colors hover:bg-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              style={{ color: textColor }}
            >
              {profilePhotoUrl ? (
                <img src={profilePhotoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                (profileFirstName?.trim()[0] ?? "G").toUpperCase()
              )}
            </button>
          ) : null}
        </div>
      </div>

      <h1 className="relative mt-4 text-[1.55rem] font-semibold leading-tight tracking-[-0.02em]">
        {title}
      </h1>
      {subtitle ? (
        <p className="relative mt-1 text-sm leading-6" style={{ color: mutedColor }}>
          {subtitle}
        </p>
      ) : null}
    </header>
  );
}
