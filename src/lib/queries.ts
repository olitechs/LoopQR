import { supabase, supabaseConfigError } from "@/lib/supabase";
import type { Business, QrCode } from "@/lib/types";

const BUSINESS_COLUMNS =
  "id, slug, name, logo_url, brand_color, business_type, headline, created_at";

export async function getBusinessBySlug(slug: string): Promise<Business | null> {
  if (!supabase) {
    throw new Error(supabaseConfigError);
  }

  const { data, error } = await supabase
    .from("businesses")
    .select(BUSINESS_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as Business | null;
}

export async function getQrCodeForBusiness(
  code: string,
  businessId: string,
): Promise<Pick<QrCode, "id" | "business_id" | "code"> | null> {
  if (!supabase || !code) {
    return null;
  }

  const { data, error } = await supabase
    .from("qr_codes")
    .select("id, business_id, code")
    .eq("code", code)
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as Pick<QrCode, "id" | "business_id" | "code"> | null;
}

export async function getAllBusinessesAndQrCodes(): Promise<{
  businesses: Business[];
  qrCodes: QrCode[];
}> {
  if (!supabase) {
    throw new Error(supabaseConfigError);
  }

  const [businessesResult, qrCodesResult] = await Promise.all([
    supabase
      .from("businesses")
      .select(BUSINESS_COLUMNS)
      .order("name", { ascending: true }),
    supabase
      .from("qr_codes")
      .select("id, business_id, label, code, created_at")
      .order("label", { ascending: true }),
  ]);

  if (businessesResult.error) {
    throw businessesResult.error;
  }

  if (qrCodesResult.error) {
    throw qrCodesResult.error;
  }

  return {
    businesses: (businessesResult.data ?? []) as Business[],
    qrCodes: (qrCodesResult.data ?? []) as QrCode[],
  };
}
