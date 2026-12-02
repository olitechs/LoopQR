export type BusinessType = "restaurant" | "boutique" | "service";

export interface Business {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  brand_color: string;
  business_type: BusinessType;
  headline: string;
  created_at: string;
}

export interface QrCode {
  id: string;
  business_id: string;
  label: string;
  code: string;
  created_at: string;
}

export interface Scan {
  id: string;
  business_id: string;
  qr_code_id: string | null;
  user_agent: string | null;
  created_at: string;
}
