import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/AuthProvider";
import { getBilling } from "@/lib/dashboard/billingApi";

export function useBillingFeature(feature: string): boolean {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const query = useQuery({
    queryKey: ["dashboard", "billing", businessId],
    queryFn: () => getBilling(businessId!),
    enabled: Boolean(businessId),
    retry: false,
  });
  const features = query.data?.features ?? [];
  return features.includes(feature);
}
