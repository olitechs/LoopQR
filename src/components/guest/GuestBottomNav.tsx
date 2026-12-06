import {
  Bot,
  CreditCard,
  Home,
  ShoppingBag,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { NavLink } from "react-router-dom";

import { contrastRatio, normalizeHexColor, readableTextColor } from "@/lib/color";
import { guestTabPath as guestTabHref, type GuestTab } from "@/lib/guest";

export type { GuestTab };

const TABS: Array<{ id: GuestTab; label: string; icon: LucideIcon }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "menu", label: "Menu", icon: UtensilsCrossed },
  { id: "order", label: "Order", icon: ShoppingBag },
  { id: "ai", label: "Concierge", icon: Bot },
  { id: "card", label: "My card", icon: CreditCard },
];

export function GuestBottomNav({
  token,
  active,
  brandColor,
  cartCount,
  onNavigate,
}: {
  token: string;
  active: GuestTab;
  brandColor: string;
  cartCount: number;
  onNavigate?: (tab: GuestTab) => void;
}) {
  const color = normalizeHexColor(brandColor);
  const badgeText = readableTextColor(color);
  const activeColor = contrastRatio(color, "#FFFFFF") >= 3 ? color : "#1C1917";

  return (
    <nav
      aria-label="Guest navigation"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-md border-t border-stone-200 bg-white/95 backdrop-blur safe-bottom"
    >
      <div className="flex items-stretch px-1.5 pt-1.5">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = active === tab.id;
          return (
            <NavLink
              key={tab.id}
              to={guestTabHref(token, tab.id)}
              end={tab.id === "home"}
              onClick={() => onNavigate?.(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={
                "relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 " +
                (isActive
                  ? "text-stone-950"
                  : "text-stone-400 hover:text-stone-600")
              }
            >
              <span className="relative">
                <Icon
                  className="h-5 w-5"
                  style={{ color: isActive ? activeColor : undefined }}
                  aria-hidden="true"
                />
                {tab.id === "order" && cartCount > 0 ? (
                  <span
                    className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none"
                    style={{ backgroundColor: color, color: badgeText }}
                    aria-label={`${cartCount} item${cartCount === 1 ? "" : "s"} in order`}
                  >
                    {cartCount > 9 ? "9+" : cartCount}
                  </span>
                ) : null}
              </span>
              <span className="truncate">{tab.label}</span>
              {isActive ? (
                <span
                  className="absolute -top-1.5 h-0.5 w-7 rounded-full"
                  style={{ backgroundColor: activeColor }}
                  aria-hidden="true"
                />
              ) : null}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
