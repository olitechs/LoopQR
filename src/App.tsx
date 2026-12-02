import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";

import CustomerLanding from "@/pages/CustomerLanding";
import NotFound from "@/pages/NotFound";
import Privacy from "@/pages/Privacy";
import Terms from "@/pages/Terms";

const AdminQr = lazy(() => import("@/pages/AdminQr"));
const RewardPage = lazy(() => import("@/pages/Reward"));
const StaffRedeem = lazy(() => import("@/pages/StaffRedeem"));

function RouteFallback() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-100">
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800"
        aria-label="Loading"
      />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/admin/qr" replace />} />
        <Route path="/b/:slug" element={<CustomerLanding />} />
        <Route
          path="/r/:code"
          element={
            <Suspense fallback={<RouteFallback />}>
              <RewardPage />
            </Suspense>
          }
        />
        <Route
          path="/staff/redeem/:slug"
          element={
            <Suspense fallback={<RouteFallback />}>
              <StaffRedeem />
            </Suspense>
          }
        />
        <Route
          path="/admin/qr"
          element={
            <Suspense fallback={<RouteFallback />}>
              <AdminQr />
            </Suspense>
          }
        />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="*" element={<NotFound />} />
      </Routes>

      <Toaster
        position="top-center"
        offset={16}
        toastOptions={{
          classNames: {
            toast:
              "rounded-2xl border border-stone-200 bg-white text-stone-900 shadow-lg",
            description: "text-stone-500",
          },
        }}
      />
    </BrowserRouter>
  );
}
