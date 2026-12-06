import { supabase } from "@/lib/supabase";

function db() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
}

export type LoyaltySettingsRow = {
  business_id: string;
  enabled: boolean;
  cents_per_point: number;
  review_points: number;
  birthday_points: number;
  tiers: Array<{ name: string; min_lifetime_points: number }>;
};

export type RewardCatalogRow = {
  id: string;
  business_id: string;
  title: string;
  description: string | null;
  points_cost: number;
  template_id: string | null;
  sort_order: number;
  active: boolean;
};

export type OfferRow = {
  id: string;
  business_id: string;
  kind: string;
  title: string;
  description: string | null;
  template_id: string | null;
  points_bonus: number;
  starts_at: string | null;
  ends_at: string | null;
  active: boolean;
  sort_order: number;
};

export type BookingRow = {
  id: string;
  kind: string | null;
  status: string;
  reservation_date: string | null;
  reservation_time: string | null;
  party_size: number | null;
  seating_area: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  note: string | null;
  created_at: string;
};

export type WaitlistRow = {
  id: string;
  name: string;
  phone: string | null;
  reservation_date: string | null;
  reservation_time: string | null;
  party_size: number | null;
  status: string;
  notes: string | null;
  created_at: string;
};

export type ServiceRequestRow = {
  id: string;
  type: string;
  room_number: string | null;
  note: string | null;
  status: string;
  created_at: string;
};

export type GuestReviewRow = {
  id: string;
  item_id: string | null;
  rating: number;
  comment: string | null;
  management_response: string | null;
  status: string;
  created_at: string;
  customers: { first_name: string } | { first_name: string }[] | null;
};

export type VoucherRow = {
  id: string;
  code: string;
  title: string;
  points_cost: number;
  status: string;
  created_at: string;
};

export type LoyaltyTransactionRow = {
  id: string;
  customer_id: string;
  delta: number;
  reason: string;
  note: string | null;
  created_at: string;
};

async function selectRows<T>(table: string, columns: string, businessId: string): Promise<T[]> {
  const { data, error } = await db()
    .from(table)
    .select(columns)
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export async function getLoyaltySettings(businessId: string): Promise<LoyaltySettingsRow | null> {
  const { data, error } = await db()
    .from("loyalty_settings")
    .select("*")
    .eq("business_id", businessId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as LoyaltySettingsRow | null) ?? null;
}

export async function upsertLoyaltySettings(
  businessId: string,
  input: Omit<LoyaltySettingsRow, "business_id">,
): Promise<void> {
  const { error } = await db()
    .from("loyalty_settings")
    .upsert({ business_id: businessId, ...input }, { onConflict: "business_id" });
  if (error) throw new Error(error.message);
}

export function listRewardCatalog(businessId: string) {
  return selectRows<RewardCatalogRow>("loyalty_reward_catalog", "*", businessId);
}

export async function createRewardCatalog(input: {
  businessId: string;
  title: string;
  description: string | null;
  pointsCost: number;
  templateId: string | null;
}): Promise<void> {
  const { error } = await db().from("loyalty_reward_catalog").insert({
    business_id: input.businessId,
    title: input.title,
    description: input.description,
    points_cost: input.pointsCost,
    template_id: input.templateId,
  });
  if (error) throw new Error(error.message);
}

export async function setRewardCatalogActive(id: string, active: boolean): Promise<void> {
  const { error } = await db().from("loyalty_reward_catalog").update({ active }).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listOffers(businessId: string) {
  return selectRows<OfferRow>("offers", "*", businessId);
}

export async function createOffer(input: {
  businessId: string;
  kind: string;
  title: string;
  description: string | null;
  pointsBonus: number;
  endsAt: string | null;
  templateId: string | null;
}): Promise<void> {
  const { error } = await db().from("offers").insert({
    business_id: input.businessId,
    kind: input.kind,
    title: input.title,
    description: input.description,
    points_bonus: input.pointsBonus,
    ends_at: input.endsAt,
    template_id: input.templateId,
    active: true,
  });
  if (error) throw new Error(error.message);
}

export async function setOfferActive(id: string, active: boolean): Promise<void> {
  const { error } = await db().from("offers").update({ active }).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listBookings(businessId: string) {
  return selectRows<BookingRow>("booking_requests", "*", businessId);
}

export async function updateBookingStatus(id: string, status: string): Promise<void> {
  const { error } = await db().from("booking_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listWaitlist(businessId: string) {
  return selectRows<WaitlistRow>("waitlist_entries", "*", businessId);
}

export async function updateWaitlistStatus(id: string, status: string): Promise<void> {
  const { error } = await db().from("waitlist_entries").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listServiceRequests(businessId: string) {
  return selectRows<ServiceRequestRow>("service_requests", "*", businessId);
}

export async function updateServiceRequestStatus(id: string, status: string): Promise<void> {
  const { error } = await db().from("service_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listGuestReviews(businessId: string) {
  return selectRows<GuestReviewRow>(
    "guest_reviews",
    "id, item_id, rating, comment, management_response, status, created_at, customers(first_name)",
    businessId,
  );
}

export async function updateGuestReview(
  id: string,
  patch: { status?: string; management_response?: string | null },
): Promise<void> {
  const { error } = await db().from("guest_reviews").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listVouchers(businessId: string) {
  return selectRows<VoucherRow>("vouchers", "*", businessId);
}

export async function updateVoucherStatus(id: string, status: string): Promise<void> {
  const patch: Record<string, unknown> = { status };
  if (status === "redeemed") patch.redeemed_at = new Date().toISOString();
  const { error } = await db().from("vouchers").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

export function listLoyaltyTransactions(businessId: string) {
  return selectRows<LoyaltyTransactionRow>("loyalty_transactions", "*", businessId);
}
