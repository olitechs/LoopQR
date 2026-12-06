# Guest Retention & Engagement — Implementation Summary

Builds on the existing LoopQR guest PWA (`/me/:token`, token-authenticated
per business). No existing routes, auth, RLS, or edge functions were removed;
new guest data is only reachable through token-authenticated Edge Functions
(service role), and member-facing tables follow the existing
`is_business_member(business_id)` RLS pattern.

## Features completed (in priority order)

1. **Profile, favorites, history, reorder**
   - Profile screen (`/me/:token/profile`): name, email, phone, language,
     dietary preferences, allergy notes, favorite table/room, preferred
     order type, birthday/anniversary, photo upload (≤2 MB, `guest-media`
     bucket), plus notification preferences.
   - Favorites: heart on menu items + Favorites & alerts section on My card
     with restock / price-drop alert toggles and price-at-save tracking.
   - Recent orders on Home with **Reorder** (restaurant) / **Buy again**
     (boutique), plus a "Your usual order" quick-add on the empty Order screen.
2. **Loyalty wallet, tiers, vouchers, offers**
   - Append-only `loyalty_transactions` ledger with idempotency keys
     (order earn in `submit-order-request`, review earn, offer claim bonus,
     redemption spend). Balance = ledger sum; tiers from lifetime earned.
   - Wallet on My card + summary on Home: balance, tier, progress to next
     tier, history, reward catalog redemption → voucher code (deterministic
     from the idempotency key) and optional reward-template issuance.
   - Offers center (`/me/:token/offers`) with once-per-guest claims.
3. **Reservations, waitlist, notifications**
   - Book screen (`/me/:token/book`): table/room/spa/gym/experience/service
     requests with date, time, party size, seating area, notes; guest can
     cancel pending bookings; waitlist join.
   - DB triggers on `order_requests` / `booking_requests` status changes
     create in-app notifications respecting `notification_preferences`.
   - Notifications inbox (`/me/:token/notifications`) with unread badge in
     the brand header.
4. **Live order tracking** — Home shows an active-order card (status steps,
   item summary, prep estimate from remaining item durations) and polls the
   engagement bundle every 20s while an order is active.
5. **Recommendations** — pure scoring (`src/lib/guestRecommendations.ts`)
   over order frequency, favorites, dietary preferences, featured/popular
   tags, new arrivals and time of day, with labels ("Your usual order",
   "You may like", "Popular tonight", "New at this venue", …). Menu rows
   show "Your usual order" / "Matches your preferences" badges.
6. **Reviews** — guests rate recent orders from Home (stars + comment);
   reviews appear on Home with management responses, are moderated from
   Dashboard → Engagement, and earn review points when the venue enables it.
7. **Boutique** — same catalog powers products: wishlist = favorites,
   restock/price-drop alerts, low-stock labels, variant display
   (`catalog_items.variants`), stock column, "Buy again" reorder.
8. **Hotel services** — Book screen service-request card (wake-up,
   housekeeping, concierge, late checkout, room service) routed to
   Dashboard → Engagement → "Waitlist & services". Hidden for boutiques.
9. **Cross-sell** — post-order receipt suggests booking the next visit and
   adding a recommended item; Home surfaces upcoming booking, offers and
   recommendations contextually.

Admin configuration lives at **Dashboard → Engagement**: loyalty rules
(earn rate, review/birthday points, tiers), points-reward catalog, offers
CRUD, reservation/waitlist/service-request status management, review
responses/moderation, voucher redemption, points activity feed.

## Database changes

Migration `supabase/migrations/20261222000000_retention_engagement.sql`
(additive, idempotent):

- `customers`: preferred_language, dietary_preferences[], allergy_notes,
  favorite_table_or_room, preferred_order_type, anniversary month/day,
  profile_photo_url.
- `catalog_items`: stock_quantity, variants jsonb.
- New: `loyalty_settings`, `loyalty_transactions` (partial unique
  idempotency index), `loyalty_reward_catalog`, `vouchers`, `offers`,
  `offer_claims` (unique per guest+offer), `guest_favorites`,
  `waitlist_entries`, `service_requests`, `guest_reviews`,
  `guest_notifications`, `notification_preferences`.
- `booking_requests`: kind/date/time/party_size/seating_area + extended
  status check (cancelled/completed/waitlisted).
- Status-change triggers → `guest_notifications`; `guest-media` storage
  bucket; member RLS policies; seed loyalty settings + welcome offer +
  starter points reward per business.

## API endpoints added

- `GET get-guest-engagement?token=` — profile, loyalty summary/history/
  catalog/vouchers, favorites, orders + active order + frequency,
  bookings, offers, notifications/prefs, my/recent reviews.
- `POST guest-actions` `{token, action, payload}` — `update_profile`,
  `upload_photo`, `toggle_favorite`, `claim_offer`, `redeem_points`,
  `create_reservation`, `cancel_reservation`, `join_waitlist`,
  `create_service_request`, `create_review`, `mark_notification_read`,
  `update_notification_prefs`. All zod-validated, rate-limited, token-scoped.
- Modified: `submit-order-request` (points award + `points_awarded`),
  `submit-booking-request` (resolves customer from token),
  `public-catalog` (stock_quantity, variants).
- Shared: `_shared/guest.ts` (token resolution), `_shared/loyalty.ts`
  (points/tier math).

## How to test

```bash
npm run check   # tsc + vite/PWA build, edge parse, POS tests, retention tests
npm run test:retention
```

Manual (after deploy, below): open a guest card link → Home shows loyalty
summary/active order/recommendations; heart a menu item → My card →
Favorites; place an order → points awarded pill + balance grows; claim the
seeded welcome offer → +10 pts; Book tab → reserve + cancel; Dashboard →
Engagement to confirm/modify and reply to reviews.

## Deploy steps (pending credentials — see repo access)

1. Apply migration `20261222000000_retention_engagement.sql`
   (Supabase SQL editor or `supabase db push` with an access token).
2. Deploy functions: `get-guest-engagement`, `guest-actions`,
   `submit-order-request`, `submit-booking-request`, `public-catalog`.
3. Set secrets `SITE_URL=https://loopqrs.vercel.app` (and
   `ANTHROPIC_API_KEY` when available, from the earlier PWA work).
4. Ensure Vercel deploys `main` (PWA frontend was still stale at last check).

## Known limitations / next steps

- **In-app notifications only.** No Web Push/SMS provider is wired for guest
  notifications (the mock MessagingProvider and automations queue remain
  for SMS/email). Add a Web Push subscriber table + VAPID keys next;
  `guest_notifications` is the inbox such a worker would fan out from.
- **Order status granularity**: the DB has no "preparing" status, so the
  tracker shows Received → Accepted → Ready → Completed. Add `preparing`
  to the status check + dashboard actions when the kitchen workflow needs it.
- **Birthday points** are configurable but not yet awarded (needs a
  scheduled job; the existing `before_birthday` automation sends messages).
  **Points expiry** likewise needs a scheduled sweep writing `expiry` rows.
- **No payment/split-bill/tips/scheduled orders** — the platform has no
  checkout or payment gateway today; the order flow remains request +
  WhatsApp handoff, with a global notes field (no per-item customization UI;
  variants are display-only).
- **Review photos/helpful votes** are stored/queryable via API but the
  upload UI and helpful-vote buttons are not built yet.
- **Offline**: the PWA caches the app shell and menu media; engagement
  screens show retry/error states when the network or functions are down,
  but actions queue nothing locally.
- Dark mode is not supported by the existing guest design system yet.
