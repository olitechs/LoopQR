// Edge Function: guest-actions
// Write surface for the guest PWA retention screens. Every action is
// authenticated by the guest dashboard token and scoped to that guest's
// business + customer row. Loyalty mutations go through the ledger with
// idempotency keys so points cannot be double-earned or double-spent.

import { z } from "https://esm.sh/zod@3.24.1";
import { resolveGuestByToken } from "../_shared/guest.ts";
import { createServiceRoleClient } from "../_shared/service-role.ts";
import { issueRewardFor } from "../_shared/issue-reward.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// deno-lint-ignore no-explicit-any
type Db = any;

const PHONE_RE = /^\+[1-9][0-9]{6,14}$/;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const profileSchema = z.object({
  firstName: z.string().min(1).max(80).optional(),
  email: z.string().email().max(254).optional().nullable(),
  phone: z.string().regex(PHONE_RE, "Phone must be international format, e.g. +2547XXXXXXXX").optional(),
  preferredLanguage: z.string().max(40).optional().nullable(),
  dietaryPreferences: z.array(z.string().min(1).max(60)).max(30).optional(),
  allergyNotes: z.string().max(500).optional().nullable(),
  favoriteTableOrRoom: z.string().max(80).optional().nullable(),
  preferredOrderType: z.enum(["takeaway", "dine_in", "dine-in", "pickup", "delivery"]).optional().nullable(),
  birthdayMonth: z.number().int().min(1).max(12).optional().nullable(),
  birthdayDay: z.number().int().min(1).max(31).optional().nullable(),
  anniversaryMonth: z.number().int().min(1).max(12).optional().nullable(),
  anniversaryDay: z.number().int().min(1).max(31).optional().nullable(),
});

const actionSchema = z.object({
  token: z.string().min(1).max(300),
  action: z.enum([
    "update_profile",
    "upload_photo",
    "toggle_favorite",
    "claim_offer",
    "redeem_points",
    "create_reservation",
    "cancel_reservation",
    "join_waitlist",
    "create_service_request",
    "create_review",
    "mark_notification_read",
    "update_notification_prefs",
  ]),
  payload: z.record(z.unknown()).optional().default({}),
});

async function notify(
  db: Db,
  businessId: string,
  customerId: string,
  kind: string,
  title: string,
  body: string | null,
  path: string | null,
) {
  try {
    await db.from("guest_notifications").insert({
      business_id: businessId,
      customer_id: customerId,
      kind,
      title,
      body,
      path,
    });
  } catch { /* in-app notification is best-effort */ }
}

async function loyaltyBalance(db: Db, businessId: string, customerId: string): Promise<number> {
  const { data } = await db
    .from("loyalty_transactions")
    .select("delta")
    .eq("business_id", businessId)
    .eq("customer_id", customerId);
  return (data ?? []).reduce((s: number, r: { delta: number }) => s + (r.delta ?? 0), 0);
}

