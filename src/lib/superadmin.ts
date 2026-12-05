import { supabase } from "@/lib/supabase";

export type PlanKey = string;
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "paused";
export type BillingCycle = "monthly" | "yearly" | "manual";

export interface SuperLimits {
  locations?: number | null;
  sms_credits_monthly?: number;
  customers_max?: number | null;
  features?: string[];
}

export interface SuperPlan {
  id: string;
  key: string;
  name: string;
  price_monthly_cents: number;
  price_yearly_cents: number;
  stripe_price_monthly_id: string | null;
  stripe_price_yearly_id: string | null;
  limits: SuperLimits;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SuperSubscription {
  id: string;
  business_id: string;
  plan_key: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: SubscriptionStatus;
  billing_cycle: BillingCycle | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  grace_period_ends_at: string | null;
  customer_grace_until: string | null;
  notes: string | null;
}

export interface SuperBusiness {
  id: string;
  name: string;
  slug: string;
  business_type: string;
  created_at: string;
  suspended: boolean;
  suspended_at: string | null;
  timezone?: string;
  sms_enabled?: boolean;
  email_enabled?: boolean;
  owner_email?: string | null;
  brand_color?: string;
  logo_url?: string | null;
  headline?: string;
  [key: string]: unknown;
}

export interface SuperBusinessRow extends SuperBusiness {
  plan_key: string | null;
  plan_name: string | null;
  plan_price_monthly_cents: number;
  status: SubscriptionStatus | null;
  billing_cycle: BillingCycle | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  mrr_cents: number;
  customer_count: number;
  sms_sent: number;
  email_sent: number;
  trial_converted: boolean;
}

export interface SuperInvoice {
  id: string;
  business_id: string;
  subscription_id: string | null;
  amount_cents: number;
  currency: string;
  status: "draft" | "open" | "paid" | "void" | "uncollectable";
  due_at: string | null;
  paid_at: string | null;
  invoice_number: string | null;
  notes: string | null;
  created_at: string;
  business?: { id: string; name: string; slug: string } | null;
}

export interface SuperUsageRow {
  id: string;
  business_id: string;
  period_start: string;
  period_end: string;
  sms_sent: number;
  email_sent: number;
  sms_credits_granted: number;
  sms_credits_topup: number;
}

export interface SuperCustomer {
  id: string;
  first_name: string;
  visit_count: number;
  last_seen_at: string | null;
  last_visit_at: string | null;
  created_at: string;
}

export interface SuperExpiringTrial {
  business_id: string;
  business_name: string;
  business_slug: string;
  plan_name: string;
  trial_ends_at: string;
  days_left: number | null;
}

export interface SuperAlert {
  key: string;
  title: string;
  description: string;
  severity: "info" | "warning" | "danger";
}

export interface SuperDashboardData {
  stats: {
    total_businesses: number;
    active_subscriptions: number;
    trialing_subscriptions: number;
    mrr_cents: number;
    total_customers: number;
    total_sms_sent: number;
    suspended_businesses: number;
  };
  businesses: SuperBusinessRow[];
  plans: SuperPlan[];
  plan_dist: Array<{ key: string; name: string; count: number; active: boolean }>;
  expiring_trials: SuperExpiringTrial[];
  mrr_history: Array<{ month: string; label: string; mrr_cents: number }>;
  alerts: SuperAlert[];
  messaging_mode: string;
  test_mode: string;
}

export interface SuperBusinessDetailData {
  business: SuperBusiness;
  subscription: SuperSubscription | null;
  plan: SuperPlan | null;
  plans: SuperPlan[];
  usage: SuperUsageRow[];
  customers: SuperCustomer[];
  invoices: SuperInvoice[];
  counts: {
    customers: number;
    qr_codes: number;
    scans: number;
    rewards_issued: number;
    rewards_redeemed: number;
  };
}

export interface SuperMessagingData {
  mode: string;
  test_mode: string;
  allowlist: string;
  stats: {
    total: number;
    queued: number;
    sent: number;
    failed: number;
    skipped: number;
    sms: number;
    email: number;
  };
  recent: Array<{
    id: string;
    business_id: string;
    customer_id: string;
    automation_key: string;
    channel: string;
    status: string;
    skip_reason: string | null;
    error: string | null;
    created_at: string;
    sent_at: string | null;
    attempts: number;
    business: { id: string; name: string; slug: string } | null;
  }>;
}

export interface SuperAuditRow {
  id: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface SuperInvoiceListData {
  invoices: SuperInvoice[];
  businesses: Array<{ id: string; name: string; slug: string }>;
}

async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.functions.invoke<T>(fn, { body });
  if (error) {
    throw new Error((error as { message?: string }).message ?? "Request failed");
  }
  if (data && typeof data === "object" && "error" in data) {
    throw new Error(String((data as { error?: unknown }).error ?? "Request failed"));
  }
  return data as T;
}

export function getSuperDashboard(search = ""): Promise<SuperDashboardData> {
  return invoke<SuperDashboardData>("get-super-dashboard", { action: "dashboard", search });
}

export function getSuperBusiness(businessId: string): Promise<SuperBusinessDetailData> {
  return invoke<SuperBusinessDetailData>("get-super-dashboard", { action: "business_detail", business_id: businessId });
}

export function getSuperInvoices(): Promise<SuperInvoiceListData> {
  return invoke<SuperInvoiceListData>("get-super-dashboard", { action: "invoices" });
}

export function getSuperMessaging(): Promise<SuperMessagingData> {
  return invoke<SuperMessagingData>("get-super-dashboard", { action: "messaging" });
}

export async function getSuperAudit(): Promise<SuperAuditRow[]> {
  const data = await invoke<{ rows: SuperAuditRow[] }>("get-super-dashboard", { action: "audit" });
  return data.rows ?? [];
}

export function updateSuperBusiness(input: Record<string, unknown>): Promise<{ ok: boolean }> {
  return invoke<{ ok: boolean }>("super-update-business", input);
}

export function addSuperInvoice(input: Record<string, unknown>): Promise<{ ok: boolean; invoice: SuperInvoice }> {
  return invoke<{ ok: boolean; invoice: SuperInvoice }>("super-add-invoice", input);
}

export function manageSuperPlan(input: Record<string, unknown>): Promise<{ ok: boolean; plan: SuperPlan }> {
  return invoke<{ ok: boolean; plan: SuperPlan }>("super-manage-plan", input);
}

export async function listPlans(): Promise<SuperPlan[]> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.from("plans").select("*").order("price_monthly_cents", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as SuperPlan[];
}

export function money(cents: number, options: { yearly?: boolean } = {}): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }) + (options.yearly ? "/yr" : "/mo");
}

export function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case "trialing":
      return "Trialing";
    case "active":
      return "Active";
    case "past_due":
      return "Past due";
    case "canceled":
      return "Canceled";
    case "paused":
      return "Paused";
    default:
      return "No subscription";
  }
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function dateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
