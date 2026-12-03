export interface Profile {
  id: string;
  display_name: string | null;
  is_platform_admin: boolean;
}

export interface BusinessSummary {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  brand_color: string;
  business_type: "restaurant" | "boutique" | "service";
  headline: string;
  created_at: string;
  timezone?: string;
  sms_enabled?: boolean;
  email_enabled?: boolean;
  quiet_start?: string;
  quiet_end?: string;
  google_place_id?: string | null;
  tripadvisor_url?: string | null;
  yelp_url?: string | null;
  review_platforms?: string[];
  owner_email?: string | null;
  owner_notify_low_ratings?: boolean;
  staff_pin_changed_at?: string | null;
}

export type MemberRole = "owner" | "manager";

export interface Membership {
  id: string;
  business_id: string;
  role: MemberRole;
  business: BusinessSummary;
  viaPlatformAdmin?: boolean;
}
