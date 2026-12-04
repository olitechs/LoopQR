import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Loader2, MapPin, RefreshCw } from "lucide-react";

import { BrandLogo } from "@/components/BrandLogo";
import { LandingFrame } from "@/components/LandingFrame";
import { LandingSkeleton } from "@/components/landing/LandingSkeleton";
import { LandingStatus } from "@/components/landing/LandingStatus";
import { PoweredByFooter } from "@/components/PoweredByFooter";
import { CustomerUnavailable } from "@/components/CustomerUnavailable";
import { customerFacingAllowed } from "@/components/CustomerUnavailable";
import { BrowseMenuSheet } from "@/components/assistant/BrowseMenuSheet";
import { Button } from "@/components/ui/button";
import { normalizeHexColor, withAlpha } from "@/lib/color";
import { getBusinessBySlug, getQrCodeForBusiness } from "@/lib/queries";
import { logScan } from "@/lib/scans";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Business } from "@/lib/types";

type LoadState =
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "error"; configMissing: boolean }
  | { status: "ready"; business: Business; qrCodeId: string | null };

const DEFAULT_HEADLINE = "Welcome! Your reward is waiting.";

const ClaimRewardModal = lazy(() =>
  import("@/components/claim/ClaimRewardModal").then((module) => ({
    default: module.ClaimRewardModal,
  })),
);

function readStoredRef(slug: string): string | null {
  if (!slug) return null;
  const key = `loopqr_ref:${slug}`;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("ref")?.trim();
    if (fromUrl) return fromUrl;
    return window.sessionStorage.getItem(key)?.trim() || null;
  } catch {
    return null;
  }
}

