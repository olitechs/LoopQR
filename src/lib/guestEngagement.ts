import { GuestApiError, type GuestOrderLine } from "@/lib/guest";

export type GuestProfile = {
  firstName: string;
  email: string | null;
  phone: string | null;
  preferredLanguage: string | null;
  dietaryPreferences: string[];
  allergyNotes: string | null;
  favoriteTableOrRoom: string | null;
  preferredOrderType: string | null;
  birthdayMonth: number | null;
  birthdayDay: number | null;
  anniversaryMonth: number | null;
  anniversaryDay: number | null;
  photoUrl: string | null;
};

export type GuestLoyaltyHistoryItem = {
  id: string;
  delta: number;
  reason: string;
  note: string | null;
  createdAt: string | null;
};

export type GuestRewardCatalogItem = {
  id: string;
  title: string;
  description: string | null;
  pointsCost: number;
};

export type GuestVoucher = {
  id: string;
  code: string;
  title: string;
  pointsCost: number;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
};

export type GuestFavorite = {
  itemId: string;
  alertRestock: boolean;
  alertPriceDrop: boolean;
  priceAtSaveCents: number | null;
};

export type GuestTrackedOrder = {
  id: string;
  status: string;
  orderType: string | null;
  totalCents: number | null;
  currency: string;
  items: GuestOrderLine[];
  note: string | null;
  createdAt: string | null;
};

export type GuestBooking = {
  id: string;
  kind: string;
  status: string;
  date: string | null;
  time: string | null;
  partySize: number | null;
  seatingArea: string | null;
  notes: string | null;
  itemId: string | null;
  createdAt: string | null;
};

export type GuestOffer = {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  pointsBonus: number;
  endsAt: string | null;
  claimed: boolean;
};

export type GuestNotification = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  path: string | null;
  read: boolean;
  createdAt: string | null;
};

export type GuestNotificationPrefs = {
  orderUpdates: boolean;
  offers: boolean;
  reservationReminders: boolean;
  pointsActivity: boolean;
  reviewReplies: boolean;
};

export type GuestReview = {
  id: string;
  itemId: string | null;
  orderId?: string | null;
  rating: number;
  comment: string | null;
  managementResponse: string | null;
  authorFirstName?: string;
  createdAt: string | null;
};

export type GuestEngagement = {
  profile: GuestProfile;
  businessType: string;
  loyalty: {
    enabled: boolean;
    centsPerPoint: number;
    balance: number;
    lifetimePoints: number;
    tier: string;
    nextTier: string | null;
    progress: number;
    pointsToNextTier: number | null;
    history: GuestLoyaltyHistoryItem[];
    rewardCatalog: GuestRewardCatalogItem[];
    vouchers: GuestVoucher[];
  };
  favorites: GuestFavorite[];
  orders: GuestTrackedOrder[];
  activeOrder: GuestTrackedOrder | null;
  orderFrequency: Record<string, number>;
  bookings: GuestBooking[];
  offers: GuestOffer[];
  notifications: GuestNotification[];
  unreadCount: number;
  notificationPrefs: GuestNotificationPrefs;
  myReviews: GuestReview[];
  recentReviews: GuestReview[];
};

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

function functionUrl(name: string): string {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new GuestApiError("This page isn't connected yet.", 0, "not_configured");
  }
  return `${SUPABASE_URL}/functions/v1/${name}`;
}

function headers(): HeadersInit {
  return {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
}

async function readError(response: Response, fallback: string): Promise<GuestApiError> {
  let message = fallback;
  let code: string | undefined;
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    message = body.message ?? body.error ?? fallback;
    code = body.error;
  } catch {
    // keep fallback
  }
  return new GuestApiError(message, response.status, code);
}

export async function fetchGuestEngagement(
  token: string,
  signal?: AbortSignal,
): Promise<GuestEngagement> {
  const response = await fetch(
    `${functionUrl("get-guest-engagement")}?token=${encodeURIComponent(token)}`,
    { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }, signal },
  );
  if (!response.ok) throw await readError(response, "Couldn't load your profile extras.");
  return (await response.json()) as GuestEngagement;
}

export type GuestActionResult = {
  ok?: boolean;
  message?: string;
  alreadyClaimed?: boolean;
  alreadyRedeemed?: boolean;
  pointsAwarded?: number;
  favorite?: boolean;
  voucher?: GuestVoucher;
  balance?: number;
  photoUrl?: string;
  id?: string;
  [key: string]: unknown;
};

export async function postGuestAction(
  token: string,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<GuestActionResult> {
  const response = await fetch(functionUrl("guest-actions"), {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ token, action, payload }),
  });
  if (!response.ok) throw await readError(response, "That didn't go through. Please try again.");
  return (await response.json()) as GuestActionResult;
}

/** Map a tracked order's lines back into cart lines for Reorder / Buy again. */
export function trackedOrderToCartLines(order: GuestTrackedOrder): GuestOrderLine[] {
  return order.items
    .filter((line) => line.item_id)
    .map((line) => ({
      item_id: line.item_id,
      name: line.name,
      qty: Math.max(1, Math.min(99, line.qty || 1)),
      price_cents: line.price_cents ?? null,
      currency: line.currency || order.currency || "USD",
    }));
}

export const ORDER_STATUS_STEPS = [
  { id: "received", label: "Received" },
  { id: "accepted", label: "Accepted" },
  { id: "preparing", label: "Preparing" },
  { id: "ready", label: "Ready" },
  { id: "done", label: "Completed" },
] as const;

export function normalizeOrderStatus(status: string): string {
  switch (status) {
    case "new":
    case "pending":
      return "received";
    case "acknowledged":
    case "confirmed":
      return "accepted";
    case "ready":
      return "ready";
    case "collected":
    case "done":
      return "done";
    case "cancelled":
      return "cancelled";
    default:
      return "received";
  }
}

/** Prep estimate from item durations (minutes), presentational only. */
export function estimatePrepMinutes(
  order: GuestTrackedOrder,
  durationsByItemId: Record<string, number | null>,
): number | null {
  let total = 0;
  let known = false;
  for (const line of order.items) {
    const d = durationsByItemId[line.item_id];
    if (typeof d === "number" && d > 0) {
      known = true;
      total = Math.max(total, d);
    }
  }
  return known ? total : null;
}
