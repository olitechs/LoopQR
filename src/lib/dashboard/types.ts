import type { MemberRole } from "@/lib/auth/types";

export type RangeKey = 7 | 30 | 90;

export interface OverviewMetrics {
  scans: number;
  signups: number;
  scan_to_signup_rate: number | null;
  rewards_issued: number;
  rewards_redeemed: number;
  redemption_rate: number | null;
  customers_total: number;
  repeat_customers: number;
  repeat_visit_rate: number | null;
  average_rating: number | null;
  feedback_count: number;
  messages_sent: number;
  messages_failed: number;
}

export interface SpendOverview {
  paid_visits: number;
  total_spend_cents: number;
  average_spend_cents: number | null;
  repeat_revenue_cents: number;
  repeat_visits: number;
  currency: string;
  has_data: boolean;
}

export interface OverviewData {
  current: OverviewMetrics;
  previous: Partial<OverviewMetrics>;
  spend: SpendOverview;
  series: Array<{ date: string; scans: number; signups: number }>;
  rewards_series: Array<{ date: string; issued: number; redeemed: number }>;
  qr_scans: Array<{ label: string; scans: number }>;
  needs_attention: {
    low_ratings: Array<{
      id: string;
      rating: number;
      comment: string | null;
      created_at: string;
      customer_first_name: string | null;
    }>;
    expiring_rewards: Array<{
      id: string;
      code: string;
      expires_at: string;
      title: string | null;
      customer_first_name: string | null;
    }>;
    failed_messages: Array<{
      id: string;
      channel: "sms" | "email";
      to_address: string;
      error: string | null;
      created_at: string;
      customer_first_name: string | null;
    }>;
  };
}

export interface CustomerRow {
  id: string;
  business_id: string;
  first_name: string;
  phone: string;
  email: string | null;
  birthday_month: number | null;
  birthday_day: number | null;
  consent_sms: boolean;
  consent_email: boolean;
  consent_at: string | null;
  consent_text: string | null;
  visit_count: number;
  created_at: string;
  last_seen_at: string;
  last_visit_at: string | null;
  sms_opted_out: boolean;
  email_opted_out: boolean;
  opted_out_at: string | null;
  source_qr_id: string | null;
}

export interface TimelineEvent {
  id: string;
  type: "scan" | "reward" | "redemption" | "message" | "feedback";
  at: string;
  title: string;
  detail?: string | null;
  status?: string | null;
}

export interface RewardTemplateRow {
  id: string;
  business_id: string;
  title: string;
  description: string | null;
  type: "free_item" | "percent" | "amount" | "custom";
  value: number | null;
  valid_days: number;
  terms: string | null;
  active: boolean;
  created_at: string;
}

export interface IssuedRewardRow {
  id: string;
  code: string;
  status: "active" | "redeemed" | "expired";
  issued_at: string;
  expires_at: string;
  redeemed_at: string | null;
  customer_first_name: string | null;
  customer_phone: string | null;
  template_title: string | null;
}

export interface AutomationRow {
  id: string;
  business_id: string;
  key: string;
  name: string;
  trigger_type: string;
  delay_value: number;
  delay_unit: "minutes" | "hours" | "days";
  channel: "sms" | "email";
  template_key: string;
  is_marketing: boolean;
  active: boolean;
}

export interface MessageTemplateRow {
  id: string;
  business_id: string;
  key: string;
  channel: "sms" | "email";
  subject: string | null;
  body: string;
  active: boolean;
}

export interface MessageLogRow {
  id: string;
  channel: "sms" | "email";
  to_address: string;
  automation_key: string;
  status: "queued" | "processing" | "sent" | "failed" | "skipped";
  skip_reason: string | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
  customer_first_name: string | null;
}

export interface FeedbackRow {
  id: string;
  rating: number;
  comment: string | null;
  status: "new" | "in_progress" | "resolved";
  contact_ok: boolean;
  platform_clicked: string | null;
  created_at: string;
  resolved_at: string | null;
  customer_first_name: string | null;
}

export interface QrCodeRow {
  id: string;
  business_id: string;
  label: string;
  code: string;
  active: boolean;
  created_at: string;
}

export interface TeamMember {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: MemberRole;
  created_at: string;
}
