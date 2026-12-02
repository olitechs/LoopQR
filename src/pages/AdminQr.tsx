import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Code2, QrCode as QrCodeIcon, RefreshCw, ShieldAlert } from "lucide-react";

import { BusinessQrCard } from "@/components/admin/BusinessQrCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getAllBusinessesAndQrCodes } from "@/lib/queries";
import { getSiteBaseUrl } from "@/lib/qr";
import { isSupabaseConfigured } from "@/lib/supabase";
import type { Business, QrCode } from "@/lib/types";

type PageState =
  | { status: "loading" }
  | { status: "error"; configMissing: boolean }
  | { status: "ready"; businesses: Business[]; qrCodes: QrCode[] };

export default function AdminQr() {
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const siteBaseUrl = getSiteBaseUrl();

  useEffect(() => {
    let cancelled = false;
    document.title = "QR codes · LoopQR";

    if (!isSupabaseConfigured) {
      setState({ status: "error", configMissing: true });
      return;
    }

    setState({ status: "loading" });

    getAllBusinessesAndQrCodes()
      .then(({ businesses, qrCodes }) => {
        if (!cancelled) {
          setState({ status: "ready", businesses, qrCodes });
        }
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }

        if (import.meta.env.DEV) {
          console.error("Could not load admin QR data:", error);
        }

        setState({ status: "error", configMissing: false });
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const qrCodesByBusiness = useMemo(() => {
    if (state.status !== "ready") {
      return new Map<string, QrCode[]>();
    }

    const grouped = new Map<string, QrCode[]>();
    for (const qrCode of state.qrCodes) {
      const current = grouped.get(qrCode.business_id) ?? [];
      current.push(qrCode);
      grouped.set(qrCode.business_id, current);
    }
    return grouped;
  }, [state]);

  return (
    <div className="min-h-[100svh] bg-stone-100">
      <header className="border-b border-stone-200/80 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            to="/admin/qr"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-950 text-white">
              <QrCodeIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight text-stone-950">
              LoopQR
            </span>
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-stone-500">
              Admin
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
              QR codes
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-stone-500">
              Every code opens its business landing page. Download a PNG, print
              it, and place it where customers will see it.
            </p>
          </div>

          {state.status === "ready" ? (
            <p className="text-xs font-medium text-stone-400">
              {state.businesses.length} businesses · {state.qrCodes.length} QR
              codes
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-200/80 bg-amber-50 px-4 py-3.5 text-amber-900">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <p className="text-xs leading-5">
            <span className="font-semibold">Temporary tools page.</span> This
            page has no sign-in yet — authentication arrives in a later phase.
          </p>
        </div>

        <div className="mt-3 flex items-start gap-3 rounded-2xl border border-stone-200/80 bg-white px-4 py-3.5">
          <Code2
            className="mt-0.5 h-4 w-4 shrink-0 text-stone-400"
            aria-hidden="true"
          />
          <p className="min-w-0 text-xs leading-5 text-stone-500">
            QR links use{" "}
            <code className="break-all rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-700">
              {siteBaseUrl}
            </code>
            . For phone testing, set{" "}
            <code className="rounded bg-stone-100 px-1 font-mono text-[11px] text-stone-700">
              VITE_SITE_URL
            </code>{" "}
            to your computer&apos;s LAN address.
          </p>
        </div>

        <div className="mt-8">
          {state.status === "loading" ? <AdminSkeleton /> : null}

          {state.status === "error" ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm sm:p-10">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                <RefreshCw className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-lg font-semibold tracking-tight text-stone-950">
                {state.configMissing
                  ? "Supabase isn't connected"
                  : "Couldn't load the QR codes"}
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-stone-500">
                {state.configMissing
                  ? "Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file, then apply the Phase 1 migration and restart the dev server."
                  : "Check your connection and try again."}
              </p>
              {!state.configMissing ? (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-5 bg-white"
                  onClick={() => setReloadKey((key) => key + 1)}
                >
                  Try again
                </Button>
              ) : null}
            </div>
          ) : null}

          {state.status === "ready" && state.businesses.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
              <h2 className="text-base font-semibold text-stone-900">
                No businesses yet
              </h2>
              <p className="mt-2 text-sm text-stone-500">
                Apply the Phase 1 migration to add the sample businesses and QR
                codes.
              </p>
            </div>
          ) : null}

          {state.status === "ready" && state.businesses.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {state.businesses.map((business) => (
                <BusinessQrCard
                  key={business.id}
                  business={business}
                  qrCodes={qrCodesByBusiness.get(business.id) ?? []}
                />
              ))}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function AdminSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="rounded-2xl border border-stone-200/80 bg-white p-5"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-11 w-11 rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <div className="mt-5 space-y-3">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}
