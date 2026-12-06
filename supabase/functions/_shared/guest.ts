// Shared guest-token resolution for engagement endpoints.
// The dashboard token is the guest's credential (HMAC, see dashboardToken.ts).
// Returns the customer + business or null; callers map null to 401.

import { verifyDashboardToken } from "./dashboardToken.ts";
import { createServiceRoleClient } from "./service-role.ts";

export type GuestCustomer = {
  id: string;
  business_id: string;
  first_name: string;
  phone: string | null;
  email: string | null;
  // profile extras (may be missing until the retention migration applies)
  preferred_language?: string | null;
  dietary_preferences?: string[] | null;
  allergy_notes?: string | null;
  favorite_table_or_room?: string | null;
  preferred_order_type?: string | null;
  birthday_month?: number | null;
  birthday_day?: number | null;
  anniversary_month?: number | null;
  anniversary_day?: number | null;
  profile_photo_url?: string | null;
};

export type GuestBusinessRow = {
  id: string;
  name: string;
  slug: string;
  business_type: string;
};

const BASE_SELECT =
  "id, business_id, first_name, phone, email, dashboard_token, dashboard_token_expires_at";

const PROFILE_SELECT =
  "preferred_language, dietary_preferences, allergy_notes, favorite_table_or_room, preferred_order_type, birthday_month, birthday_day, anniversary_month, anniversary_day, profile_photo_url";

export async function resolveGuestByToken(
  // deno-lint-ignore no-explicit-any
  db: any,
  token: string,
): Promise<{ customer: GuestCustomer; business: GuestBusinessRow } | null> {
  const clean = (token ?? "").trim();
  if (!clean) return null;

  const { data: customer, error } = await db
    .from("customers")
    .select(BASE_SELECT)
    .eq("dashboard_token", clean)
    .limit(1)
    .maybeSingle();
  if (error || !customer) return null;

  let expiresAt: Date;
  try {
    expiresAt = new Date(customer.dashboard_token_expires_at);
  } catch {
    return null;
  }
  if (!verifyDashboardToken(clean, customer.id, expiresAt)) return null;

  // Profile extras are additive columns; tolerate pre-migration databases.
  let profileExtras: Record<string, unknown> = {};
  try {
    const { data } = await db
      .from("customers")
      .select(PROFILE_SELECT)
      .eq("id", customer.id)
      .limit(1)
      .maybeSingle();
    if (data) profileExtras = data as Record<string, unknown>;
  } catch {
    profileExtras = {};
  }

  const { data: business } = await db
    .from("businesses")
    .select("id, name, slug, business_type")
    .eq("id", customer.business_id)
    .limit(1)
    .maybeSingle();
  if (!business) return null;

  return {
    customer: { ...(customer as GuestCustomer), ...profileExtras },
    business: business as GuestBusinessRow,
  };
}

export function guestServiceClient() {
  return createServiceRoleClient();
}