async function voucherCodeForKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const bytes = new Uint8Array(digest);
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "V-";
  for (let i = 0; i < 8; i++) code += alphabet[bytes[i] % alphabet.length];
  return code;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const db = createServiceRoleClient();
  const ip = clientIp(req);
  if (!(await checkRate(db, `guest-action:${await hashKey(ip)}`, 60, 60 * 60_000))) {
    return json({ error: "rate_limited", message: "Too many requests. Please try again shortly." }, 429);
  }

  let parsed: z.infer<typeof actionSchema>;
  try {
    parsed = actionSchema.parse(await req.json());
  } catch {
    return json({ error: "invalid_input", message: "Please check your details and try again." }, 400);
  }

  const resolved = await resolveGuestByToken(db, parsed.token);
  if (!resolved) return json({ error: "invalid_token", message: "This card link has expired." }, 401);
  const { customer, business } = resolved;
  const businessId = business.id;
  const customerId = customer.id;
  const payload = parsed.payload ?? {};

  try {
    switch (parsed.action) {
      case "update_profile": {
        const p = profileSchema.parse(payload);
        const updates: Record<string, unknown> = {};
        if (p.firstName !== undefined) updates.first_name = p.firstName.trim();
        if (p.email !== undefined) updates.email = p.email;
        if (p.phone !== undefined) updates.phone = p.phone;
        if (p.preferredLanguage !== undefined) updates.preferred_language = p.preferredLanguage;
        if (p.dietaryPreferences !== undefined) updates.dietary_preferences = p.dietaryPreferences;
        if (p.allergyNotes !== undefined) updates.allergy_notes = p.allergyNotes;
        if (p.favoriteTableOrRoom !== undefined) updates.favorite_table_or_room = p.favoriteTableOrRoom;
        if (p.preferredOrderType !== undefined) updates.preferred_order_type = p.preferredOrderType;
        if (p.birthdayMonth !== undefined) updates.birthday_month = p.birthdayMonth;
        if (p.birthdayDay !== undefined) updates.birthday_day = p.birthdayDay;
        if (p.anniversaryMonth !== undefined) updates.anniversary_month = p.anniversaryMonth;
        if (p.anniversaryDay !== undefined) updates.anniversary_day = p.anniversaryDay;

        // birthday/anniversary pairs must be set together or both cleared
        const bm = updates.birthday_month ?? customer.birthday_month ?? null;
        const bd = updates.birthday_day ?? customer.birthday_day ?? null;
        if ((bm === null) !== (bd === null)) {
          return json({ error: "invalid_input", message: "Birthday needs both month and day (or neither)." }, 400);
        }
        const am = updates.anniversary_month ?? customer.anniversary_month ?? null;
        const ad = updates.anniversary_day ?? customer.anniversary_day ?? null;
        if ((am === null) !== (ad === null)) {
          return json({ error: "invalid_input", message: "Anniversary needs both month and day (or neither)." }, 400);
        }

        if (updates.phone && updates.phone !== customer.phone) {
          const { data: clash } = await db
            .from("customers")
            .select("id")
            .eq("business_id", businessId)
            .eq("phone", updates.phone)
            .neq("id", customerId)
            .limit(1)
            .maybeSingle();
          if (clash) return json({ error: "phone_taken", message: "That phone number is already registered here." }, 409);
        }

        const { error } = await db.from("customers").update(updates).eq("id", customerId);
        if (error) return json({ error: "update_failed", message: "Couldn't save your profile." }, 500);
        return json({ ok: true });
      }

      case "upload_photo": {
        const dataUrl = String(payload.dataUrl ?? "");
        const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(dataUrl);
        if (!match) return json({ error: "invalid_input", message: "Photo must be a JPG, PNG or WebP image." }, 400);
        const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
        if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) {
          return json({ error: "invalid_input", message: "Photo must be 2 MB or smaller." }, 400);
        }
        const ext = match[1] === "image/png" ? "png" : match[1] === "image/webp" ? "webp" : "jpg";
        const path = `${businessId}/${customerId}/avatar-${Date.now()}.${ext}`;
        const { error } = await db.storage.from("guest-media").upload(path, bytes, {
          contentType: match[1],
          upsert: false,
        });
        if (error) return json({ error: "upload_failed", message: "Couldn't upload your photo." }, 500);
        const { data: pub } = db.storage.from("guest-media").getPublicUrl(path);
        const { error: updErr } = await db
          .from("customers")
          .update({ profile_photo_url: pub.publicUrl })
          .eq("id", customerId);
        if (updErr) return json({ error: "update_failed", message: "Couldn't save your photo." }, 500);
        return json({ ok: true, photoUrl: pub.publicUrl });
      }

      case "toggle_favorite": {
        const itemId = String(payload.itemId ?? "");
        if (!itemId) return json({ error: "invalid_input" }, 400);
        const { data: item } = await db
          .from("catalog_items")
          .select("id, price_cents")
          .eq("business_id", businessId)
          .eq("id", itemId)
          .limit(1)
          .maybeSingle();
        if (!item) return json({ error: "item_not_found", message: "That item is no longer available." }, 404);

        const { data: existing } = await db
          .from("guest_favorites")
          .select("id")
          .eq("business_id", businessId)
          .eq("customer_id", customerId)
          .eq("item_id", itemId)
          .limit(1)
          .maybeSingle();

        if (payload.favorite === false && existing) {
          await db.from("guest_favorites").delete().eq("id", existing.id);
          return json({ ok: true, favorite: false });
        }
        const alerts: Record<string, unknown> = {};
        if (typeof payload.alertRestock === "boolean") alerts.alert_restock = payload.alertRestock;
        if (typeof payload.alertPriceDrop === "boolean") alerts.alert_price_drop = payload.alertPriceDrop;
        if (existing) {
          if (Object.keys(alerts).length > 0) {
            await db.from("guest_favorites").update(alerts).eq("id", existing.id);
          }
          return json({ ok: true, favorite: true });
        }
        const { error } = await db.from("guest_favorites").insert({
          business_id: businessId,
          customer_id: customerId,
          item_id: itemId,
          alert_restock: payload.alertRestock === true,
          alert_price_drop: payload.alertPriceDrop === true,
          price_at_save_cents: typeof item.price_cents === "number" ? item.price_cents : null,
        });
        if (error) return json({ error: "favorite_failed", message: "Couldn't save that favorite." }, 500);
        return json({ ok: true, favorite: true });
      }

      case "claim_offer": {
        const offerId = String(payload.offerId ?? "");
        const { data: offer } = await db
          .from("offers")
          .select("id, title, template_id, points_bonus, active, ends_at")
          .eq("business_id", businessId)
          .eq("id", offerId)
          .limit(1)
          .maybeSingle();
        if (!offer || offer.active !== true) {
          return json({ error: "offer_unavailable", message: "That offer is no longer available." }, 404);
        }
        if (offer.ends_at && new Date(offer.ends_at).getTime() < Date.now()) {
          return json({ error: "offer_expired", message: "That offer has ended." }, 410);
        }
        const { data: claim, error: claimErr } = await db
          .from("offer_claims")
          .insert({ business_id: businessId, customer_id: customerId, offer_id: offerId })
          .select("id")
          .maybeSingle();
        if (claimErr || !claim) {
          // unique violation = already claimed
          return json({ ok: true, alreadyClaimed: true, message: "You've already claimed this offer." });
        }
        let rewardId: string | null = null;
        if (offer.template_id) {
          rewardId = await issueRewardFor(db, businessId, customerId, offer.template_id, customer.first_name);
          if (rewardId) {
            await db.from("offer_claims").update({ reward_id: rewardId }).eq("id", claim.id);
          }
        }
        let pointsAwarded = 0;
        const bonus = typeof offer.points_bonus === "number" ? offer.points_bonus : 0;
        if (bonus > 0) {
          const { data: settings } = await db
            .from("loyalty_settings")
            .select("enabled")
            .eq("business_id", businessId)
            .limit(1)
            .maybeSingle();
          if (settings?.enabled === true) {
            const { error: txErr } = await db.from("loyalty_transactions").insert({
              business_id: businessId,
              customer_id: customerId,
              delta: bonus,
              reason: "offer_claim",
              note: offer.title,
              reference_type: "offer",
              reference_id: offer.id,
              idempotency_key: `offer:${offer.id}`,
            });
            if (!txErr) pointsAwarded = bonus;
          }
        }
        await notify(db, businessId, customerId, "offer", "Offer claimed", offer.title, "/offers");
        return json({ ok: true, alreadyClaimed: false, pointsAwarded, rewardId });
      }

      case "redeem_points": {
        const catalogId = String(payload.catalogId ?? "");
        const idempotencyKey = String(payload.idempotencyKey ?? "");
        if (!catalogId || idempotencyKey.length < 8 || idempotencyKey.length > 120) {
          return json({ error: "invalid_input", message: "Missing redemption details." }, 400);
        }
        const code = await voucherCodeForKey(idempotencyKey);
        const { data: existingVoucher } = await db
          .from("vouchers")
          .select("id, code, title, status")
          .eq("business_id", businessId)
          .eq("code", code)
          .limit(1)
          .maybeSingle();
        if (existingVoucher) {
          return json({ ok: true, alreadyRedeemed: true, voucher: existingVoucher });
        }

        const { data: settings } = await db
          .from("loyalty_settings")
          .select("enabled")
          .eq("business_id", businessId)
          .limit(1)
          .maybeSingle();
        if (settings?.enabled !== true) {
          return json({ error: "loyalty_disabled", message: "Points redemption isn't enabled here yet." }, 403);
        }
        const { data: reward } = await db
          .from("loyalty_reward_catalog")
          .select("id, title, points_cost, template_id, active")
          .eq("business_id", businessId)
          .eq("id", catalogId)
          .limit(1)
          .maybeSingle();
        if (!reward || reward.active !== true) {
          return json({ error: "reward_unavailable", message: "That reward is no longer available." }, 404);
        }
        const cost = reward.points_cost;
        const balance = await loyaltyBalance(db, businessId, customerId);
        if (balance < cost) {
          return json({ error: "insufficient_points", message: "You don't have enough points for that yet.", balance, cost }, 400);
        }
        const { error: txErr } = await db.from("loyalty_transactions").insert({
          business_id: businessId,
          customer_id: customerId,
          delta: -cost,
          reason: "redemption",
          note: reward.title,
          reference_type: "loyalty_reward",
          reference_id: reward.id,
          idempotency_key: idempotencyKey,
        });
        if (txErr) {
          // lost a race against the same idempotency key — return the voucher
          const { data: raced } = await db
            .from("vouchers")
            .select("id, code, title, status")
            .eq("business_id", businessId)
            .eq("code", code)
            .limit(1)
            .maybeSingle();
          if (raced) return json({ ok: true, alreadyRedeemed: true, voucher: raced });
          return json({ error: "redeem_failed", message: "Couldn't redeem those points. Please try again." }, 500);
        }
        let rewardId: string | null = null;
        if (reward.template_id) {
          rewardId = await issueRewardFor(db, businessId, customerId, reward.template_id, customer.first_name);
        }
        const { data: voucher, error: vErr } = await db
          .from("vouchers")
          .insert({
            business_id: businessId,
            customer_id: customerId,
            catalog_id: reward.id,
            reward_id: rewardId,
            code,
            title: reward.title,
            points_cost: cost,
            status: "active",
          })
          .select("id, code, title, status")
          .single();
        if (vErr) return json({ error: "redeem_failed", message: "Couldn't create your voucher. Please contact the team." }, 500);
        await notify(db, businessId, customerId, "points", "Reward redeemed", `${reward.title} · code ${code}`, "/card");
        return json({ ok: true, alreadyRedeemed: false, voucher, balance: balance - cost });
      }

      case "create_reservation": {
        const kind = String(payload.kind ?? "table");
        if (!["table", "room", "spa", "gym", "experience", "hotel_service", "service"].includes(kind)) {
          return json({ error: "invalid_input", message: "Choose what you'd like to book." }, 400);
        }
        const date = payload.date ? String(payload.date) : null;
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return json({ error: "invalid_input", message: "Pick a date for your reservation." }, 400);
        }
        const partySize = payload.partySize != null ? Number(payload.partySize) : null;
        if (partySize != null && (!Number.isInteger(partySize) || partySize < 1 || partySize > 50)) {
          return json({ error: "invalid_input", message: "Party size must be between 1 and 50." }, 400);
        }
        let itemId: string | null = payload.itemId ? String(payload.itemId) : null;
        if (itemId) {
          const { data: item } = await db
            .from("catalog_items")
            .select("id")
            .eq("business_id", businessId)
            .eq("id", itemId)
            .limit(1)
            .maybeSingle();
          if (!item) itemId = null;
        }
        const { data: created, error } = await db
          .from("booking_requests")
          .insert({
            business_id: businessId,
            customer_id: customerId,
            item_id: itemId,
            kind,
            reservation_date: date,
            reservation_time: payload.time ? String(payload.time).slice(0, 100) : null,
            preferred_time: payload.time ? String(payload.time).slice(0, 100) : null,
            party_size: partySize,
            seating_area: payload.seatingArea ? String(payload.seatingArea).slice(0, 120) : null,
            contact_name: customer.first_name,
            contact_phone: customer.phone ?? null,
            note: payload.notes ? String(payload.notes).slice(0, 1000) : null,
            status: "new",
          })
          .select("id")
          .single();
        if (error) return json({ error: "create_failed", message: "Couldn't send your booking. Please try again." }, 500);
        await notify(db, businessId, customerId, "reservation", "Booking requested", "We'll confirm shortly.", "/book");
        return json({ ok: true, id: created.id, status: "new" });
      }

      case "cancel_reservation": {
        const id = String(payload.id ?? "");
        const { data: updated, error } = await db
          .from("booking_requests")
          .update({ status: "cancelled" })
          .eq("business_id", businessId)
          .eq("customer_id", customerId)
          .eq("id", id)
          .in("status", ["new", "contacted", "confirmed"])
          .select("id")
          .maybeSingle();
        if (error || !updated) {
          return json({ error: "cancel_failed", message: "This reservation can't be cancelled online. Please contact the team." }, 409);
        }
        return json({ ok: true });
      }

      case "join_waitlist": {
        const { error } = await db.from("waitlist_entries").insert({
          business_id: businessId,
          customer_id: customerId,
          name: customer.first_name,
          phone: customer.phone ?? null,
          reservation_date: payload.date ? String(payload.date) : null,
          reservation_time: payload.time ? String(payload.time).slice(0, 100) : null,
          party_size: payload.partySize != null ? Number(payload.partySize) : null,
          notes: payload.notes ? String(payload.notes).slice(0, 500) : null,
          status: "waiting",
        });
        if (error) return json({ error: "waitlist_failed", message: "Couldn't join the waitlist." }, 500);
        return json({ ok: true });
      }

      case "create_service_request": {
        const type = String(payload.type ?? "");
        if (!["wake_up", "housekeeping", "concierge", "late_checkout", "room_service", "maintenance", "other"].includes(type)) {
          return json({ error: "invalid_input", message: "Choose a request type." }, 400);
        }
        const { data: created, error } = await db
          .from("service_requests")
          .insert({
            business_id: businessId,
            customer_id: customerId,
            type,
            room_number: payload.roomNumber ? String(payload.roomNumber).slice(0, 40) : customer.favorite_table_or_room ?? null,
            note: payload.notes ? String(payload.notes).slice(0, 1000) : null,
            status: "new",
          })
          .select("id")
          .single();
        if (error) return json({ error: "request_failed", message: "Couldn't send your request." }, 500);
        return json({ ok: true, id: created.id });
      }

      case "create_review": {
        const rating = Number(payload.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          return json({ error: "invalid_input", message: "Please choose a star rating." }, 400);
        }
        let itemId: string | null = payload.itemId ? String(payload.itemId) : null;
        if (itemId) {
          const { data: item } = await db
            .from("catalog_items")
            .select("id")
            .eq("business_id", businessId)
            .eq("id", itemId)
            .limit(1)
            .maybeSingle();
          if (!item) itemId = null;
        }
        const photos = Array.isArray(payload.photos)
          ? (payload.photos as unknown[]).filter((p): p is string => typeof p === "string").slice(0, 4)
          : [];
        const { data: created, error } = await db
          .from("guest_reviews")
          .insert({
            business_id: businessId,
            customer_id: customerId,
            item_id: itemId,
            order_id: payload.orderId ? String(payload.orderId) : null,
            rating,
            comment: payload.comment ? String(payload.comment).slice(0, 2000) : null,
            photos,
            status: "published",
          })
          .select("id")
          .single();
        if (error) return json({ error: "review_failed", message: "Couldn't post your review." }, 500);

        let pointsAwarded = 0;
        const { data: settings } = await db
          .from("loyalty_settings")
          .select("enabled, review_points")
          .eq("business_id", businessId)
          .limit(1)
          .maybeSingle();
        const reviewPoints = typeof settings?.review_points === "number" ? settings.review_points : 0;
        if (settings?.enabled === true && reviewPoints > 0) {
          const { error: txErr } = await db.from("loyalty_transactions").insert({
            business_id: businessId,
            customer_id: customerId,
            delta: reviewPoints,
            reason: "review",
            note: "Review thank-you",
            reference_type: "guest_review",
            reference_id: created.id,
            idempotency_key: `review:${created.id}`,
          });
          if (!txErr) pointsAwarded = reviewPoints;
        }
        return json({ ok: true, id: created.id, pointsAwarded });
      }

      case "mark_notification_read": {
        let q = db
          .from("guest_notifications")
          .update({ read_at: new Date().toISOString() })
          .eq("business_id", businessId)
          .eq("customer_id", customerId)
          .is("read_at", null);
        if (payload.id) q = q.eq("id", String(payload.id));
        const { error } = await q;
        if (error) return json({ error: "update_failed" }, 500);
        return json({ ok: true });
      }

      case "update_notification_prefs": {
        const row = {
          business_id: businessId,
          customer_id: customerId,
          order_updates: payload.orderUpdates !== false,
          offers: payload.offers !== false,
          reservation_reminders: payload.reservationReminders !== false,
          points_activity: payload.pointsActivity !== false,
          review_replies: payload.reviewReplies !== false,
          updated_at: new Date().toISOString(),
        };
        const { error } = await db
          .from("notification_preferences")
          .upsert(row, { onConflict: "business_id,customer_id" });
        if (error) return json({ error: "update_failed", message: "Couldn't save your preferences." }, 500);
        return json({ ok: true });
      }

      default:
        return json({ error: "unknown_action" }, 400);
    }
  } catch (caught) {
    if (caught instanceof z.ZodError) {
      return json({ error: "invalid_input", message: "Please check your details and try again." }, 400);
    }
    return json({ error: "action_failed", message: "Something went wrong. Please try again." }, 500);
  }
});

async function checkRate(
  // deno-lint-ignore no-explicit-any
  db: any,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  try {
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count } = await db.from("function_rate_attempts").select("*", { count: "exact", head: true }).eq("scope", scope).gte("created_at", since);
    if (typeof count === "number" && count >= limit) return false;
    await db.from("function_rate_attempts").insert({ scope, key_hash: scope, success: true, created_at: new Date().toISOString() });
  } catch {
    return true;
  }
  return true;
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "unknown";
}

async function hashKey(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
