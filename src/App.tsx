import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";

import { AuthProvider } from "@/lib/auth/AuthProvider";
import { RequireAuth } from "@/lib/auth/RequireAuth";
import { SoundProvider } from "@/lib/sound";
import { queryClient } from "@/lib/queryClient";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import SuperAdminGuard from "@/components/SuperAdminGuard";

import CustomerLanding from "@/pages/CustomerLanding";
import FeedbackPage from "@/pages/Feedback";
import NotFound from "@/pages/NotFound";
import Privacy from "@/pages/Privacy";
import StaffRedeem from "@/pages/StaffRedeem";
import Reward from "@/pages/Reward";
import Terms from "@/pages/Terms";

const Login = lazy(() => import("@/pages/Login"));
const Overview = lazy(() => import("@/pages/dashboard/Overview"));
const Customers = lazy(() => import("@/pages/dashboard/Customers"));
const Rewards = lazy(() => import("@/pages/dashboard/Rewards"));
const Messages = lazy(() => import("@/pages/dashboard/Messages"));
const Reviews = lazy(() => import("@/pages/dashboard/Reviews"));
const QrCodes = lazy(() => import("@/pages/dashboard/QrCodes"));
const DashboardSettings = lazy(() => import("@/pages/dashboard/Settings"));
const Billing = lazy(() => import("@/pages/dashboard/Billing"));
const Assistant = lazy(() => import("@/pages/dashboard/Assistant"));
const Orders = lazy(() => import("@/pages/dashboard/Orders"));
const Menu = lazy(() => import("@/pages/dashboard/Menu"));
const Referrals = lazy(() => import("@/pages/dashboard/Referrals"));

const Platform = lazy(() => import("@/pages/Platform"));
const GuestLayout = lazy(() => import("@/pages/guest/GuestLayout"));
const GuestHomePage = lazy(() => import("@/pages/guest/GuestHomePage"));
const GuestMenuPage = lazy(() => import("@/pages/guest/GuestMenuPage"));
const GuestOrderPage = lazy(() => import("@/pages/guest/GuestOrderPage"));
const GuestConciergePage = lazy(() => import("@/pages/guest/GuestConciergePage"));
const GuestCardPage = lazy(() => import("@/pages/guest/GuestCardPage"));
const GuestBookPage = lazy(() => import("@/pages/guest/GuestBookPage"));
const GuestOffersPage = lazy(() => import("@/pages/guest/GuestOffersPage"));
const GuestProfilePage = lazy(() => import("@/pages/guest/GuestProfilePage"));
const GuestNotificationsPage = lazy(() => import("@/pages/guest/GuestNotificationsPage"));
const Engagement = lazy(() => import("@/pages/dashboard/Engagement"));
const PlatformImpersonate = lazy(() => import("@/pages/PlatformImpersonate"));

const SuperLogin = lazy(() => import("@/pages/super/SuperLogin"));
const SuperLayout = lazy(() => import("@/pages/super/SuperLayout"));
const SuperDashboard = lazy(() => import("@/pages/super/SuperDashboard"));
const SuperBusinesses = lazy(() => import("@/pages/super/SuperBusinesses"));
const SuperBusinessDetail = lazy(() => import("@/pages/super/SuperBusinessDetail"));
const SuperPlans = lazy(() => import("@/pages/super/SuperPlans"));
const SuperInvoices = lazy(() => import("@/pages/super/SuperInvoices"));
const SuperMessaging = lazy(() => import("@/pages/super/SuperMessaging"));
const SuperAuditLog = lazy(() => import("@/pages/super/SuperAuditLog"));

function RouteFallback() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-100">
      <div className="h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800" role="status" aria-label="Loading" />
    </div>
  );
}

function DashboardFallback() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-100">
      <div className="h-8 w-8 rounded-full border-2 border-stone-300 border-t-stone-800" role="status" aria-label="Loading your dashboard" />
    </div>
  );
}

