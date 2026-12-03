import {
  BarChart3,
  Gift,
  LogOut,
  MessageSquareText,
  QrCode,
  Settings,
  Sparkles,
  Star,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useSound } from "@/lib/sound";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/dashboard", label: "Overview", icon: BarChart3, end: true },
  { to: "/dashboard/customers", label: "Customers", icon: Users },
  { to: "/dashboard/rewards", label: "Rewards", icon: Gift },
  { to: "/dashboard/messages", label: "Messages", icon: MessageSquareText },
  { to: "/dashboard/reviews", label: "Feedback & Reviews", icon: Star },
  { to: "/dashboard/qr-codes", label: "QR codes", icon: QrCode },
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
  { to: "/dashboard/assistant", label: "Assistant", icon: Sparkles },
];

function LoadingScreen() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-50">
      <div
        className="h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800"
        role="status"
        aria-label="Loading your dashboard"
      />
    </div>
  );
}

export function DashboardLayout() {
  const {
    loading,
    session,
    profile,
    memberships,
    activeMembership,
    setActiveBusiness,
    isPlatformAdmin,
    signOut,
  } = useAuth();
  const { muted, toggleMuted } = useSound();
  const navigate = useNavigate();
  const location = useLocation();

  if (loading) {
    return <LoadingScreen />;
  }

  if (!session) { return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />; }

  if (!activeMembership) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50 px-4">
        <div className="w-full max-w-md rounded-card border border-stone-200 bg-white p-6 text-center shadow-card">
          <h1 className="text-xl font-semibold tracking-tight text-stone-950">
            No business access yet
          </h1>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            Your account is signed in, but it is not linked to a business. Ask
            the owner to invite {profile?.display_name ?? "this account"}, or
            run the first-owner setup in the README.
          </p>
          <Button
            type="button"
            className="mt-5 h-11"
            onClick={() => {
              void signOut().then(() => navigate("/login", { replace: true }));
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  const business = activeMembership.business;

  async function handleSignOut() {
    await signOut();
    toast.success("Signed out");
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-[100svh] bg-stone-50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-stone-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2 border-b border-stone-100 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-xs font-bold text-white">
            LQ
          </span>
          <span className="text-sm font-semibold tracking-tight text-stone-950">
            LoopQR
          </span>
        </div>

        <nav aria-label="Dashboard" className="flex-1 overflow-y-auto p-3">
          <ul className="space-y-1">
            {TABS.map((tab) => (
              <li key={tab.to}>
                <NavLink
                  to={tab.to}
                  end={tab.end}
                  className={({ isActive }) =>
                    cn(
                      "flex h-11 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-stone-900 text-white"
                        : "text-stone-600 hover:bg-stone-100 hover:text-stone-950",
                    )
                  }
                >
                  <tab.icon
                    className="h-[18px] w-[18px]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {tab.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="border-t border-stone-100 p-3">
          <p className="truncate px-3 pb-2 text-[11px] text-stone-400">
            {profile?.display_name || "Signed in"}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex h-11 w-full items-center gap-3 rounded-control px-3 text-sm font-medium text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-950"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-stone-200 bg-white">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <BrandLogo
                name={business.name}
                logoUrl={business.logo_url}
                brandColor={business.brand_color}
                className="h-9 w-9 rounded-lg text-xs"
              />
              <div className="min-w-0">
                {memberships.length > 1 ? (
                  <>
                    <label htmlFor="business-switcher" className="sr-only">
                      Business
                    </label>
                    <select
                      id="business-switcher"
                      value={activeMembership.business_id}
                      onChange={(event) => setActiveBusiness(event.target.value)}
                      className="h-9 max-w-[190px] truncate rounded-control border border-stone-200 bg-white px-2 text-sm font-semibold text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 sm:max-w-[260px]"
                    >
                      {memberships.map((item) => (
                        <option key={item.id} value={item.business_id}>
                          {item.business.name}
                          {item.viaPlatformAdmin ? " (platform)" : ""}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <p className="truncate text-sm font-semibold text-stone-900">
                    {business.name}
                  </p>
                )}
                <p className="truncate text-[11px] text-stone-400">
                  {isPlatformAdmin
                    ? "Platform admin"
                    : activeMembership.role === "owner"
                      ? "Owner"
                      : "Manager"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleMuted}
              aria-pressed={muted}
              aria-label={muted ? "Turn sounds on" : "Turn sounds off"}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              {muted ? (
                <VolumeX className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 lg:hidden"
              aria-label="Sign out"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:pb-10">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label="Dashboard"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white lg:hidden"
      >
        <ul className="grid grid-cols-7">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    "flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors",
                    isActive ? "text-stone-950" : "text-stone-400",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <tab.icon
                      className="h-5 w-5"
                      strokeWidth={isActive ? 2 : 1.75}
                      aria-hidden="true"
                    />
                    <span className="sr-only">{tab.label}</span>
                    <span className="hidden min-[360px]:block">{tab.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
