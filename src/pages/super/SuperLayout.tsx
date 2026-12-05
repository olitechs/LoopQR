import {
  BadgeDollarSign,
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Receipt,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/AuthProvider";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/super", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/super/businesses", label: "Businesses", icon: Building2 },
  { to: "/super/plans", label: "Plans", icon: CreditCard },
  { to: "/super/invoices", label: "Invoices", icon: Receipt },
  { to: "/super/messaging", label: "Messaging", icon: MessageSquareText },
  { to: "/super/audit", label: "Audit log", icon: ShieldCheck },
];

export default function SuperLayout() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOut();
    toast.success("Signed out");
    navigate("/super/login", { replace: true });
  }

  return (
    <div className="min-h-[100svh] bg-stone-50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-stone-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-stone-100 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-950 text-[11px] font-bold tracking-wide text-white">
            LQ
          </span>
          <span className="text-sm font-semibold tracking-tight text-stone-950">LoopQR</span>
          <span className="ml-auto rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-700">
            Super
          </span>
        </div>

        <nav aria-label="Super admin" className="flex-1 overflow-y-auto px-3 py-5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
            Platform
          </p>
          <ul className="space-y-1">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors",
                      isActive
                        ? "bg-stone-950 text-white"
                        : "text-stone-600 hover:bg-stone-100 hover:text-stone-950",
                    )
                  }
                >
                  <item.icon className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden="true" />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <p className="mb-2 mt-6 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
            Shortcuts
          </p>
          <ul className="space-y-1">
            <li>
              <NavLink
                to="/platform"
                className="flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-950"
              >
                <BadgeDollarSign className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden="true" />
                Read-only platform
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/dashboard"
                className="flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-950"
              >
                <Undo2 className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden="true" />
                Business dashboard
              </NavLink>
            </li>
          </ul>
        </nav>

        <div className="border-t border-stone-100 p-3">
          <p className="truncate px-2 text-xs font-medium text-stone-900">
            {profile?.display_name ?? "Platform admin"}
          </p>
          <p className="truncate px-2 text-[11px] text-stone-500">Super admin</p>
          <Button
            type="button"
            variant="ghost"
            className="mt-2 h-9 w-full justify-start gap-2 px-2 text-[13px] text-stone-600"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur lg:hidden">
          <div className="flex h-14 items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-stone-950 text-[10px] font-bold text-white">
                LQ
              </span>
              <span className="text-sm font-semibold text-stone-950">Super admin</span>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => void handleSignOut()}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </Button>
          </div>
          <nav aria-label="Super admin mobile" className="flex gap-1 overflow-x-auto px-2 pb-2">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium",
                    isActive ? "bg-stone-950 text-white" : "bg-stone-100 text-stone-600",
                  )
                }
              >
                <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-[1440px] p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
