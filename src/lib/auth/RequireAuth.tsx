import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/lib/auth/AuthProvider";

export function RequireAuth() {
  const { loading, session } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-stone-50">
        <div
          className="h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800"
          role="status"
          aria-label="Checking your session"
        />
      </div>
    );
  }

  if (!session) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }

  return <Outlet />;
}
