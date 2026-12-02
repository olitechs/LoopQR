import { supabase } from "@/lib/supabase";

interface LogScanInput {
  businessId: string;
  qrCodeId: string | null;
}

/**
 * Fire-and-forget scan logging. Scan analytics must never block the customer
 * experience, so failures are only surfaced in development.
 */
export async function logScan({ businessId, qrCodeId }: LogScanInput): Promise<void> {
  if (!supabase) {
    if (import.meta.env.DEV) {
      console.warn("Skipping scan log: Supabase is not configured.");
    }
    return;
  }

  const userAgent = navigator.userAgent.slice(0, 512);

  const { error } = await supabase.from("scans").insert({
    business_id: businessId,
    qr_code_id: qrCodeId,
    user_agent: userAgent,
  });

  if (error) {
    if (import.meta.env.DEV) {
      console.error("Could not save scan:", error.message);
    }
  }
}
