import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth/AuthProvider";
import { getBilling } from "@/lib/dashboard/billingApi";

export function TrialBanner() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const query = useQuery({
    queryKey: ["dashboard", "billing", businessId],
    queryFn: () => getBilling(businessId!),
    enabled: Boolean(businessId),
    retry: false,
  });
  const sub = query.data?.subscription;
  if (!sub || sub.status !== "trialing" || !sub.trial_ends_at) return null;
  const days = query.data?.trial_days_left ?? Math.max(0, Math.ceil((Date.parse(sub.trial_ends_at) - Date.now()) / 86400000));
  if (days < 0) return null;
  return (
    <div className="mb-5 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700">
      <span className="font-semibold text-stone-950">Free trial: {days} day{days === 1 ? "" : "s"} left.</span>{" "}
      Growth plan, no card required. <Link to="/dashboard/billing" className="font-semibold text-stone-950 underline">Billing</Link>
    </div>
  );
}
