// Edge Function: get-guest-engagement
// One read bundle for the guest PWA retention screens: profile, loyalty
// wallet, favorites, order history/tracking, bookings, offers,
// notifications, reviews. Token-authenticated (dashboard token), service
// role inside. Sections degrade to empty defaults if the retention
// migration has not been applied yet.

import { resolveGuestByToken } from "../_shared/guest.ts";
import { createServiceRoleClient } from "../_shared/service-role.ts";
import { pointsForSpend, tierStanding } from "../_shared/loyalty.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const TERMINAL_ORDER_STATUSES = new Set(["done", "collected", "cancelled"]);

// deno-lint-ignore no-explicit-any
type Db = any;

async function safe<T>(fallback: T, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = new URL(req.url);
  let token = url.searchParams.get("token")?.trim() ?? "";
  if (!token && req.method === "POST") {
    try {
      const body = await req.json();
      token = String(body?.token ?? "").trim();
    } catch { /* ignore */ }
  }
  if (!token) return json({ error: "missing_token", message: "Missing card token." }, 400);

  const db = createServiceRoleClient();
  const resolved = await resolveGuestByToken(db, token);
  if (!resolved) return json({ error: "invalid_token", message: "This card link has expired." }, 401);
  const { customer, business } = resolved;
  const businessId = business.id;
  const customerId = customer.id;

  const profile = {
    firstName: customer.first_name,
    email: customer.email ?? null,
    phone: customer.phone ?? null,
    preferredLanguage: customer.preferred_language ?? null,
    dietaryPreferences: Array.isArray(customer.dietary_preferences) ? customer.dietary_preferences : [],
    allergyNotes: customer.allergy_notes ?? null,
    favoriteTableOrRoom: customer.favorite_table_or_room ?? null,
    preferredOrderType: customer.preferred_order_type ?? null,
    birthdayMonth: customer.birthday_month ?? null,
    birthdayDay: customer.birthday_day ?? null,
    anniversaryMonth: customer.anniversary_month ?? null,
    anniversaryDay: customer.anniversary_day ?? null,
    photoUrl: customer.profile_photo_url ?? null,
  };

  // ---- loyalty -----------------------------------------------------------
  const loyaltySettings = await safe<Record<string, unknown> | null>(null, async () => {
    const { data } = await db.from("loyalty_settings").select("*").eq("business_id", businessId).limit(1).maybeSingle();
    return data ?? null;
  });
  const loyaltyEnabled = loyaltySettings?.enabled === true;
  const centsPerPoint = typeof loyaltySettings?.cents_per_point === "number" ? loyaltySettings.cents_per_point : 100;

  const txRows = loyaltyEnabled
    ? await safe<unknown[]>([], async () => {
        const { data } = await db
          .from("loyalty_transactions")
          .select("id, delta, reason, note, created_at")
          .eq("business_id", businessId)
          .eq("customer_id", customerId)
          .order("created_at", { ascending: false })
          .limit(50);
        return data ?? [];
      })
    : [];
  const balance = (txRows as Array<{ delta: number }>).reduce((sum, t) => sum + (t.delta ?? 0), 0);
  // Lifetime points = sum of positive deltas (tier basis, unaffected by spends).
  const lifetime = (txRows as Array<{ delta: number }>).filter((t) => t.delta > 0).reduce((s, t) => s + t.delta, 0);
  const standing = tierStanding(lifetime, loyaltySettings?.tiers);

  const rewardCatalog = loyaltyEnabled
    ? await safe<unknown[]>([], async () => {
        const { data } = await db
          .from("loyalty_reward_catalog")
          .select("id, title, description, points_cost")
          .eq("business_id", businessId)
          .eq("active", true)
          .order("sort_order", { ascending: true })
          .limit(20);
        return data ?? [];
      })
    : [];

  const vouchers = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("vouchers")
      .select("id, code, title, points_cost, status, expires_at, created_at")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(20);
    return data ?? [];
  });

  // ---- favorites ---------------------------------------------------------
  const favorites = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("guest_favorites")
      .select("item_id, alert_restock, alert_price_drop, price_at_save_cents")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .limit(200);
    return data ?? [];
  });

  // ---- orders (history + tracking) ---------------------------------------
  const orderRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("order_requests")
      .select("id, status, order_type, subtotal_cents, currency, items, note, created_at")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(15);
    return data ?? [];
  });
  const orders = (orderRows as Array<Record<string, unknown>>).map((o) => ({
    id: o.id,
    status: o.status,
    orderType: o.order_type ?? null,
    totalCents: typeof o.subtotal_cents === "number" ? o.subtotal_cents : null,
    currency: o.currency ?? "USD",
    items: Array.isArray(o.items) ? o.items : [],
    note: o.note ?? null,
    createdAt: o.created_at ?? null,
  }));
  const activeOrder = orders.find((o) => !TERMINAL_ORDER_STATUSES.has(String(o.status))) ?? null;
  const orderFrequency: Record<string, number> = {};
  for (const order of orders) {
    for (const line of order.items as Array<{ item_id?: string }>) {
      if (line?.item_id) orderFrequency[line.item_id] = (orderFrequency[line.item_id] ?? 0) + 1;
    }
  }

  // ---- bookings ------------------------------------------------------------
  const bookingRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("booking_requests")
      .select("id, kind, status, reservation_date, reservation_time, party_size, seating_area, note, item_id, preferred_time, created_at")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(10);
    return data ?? [];
  });
  const bookings = (bookingRows as Array<Record<string, unknown>>).map((b) => ({
    id: b.id,
    kind: b.kind ?? "table",
    status: b.status,
    date: b.reservation_date ?? null,
    time: b.reservation_time ?? b.preferred_time ?? null,
    partySize: b.party_size ?? null,
    seatingArea: b.seating_area ?? null,
    notes: b.note ?? null,
    itemId: b.item_id ?? null,
    createdAt: b.created_at ?? null,
  }));

  // ---- offers ---------------------------------------------------------------
  const nowIso = new Date().toISOString();
  const offerRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("offers")
      .select("id, kind, title, description, points_bonus, ends_at, starts_at")
      .eq("business_id", businessId)
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .limit(20);
    return data ?? [];
  });
  const claims = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("offer_claims")
      .select("offer_id")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .limit(100);
    return data ?? [];
  });
  const claimedIds = new Set((claims as Array<{ offer_id: string }>).map((c) => c.offer_id));
  const offers = (offerRows as Array<Record<string, unknown>>)
    .filter((o) => {
      const starts = typeof o.starts_at === "string" ? o.starts_at : null;
      const ends = typeof o.ends_at === "string" ? o.ends_at : null;
      if (starts && starts > nowIso) return false;
      if (ends && ends < nowIso) return false;
      return true;
    })
    .map((o) => ({
      id: o.id,
      kind: o.kind,
      title: o.title,
      description: o.description ?? null,
      pointsBonus: typeof o.points_bonus === "number" ? o.points_bonus : 0,
      endsAt: o.ends_at ?? null,
      claimed: claimedIds.has(String(o.id)),
    }));

  // ---- notifications ---------------------------------------------------------
  const notificationRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("guest_notifications")
      .select("id, kind, title, body, path, read_at, created_at")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(20);
    return data ?? [];
  });
  const notifications = (notificationRows as Array<Record<string, unknown>>).map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body ?? null,
    path: n.path ?? null,
    read: n.read_at != null,
    createdAt: n.created_at ?? null,
  }));
  const unreadCount = notifications.filter((n) => !n.read).length;

  const prefsRow = await safe<Record<string, unknown> | null>(null, async () => {
    const { data } = await db
      .from("notification_preferences")
      .select("*")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .limit(1)
      .maybeSingle();
    return data ?? null;
  });
  const notificationPrefs = {
    orderUpdates: prefsRow?.order_updates !== false,
    offers: prefsRow?.offers !== false,
    reservationReminders: prefsRow?.reservation_reminders !== false,
    pointsActivity: prefsRow?.points_activity !== false,
    reviewReplies: prefsRow?.review_replies !== false,
  };

  // ---- reviews -----------------------------------------------------------------
  const myReviewRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("guest_reviews")
      .select("id, item_id, order_id, rating, comment, management_response, created_at")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(10);
    return data ?? [];
  });
  const recentReviewRows = await safe<unknown[]>([], async () => {
    const { data } = await db
      .from("guest_reviews")
      .select("id, item_id, rating, comment, management_response, created_at, customers(first_name)")
      .eq("business_id", businessId)
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(5);
    return data ?? [];
  });
  const flattenName = (raw: unknown): string => {
    const row = Array.isArray(raw) ? raw[0] : raw;
    const name = (row as { first_name?: string } | null)?.first_name;
    return name ? `${name}` : "Guest";
  };
  const recentReviews = (recentReviewRows as Array<Record<string, unknown>>).map((r) => ({
    id: r.id,
    itemId: r.item_id ?? null,
    rating: r.rating,
    comment: r.comment ?? null,
    managementResponse: r.management_response ?? null,
    authorFirstName: flattenName(r.customers),
    createdAt: r.created_at ?? null,
  }));

  return json({
    profile,
    businessType: business.business_type,
    loyalty: {
      enabled: loyaltyEnabled,
      centsPerPoint,
      balance,
      lifetimePoints: lifetime,
      tier: standing.tier.name,
      nextTier: standing.nextTier?.name ?? null,
      progress: standing.progress,
      pointsToNextTier: standing.pointsToNextTier,
      history: (txRows as Array<Record<string, unknown>>).map((t) => ({
        id: t.id,
        delta: t.delta,
        reason: t.reason,
        note: t.note ?? null,
        createdAt: t.created_at ?? null,
      })),
      rewardCatalog: (rewardCatalog as Array<Record<string, unknown>>).map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description ?? null,
        pointsCost: r.points_cost,
      })),
      vouchers: (vouchers as Array<Record<string, unknown>>).map((v) => ({
        id: v.id,
        code: v.code,
        title: v.title,
        pointsCost: v.points_cost ?? 0,
        status: v.status,
        expiresAt: v.expires_at ?? null,
        createdAt: v.created_at ?? null,
      })),
    },
    favorites: (favorites as Array<Record<string, unknown>>).map((f) => ({
      itemId: f.item_id,
      alertRestock: f.alert_restock === true,
      alertPriceDrop: f.alert_price_drop === true,
      priceAtSaveCents: typeof f.price_at_save_cents === "number" ? f.price_at_save_cents : null,
    })),
    orders,
    activeOrder,
    orderFrequency,
    bookings,
    offers,
    notifications,
    unreadCount,
    notificationPrefs,
    myReviews: (myReviewRows as Array<Record<string, unknown>>).map((r) => ({
      id: r.id,
      itemId: r.item_id ?? null,
      orderId: r.order_id ?? null,
      rating: r.rating,
      comment: r.comment ?? null,
      managementResponse: r.management_response ?? null,
      createdAt: r.created_at ?? null,
    })),
    recentReviews,
    pointsPreview: pointsForSpend(0, centsPerPoint),
  });
});
