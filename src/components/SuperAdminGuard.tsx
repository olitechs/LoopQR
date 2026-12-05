import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "@/lib/auth/AuthProvider";

/**
 * Super admin = profiles.is_platform_admin (Phase 6 RBAC), not a separate role
 * table. Business owners are redirected to the super-admin sign-in page.
 */
export default function SuperAdminGuard({ children }: { children: ReactNode }) {
  const { loading, session, isPlatformAdmin } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50">
        <div
          className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800"
          role="status"
          aria-label="Verifying super admin access"
        />
      </div>
    );
  }

  if (!session || !isPlatformAdmin) {
    return (
      <Navigate
        to="/super/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }

  return <>{children}</>;
}
