import {
  CreditCard,
  Gift,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  QrCode,
  Settings,
  ShoppingBag,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { TrialBanner } from "@/components/dashboard/TrialBanner";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/AuthProvider";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/dashboard/orders", label: "Orders", icon: ShoppingBag },
  { to: "/dashboard/menu", label: "Menu", icon: UtensilsCrossed },
  { to: "/dashboard/customers", label: "Customers", icon: Users },
  { to: "/dashboard/rewards", label: "Rewards", icon: Gift },
  { to: "/dashboard/messages", label: "Messages", icon: MessageSquareText },
  { to: "/dashboard/reviews", label: "Feedback & Reviews", icon: Star },
  { to: "/dashboard/qr-codes", label: "QR codes", icon: QrCode },
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
  { to: "/dashboard/assistant", label: "Assistant", icon: Sparkles },
  { to: "/dashboard/referrals", label: "Referrals", icon: Gift },
  { to: "/dashboard/engagement", label: "Engagement", icon: TrendingUp },
  { to: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

function LoadingScreen() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-50">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800" role="status" aria-label="Loading your dashboard" />
    </div>
  );
}

export function DashboardLayout() {
  const { loading, session, profile, memberships, activeMembership, setActiveBusiness, isPlatformAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  if (loading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  if (!activeMembership) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-7 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-stone-950">No business access yet</h1>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            Your account is signed in, but it is not linked to a business. Ask the owner to invite {profile?.display_name ?? "this account"}, or complete the first-owner setup.
          </p>
          <Button type="button" className="mt-5 h-10" onClick={() => { void signOut().then(() => navigate("/login", { replace: true })); }}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  const membership = activeMembership;
  const business = membership.business;
  const roleLabel = isPlatformAdmin ? "Platform admin" : membership.role === "owner" ? "Owner" : "Manager";

  async function handleSignOut() {
    await signOut();
    toast.success("Signed out");
    navigate("/login", { replace: true });
  }

  function BusinessControl({ compact = false }: { compact?: boolean }) {
    return (
      <div className={cn("flex min-w-0 items-center gap-2.5", compact ? "" : "rounded-lg bg-stone-50 p-2.5")}>
        <BrandLogo name={business.name} logoUrl={business.logo_url} brandColor={business.brand_color} className="h-9 w-9 shrink-0 rounded-lg text-xs" />
        <div className="min-w-0 flex-1">
          {memberships.length > 1 ? (
            <>
              <label htmlFor={compact ? "mobile-business-switcher" : "sidebar-business-switcher"} className="sr-only">Choose business</label>
              <select
                id={compact ? "mobile-business-switcher" : "sidebar-business-switcher"}
                value={membership.business_id}
                onChange={(event) => setActiveBusiness(event.target.value)}
                className="h-8 w-full min-w-0 truncate border-0 bg-transparent p-0 text-sm font-semibold text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
              >
                {memberships.map((item) => <option key={item.id} value={item.business_id}>{item.business.name}{item.viaPlatformAdmin ? " (platform)" : ""}</option>)}
              </select>
            </>
          ) : <p className="truncate text-sm font-semibold text-stone-900">{business.name}</p>}
          <p className="truncate text-[11px] text-stone-500">{roleLabel}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100svh] bg-stone-50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-stone-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-stone-100 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-950 text-[11px] font-bold tracking-wide text-white">LQ</span>
          <span className="text-sm font-semibold tracking-tight text-stone-950">LoopQR</span>
        </div>

        <nav aria-label="Dashboard" className="flex-1 overflow-y-auto px-3 py-5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">Workspace</p>
          <ul className="space-y-1">
            {TABS.map((tab) => <li key={tab.to}>
              <NavLink to={tab.to} end={tab.end} className={({ isActive }) => cn(
                "flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors",
                isActive ? "bg-stone-950 text-white" : "text-stone-600 hover:bg-stone-100 hover:text-stone-950",
              )}>
                <tab.icon className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden="true" />
                {tab.label}
              </NavLink>
            </li>)}
          </ul>
        </nav>

        <div className="space-y-3 border-t border-stone-100 p-3">
          <BusinessControl />
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="min-w-0 truncate text-[11px] text-stone-400">{profile?.display_name || session.user.email || "Signed in"}</p>
            <button type="button" onClick={() => void handleSignOut()} aria-label="Sign out" title="Sign out" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-900">
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-56">
        <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 px-4 py-2.5 backdrop-blur sm:px-6 lg:hidden">
          <BusinessControl compact />
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 pb-40 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-10">
          <TrialBanner />
          <Outlet />
        </main>
      </div>

      <nav aria-label="Dashboard" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white lg:hidden">
        <ul className="grid grid-cols-6">
          {TABS.map((tab) => <li key={tab.to}>
            <NavLink to={tab.to} end={tab.end} className={({ isActive }) => cn(
              "flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors",
              isActive ? "text-stone-950" : "text-stone-400",
            )}>
              {({ isActive }) => <>
                <tab.icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2 : 1.7} aria-hidden="true" />
                <span className="hidden min-[360px]:block">{tab.label}</span>
              </>}
            </NavLink>
          </li>)}
        </ul>
      </nav>
    </div>
  );
}