export default function CustomerLanding() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const qrCode = searchParams.get("q")?.trim() ?? "";
  const refParam = searchParams.get("ref")?.trim() ?? "";
  const [referrerName, setReferrerName] = useState<string | null>(null);
  const [referralValid, setReferralValid] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [blocked, setBlocked] = useState(false);
  const [claimMounted, setClaimMounted] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const lastScanKey = useRef<string | null>(null);

  // referral: store ?ref, validate, expose referrer first name only
  useEffect(() => {
    let cancelled = false;
    const slugStr = slug ?? "";
    if (slugStr) {
      void customerFacingAllowed(slugStr).then((allowed) => { if (!cancelled) setBlocked(!allowed); });
    }
    const key = `loopqr_ref:${slugStr}`;
    let code = refParam;
    try {
      if (code) {
        window.sessionStorage.setItem(key, code);
      } else {
        code = window.sessionStorage.getItem(key) ?? "";
      }
    } catch {
      // ignore storage errors
    }
    if (!code || !isSupabaseConfigured || !slugStr || !supabase) {
      setReferralValid(false);
      setReferrerName(null);
      return;
    }
    void supabase.functions
      .invoke("referral-info", { body: { business_slug: slugStr, ref: code } })
      .then(({ data }) => {
        if (cancelled) return;
        const info = data as { valid?: boolean; referrer_first_name?: string } | null;
        if (info?.valid) {
          setReferralValid(true);
          setReferrerName(info.referrer_first_name ?? "A friend");
        } else {
          setReferralValid(false);
          setReferrerName(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReferralValid(false);
          setReferrerName(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, refParam]);

  useEffect(() => {
    let cancelled = false;

    if (!slug) {
      setState({ status: "not-found" });
      return;
    }

    setState({ status: "loading" });

    async function loadLandingPage() {
      try {
        const business = await getBusinessBySlug(slug!);

        if (cancelled) {
          return;
        }

        if (!business) {
          setState({ status: "not-found" });
          return;
        }

        const matchingQrCode = qrCode
          ? await getQrCodeForBusiness(qrCode, business.id)
          : null;

        if (cancelled) {
          return;
        }

        setState({
          status: "ready",
          business,
          qrCodeId: matchingQrCode?.id ?? null,
        });
      } catch (error) {
        if (cancelled) {
          return;
        }

        if (import.meta.env.DEV) {
          console.error("Could not load business page:", error);
        }

        setState({
          status: "error",
          configMissing: !isSupabaseConfigured,
        });
      }
    }

    void loadLandingPage();

    return () => {
      cancelled = true;
    };
  }, [slug, qrCode]);

  useEffect(() => {
    if (state.status !== "ready") {
      return;
    }

    const scanKey = `${state.business.id}:${state.qrCodeId ?? "direct"}`;
    if (lastScanKey.current === scanKey) {
      return;
    }

    lastScanKey.current = scanKey;
    void logScan({
      businessId: state.business.id,
      qrCodeId: state.qrCodeId,
    });
  }, [state]);

  useEffect(() => {
    if (state.status !== "ready") {
      return;
    }

    const previousTitle = document.title;
    document.title = `${state.business.name} · LoopQR`;

    return () => {
      document.title = previousTitle;
    };
  }, [state]);

  if (state.status === "loading") {
    return <LandingSkeleton />;
  }

  if (blocked) return <CustomerUnavailable />;

  if (state.status === "not-found") {
    return (
      <LandingStatus
        icon={<MapPin className="h-6 w-6" aria-hidden="true" />}
        title="We couldn't find that business."
        description="Double-check the QR code or ask the business for a fresh link."
      />
    );
  }

  if (state.status === "error") {
    return (
      <LandingStatus
        icon={<RefreshCw className="h-6 w-6" aria-hidden="true" />}
        title={
          state.configMissing
            ? "This page isn't connected yet."
            : "We couldn't load this page."
        }
        description={
          state.configMissing
            ? "The business page is almost ready. Check back soon."
            : "Please check your connection and give it another try."
        }
        action={
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full bg-white/70"
            onClick={() => window.location.reload()}
          >
            Try again
          </Button>
        }
      />
    );
  }

  const { business } = state;
  const brandColor = normalizeHexColor(business.brand_color);
  const headline = business.headline?.trim() || DEFAULT_HEADLINE;

  return (
    <>
      <LandingFrame>
        <div className="flex flex-1 flex-col items-center justify-center pb-2 text-center">
          <BrandLogo
            name={business.name}
            logoUrl={business.logo_url}
            brandColor={brandColor}
          />

          <p className="mt-5 max-w-full truncate text-[15px] font-semibold tracking-tight text-stone-700">
            {business.name}
          </p>

          <h1 className="mt-9 line-clamp-3 max-w-[17.5rem] text-balance text-[2rem] font-semibold leading-[1.12] tracking-[-0.035em] text-stone-950">
            {headline}
          </h1>

          <p className="mt-3 text-[15px] leading-6 text-stone-500">Join in 10 seconds and claim your gift.</p>
          {referralValid && referrerName ? (
            <p className="mt-2 rounded-control bg-stone-50 px-3 py-2 text-sm font-medium text-stone-700" aria-live="polite">{referrerName} invited you</p>
          ) : null}

          <Button
            type="button"
            size="lg"
            aria-haspopup="dialog"
            className="mt-10 h-14 w-full rounded-2xl text-base font-semibold text-white shadow-lg transition-[transform,opacity] hover:opacity-90 active:scale-[0.985] focus-visible:ring-stone-900/30 focus-visible:ring-offset-0"
            style={{
              backgroundColor: brandColor,
              boxShadow: `0 16px 30px -18px ${withAlpha(brandColor, 0.85)}`,
            }}
            onClick={() => {
              setClaimMounted(true);
              setClaimOpen(true);
            }}
          >
            Claim my reward
          </Button>
        </div>

        <div className="flex justify-center pb-4"><BrowseMenuSheet businessSlug={business.slug} /></div>
<PoweredByFooter />
      </LandingFrame>

      {claimMounted ? (
        <Suspense
          fallback={
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/35 backdrop-blur-[2px]"
              role="status"
              aria-label="Loading reward form"
            >
              <Loader2
                className="h-6 w-6 text-white"
                aria-hidden="true"
              />
            </div>
          }
        >
          <ClaimRewardModal
            open={claimOpen}
            onOpenChange={setClaimOpen}
            businessName={business.name}
            businessSlug={business.slug}
            brandColor={brandColor}
            qrCode={qrCode || null}
            referralRef={referralValid ? readStoredRef(slug ?? "") : null}
          />
        </Suspense>
      ) : null}
    </>
  );
}
