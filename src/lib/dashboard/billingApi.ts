import { supabase } from "@/lib/supabase";

export type BillingStatus = "trialing" | "active" | "past_due" | "canceled" | "paused";
export type PlanKey = "starter" | "growth" | "pro";

export interface BillingPlan {
  id: string; key: PlanKey; name: string; price_monthly_cents: number; price_yearly_cents: number;
  stripe_price_monthly_id: string | null; stripe_price_yearly_id: string | null;
  limits: { locations?: number | null; sms_credits_monthly?: number; customers_max?: number | null; features?: string[] };
  active: boolean;
}
export interface BillingSubscription {
  id: string; business_id: string; stripe_customer_id: string | null; stripe_subscription_id: string | null;
  plan_key: PlanKey; status: BillingStatus; trial_ends_at: string | null; current_period_start: string | null;
  current_period_end: string | null; cancel_at_period_end: boolean; grace_period_ends_at: string | null; customer_grace_until: string | null;
}
export interface BillingUsage { sms_sent: number; email_sent: number; sms_credits_granted: number; sms_credits_topup: number; period_start: string; period_end: string }
export interface BillingData {
  subscription: BillingSubscription | null; plan: BillingPlan | null; plans: BillingPlan[]; usage: BillingUsage | null;
  sms: { used: number; total: number; remaining: number; percent: number }; trial_days_left: number | null; can_manage: boolean;
  features: string[]; limits: BillingPlan["limits"];
}

async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase!.functions.invoke(fn, { body });
  if (error) throw new Error((error as { message?: string }).message ?? "Request failed");
  return data as T;
}

export function getBilling(businessId: string): Promise<BillingData> {
  return invoke<BillingData>("get-billing", { business_id: businessId });
}
export async function startCheckout(businessId: string, planKey: PlanKey, interval: "monthly" | "yearly"): Promise<{ url: string | null }> {
  return await invoke("create-checkout-session", { business_id: businessId, plan_key: planKey, interval });
}
export async function openPortal(businessId: string): Promise<{ url: string | null }> {
  return await invoke("create-portal-session", { business_id: businessId });
}
export async function buySmsCredits(businessId: string, credits: number): Promise<{ url: string | null }> {
  return await invoke("buy-sms-credits", { business_id: businessId, credits });
}