function DashboardElement({ children }: { children: ReactNode }) {
  return <Suspense fallback={<DashboardFallback />}>{children}</Suspense>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SoundProvider>
          <BrowserRouter>
            <ErrorBoundary>
              <Toaster
                position="top-center"
                duration={4000}
                toastOptions={{
                  classNames: {
                    toast: "rounded-2xl border border-stone-200 bg-white text-stone-900 shadow-lg",
                    description: "text-stone-500",
                  },
                }}
              />
              <Routes>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route
                  path="/login"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <Login />
                    </Suspense>
                  }
                />
                <Route
                  path="/super/login"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <SuperLogin />
                    </Suspense>
                  }
                />
                <Route
                  path="/super"
                  element={
                    <SuperAdminGuard>
                      <Suspense fallback={<DashboardFallback />}>
                        <SuperLayout />
                      </Suspense>
                    </SuperAdminGuard>
                  }
                >
                  <Route index element={<DashboardElement><SuperDashboard /></DashboardElement>} />
                  <Route path="businesses" element={<DashboardElement><SuperBusinesses /></DashboardElement>} />
                  <Route path="businesses/:businessId" element={<DashboardElement><SuperBusinessDetail /></DashboardElement>} />
                  <Route path="plans" element={<DashboardElement><SuperPlans /></DashboardElement>} />
                  <Route path="invoices" element={<DashboardElement><SuperInvoices /></DashboardElement>} />
                  <Route path="messaging" element={<DashboardElement><SuperMessaging /></DashboardElement>} />
                  <Route path="audit" element={<DashboardElement><SuperAuditLog /></DashboardElement>} />
                </Route>

                <Route element={<RequireAuth />}>
                  <Route path="/platform" element={<Suspense fallback={<RouteFallback />}><Platform /></Suspense>} />
                  <Route path="/platform/impersonate/:businessId" element={<Suspense fallback={<RouteFallback />}><PlatformImpersonate /></Suspense>} />
                  <Route
                    path="/dashboard"
                    element={
                      <DashboardElement>
                        <DashboardLayout />
                      </DashboardElement>
                    }
                  >
                    <Route index element={<DashboardElement><Overview /></DashboardElement>} />
                    <Route path="customers" element={<DashboardElement><Customers /></DashboardElement>} />
                    <Route path="rewards" element={<DashboardElement><Rewards /></DashboardElement>} />
                    <Route path="messages" element={<DashboardElement><Messages /></DashboardElement>} />
                    <Route path="reviews" element={<DashboardElement><Reviews /></DashboardElement>} />
                    <Route path="qr-codes" element={<DashboardElement><QrCodes /></DashboardElement>} />
                    <Route path="settings" element={<DashboardElement><DashboardSettings /></DashboardElement>} />
                    <Route path="billing" element={<DashboardElement><Billing /></DashboardElement>} />
                    <Route path="assistant" element={<DashboardElement><Assistant /></DashboardElement>} />
                    <Route path="orders" element={<DashboardElement><Orders /></DashboardElement>} />
                    <Route path="menu" element={<DashboardElement><Menu /></DashboardElement>} />
                    <Route path="referrals" element={<DashboardElement><Referrals /></DashboardElement>} />
                    <Route path="engagement" element={<DashboardElement><Engagement /></DashboardElement>} />
                  </Route>
                </Route>
                <Route
                  path="/me/:token"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <GuestLayout />
                    </Suspense>
                  }
                >
                  <Route
                    index
                    element={
                      <Suspense fallback={null}>
                        <GuestHomePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="menu"
                    element={
                      <Suspense fallback={null}>
                        <GuestMenuPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="order"
                    element={
                      <Suspense fallback={null}>
                        <GuestOrderPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="concierge"
                    element={
                      <Suspense fallback={null}>
                        <GuestConciergePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="card"
                    element={
                      <Suspense fallback={null}>
                        <GuestCardPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="book"
                    element={
                      <Suspense fallback={null}>
                        <GuestBookPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="offers"
                    element={
                      <Suspense fallback={null}>
                        <GuestOffersPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="profile"
                    element={
                      <Suspense fallback={null}>
                        <GuestProfilePage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="notifications"
                    element={
                      <Suspense fallback={null}>
                        <GuestNotificationsPage />
                      </Suspense>
                    }
                  />
                </Route>
                <Route
                  path="/b/:slug"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <CustomerLanding />
                    </Suspense>
                  }
                />
                <Route
                  path="/r/:code"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <Reward />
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
                  path="/feedback/:token"
                  element={
                    <Suspense fallback={<RouteFallback />}>
                      <FeedbackPage />
                    </Suspense>
                  }
                />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </ErrorBoundary>
          </BrowserRouter>
        </SoundProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}