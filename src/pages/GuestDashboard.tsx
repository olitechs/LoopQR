import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { RewardCard } from "@/components/rewards/RewardCard";
import StampCard from "@/components/StampCard";
import VisitHistory from "@/components/VisitHistory";
import type { RewardStatus } from "@/lib/rewards";

type DashboardData = {
  customer: { firstName: string; visitCount: number; memberSince: string; lastVisit: string | null };
  business: { name: string; logo_url: string | null; brand_color: string; slug: string };
  stampCard: null | {
    visitsRequired: number;
    stampsEarned: number;
    stampsUntilNext: number;
    nextRewardTitle: string;
    nextRewardDescription: string;
  };
  activeReward: null | {
    code: string;
    status: RewardStatus;
    issuedAt: string;
    expiresAt: string;
    title: string;
    description: string | null;
    terms: string | null;
  };
  visitHistory: Array<{ visitNumber: number; date: string | null; rewardCode: string; rewardTitle: string }>;
};

export default function GuestDashboard() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!token) return;

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

    fetch(
      `${supabaseUrl}/functions/v1/get-customer-dashboard?token=${encodeURIComponent(token)}`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } },
    )
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.error) setError(d.error);
        else setData(d);
      })
      .catch(() => { if (!cancelled) setError("Could not load your loyalty card."); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [token]);

  // Personal page: noindex.
  useEffect(() => {
    if (!data) return;
    document.title = `${data.customer.firstName}'s loyalty card — ${data.business.name}`;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex, nofollow";
  }, [data]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-stone-500">Loading your loyalty card…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm font-medium text-stone-950">Card not found</p>
        <p className="text-sm text-stone-500">
          This loyalty card link has expired or is invalid. Scan the QR code at the venue to get a new one.
        </p>
      </div>
    );
  }

  const { customer, business, stampCard, activeReward, visitHistory } = data;
  const brandColor = business.brand_color ?? "#1C1917";

  return (
    <div className="min-h-screen bg-stone-50">
      <div className="px-5 pb-6 pt-10" style={{ backgroundColor: brandColor }}>
        {business.logo_url ? <img src={business.logo_url} alt={business.name} className="mb-3 h-10 w-10 rounded-xl object-cover" /> : null}
        <p className="text-sm font-medium text-white/60">{business.name}</p>
        <h1 className="mt-1 text-xl font-medium text-white">Welcome back, {customer.firstName}</h1>
        <p className="mt-0.5 text-sm text-white/60">
          Visit {customer.visitCount} · member since {new Date(customer.memberSince).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
        </p>
      </div>

      <div className="mx-auto max-w-sm space-y-4 px-4 py-5">
        {activeReward ? (
          <section>
            <RewardCard
              business={business}
              reward={{
                code: activeReward.code,
                title: activeReward.title,
                description: activeReward.description,
                terms: activeReward.terms,
                status: activeReward.status,
                expires_at: activeReward.expiresAt,
              }}
              customerFirstName={customer.firstName}
              compact
              notchColor="#FFFFFF"
            />
          </section>
        ) : null}

        {stampCard ? (
          <section>
            <StampCard
              stampsEarned={stampCard.stampsEarned}
              visitsRequired={stampCard.visitsRequired}
              stampsUntilNext={stampCard.stampsUntilNext}
              nextRewardTitle={stampCard.nextRewardTitle}
              brandColor={brandColor}
            />
          </section>
        ) : null}

        {stampCard && stampCard.stampsUntilNext > 0 ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
            <p className="text-sm font-medium text-blue-800">
              {stampCard.stampsUntilNext === 1 ? "One more visit" : `${stampCard.stampsUntilNext} more visits`} to unlock your next reward
            </p>
            <p className="mt-0.5 text-xs text-blue-700/70">{stampCard.nextRewardTitle}</p>
          </div>
        ) : null}

        {visitHistory.length > 0 ? (
          <section>
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-stone-500">Visit history</p>
            <VisitHistory visits={visitHistory} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
