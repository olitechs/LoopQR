# LoopQR

Multi-tenant QR-to-repeat-customer app. The repository currently contains **Phase 1** (public landing pages + QR tools), **Phase 2** (customer capture form + protected `customers` table), **Phase 3** (digital reward cards, public reward page, and staff redemption), **Phase 4** (consent-aware messaging queue and automations), **Phase 5** (post-visit reviews and low-rating owner alerts), and **Phase 6** (Supabase Auth, member-only `/dashboard`, platform-wide RLS, server-side metrics, sound/haptics, and UI/UX cleanup).

Messaging is **mock-only** in Phases 4–5. The queue, consent checks, quiet hours, and owner alerts run end to end, but the provider writes to the function logs instead of sending real SMS or email. **Phase 6** replaces the mock provider and temporary admin token with real providers and authentication.

## Routes

- `/b/:slug` — public, branded customer landing page. Optional `?q=<qr_code>` links a scan to its QR label.
- `/r/:code` — public reward page. Shows the customer's gift card, `noindex`, and a friendly not-found state.
- `/staff/redeem/:slug` — staff-only redemption flow (PIN → scan/enter code → confirm → redeem).
- `/feedback/:token` — public post-visit review flow. One question per screen, private low-rating form, and optional public review links.
- /login - Supabase Auth (email + password, plus magic-link sign-in link).
- /dashboard/* - member-only owner dashboard. Tabs: Overview, Customers, Rewards, Messages, Reviews, QR codes, Settings. Business switcher for multi-business owners; platform admins see all businesses. /admin/* no longer exists.
- `/privacy` — short privacy page linked from the landing footer.
- `/terms` — placeholder terms page linked from the consent checkbox.
- `/` redirects to `/dashboard`.

## 1. Install

```bash
npm install
```

## 2. Create the database

In your Supabase project, open **SQL Editor** and run these migrations in order:

```text
supabase/migrations/20261203000000_phase1_init.sql
supabase/migrations/20261204000000_phase2_customers.sql
supabase/migrations/20261205000000_phase3_rewards.sql
supabase/migrations/20261206000000_phase4_messaging.sql
supabase/migrations/20261207000000_phase4_test_mode.sql
supabase/migrations/20261208000000_phase4_automation_cadence.sql
supabase/migrations/20261209000000_restrict_rls_helper.sql
supabase/migrations/20261210000000_phase5_reviews.sql
supabase/migrations/20261211000000_phase6_dashboard.sql
```

Or, with the Supabase CLI linked to your project:

```bash
supabase db push
```

Phase 1 creates `businesses`, `qr_codes`, and `scans`, enables RLS, and seeds three sample businesses and seven QR codes.

Phase 2 creates:

- `customers` — one row per `(business_id, phone)`, with consent metadata, birthday, visit count, and the originating QR code.
- `customer_submission_attempts` — a non-tenant-scoped table used by the Edge Function for per-IP rate limiting (hashed IPs only).

Phase 3 creates:

- `businesses.staff_pin_hash` — a bcrypt hash, nullable. Public column grants exclude it, so the anon key can never read it.
- `reward_templates` — the offer definition (`free_item`, `percent`, `amount`, or `custom`), validity window, terms, and active flag.
- `rewards` — one row per issued reward: unique `code`, `status` (`active` / `redeemed` / `expired`), issue/expiry/redeemed timestamps, and optional `redeemed_by`.
- `function_rate_attempts` — hashed-IP attempt log for the public reward lookup and failed staff PINs.
- One active template per sample business:
  - Bella Casa — **Free appetizer**, 14 days
  - Luna Boutique — **10% off your next purchase**, 30 days
  - Glow Studio — **Free add-on service**, 30 days
- A demo staff PIN of `1234` for each business (bcrypt, cost 10). **Change this before using a real venue.**

Reward tables have RLS enabled, no public policies, and no privileges for `anon` or `authenticated`. All reward reads/writes go through service-role Edge Functions.

Phase 4 creates:

- `businesses` messaging settings: `timezone`, `sms_enabled`, `email_enabled`, `quiet_start`, `quiet_end`.
- `customers` lifecycle/consent fields: `last_visit_at`, `sms_opted_out`, `email_opted_out`, `opted_out_at`.
- `message_templates` — one SMS and one email template per automation key, with `{{variable}}` placeholders.
- `automations` — trigger, delay, channel, template, and whether the message is marketing.
- `message_log` — the durable queue. Uniqueness is `(customer_id, automation_key, channel, reference_id)`, so a retry or duplicate event never sends twice.
- A mock sender (`send-message`) with atomic claiming, retries, backoff, consent/opt-out checks, quiet hours, an optional marketing frequency cap, and allowlist-only test mode.
- `run-automations` for due reward reminders, win-backs, and birthdays. It is deliberately disabled outside `MESSAGING_MODE=mock`.

Phase 5 creates:

- `businesses` review settings: `google_place_id`, `tripadvisor_url`, `yelp_url`, `review_platforms text[]`, `owner_email`, and `owner_notify_low_ratings`.
- `review_tokens` — one stable token per redeemed reward, 48 crypto-random URL-safe characters, a 30-day expiry, and `used_at`. A partial unique index on `reward_id` keeps retries idempotent.
- `feedback` — one rating per token, optional private comment, `contact_ok`, the platform the customer tapped, and a `new` / `in_progress` / `resolved` status.
- An active `review_request` automation and SMS/email templates for every business: **3 hours** after a restaurant visit, **24 hours** after a boutique or service visit.
- Demo review settings:
  - Bella Casa — Google, TripAdvisor, and Yelp
  - Luna Boutique — TripAdvisor only
  - Glow Studio — Google and Yelp

Review tables have RLS enabled, no public policies, and no privileges for `anon` or `authenticated`. Customer phone and email never leave the service role except inside the owner-only low-rating email.

## 3. Deploy the Edge Functions

The browser invokes public functions plus member-authenticated dashboard functions (`manage-team`, `update-staff-pin`, `send-test-message`); Phase 6 removed the temporary `admin-reviews` admin-token function. Each function uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase injects automatically. Do not add the service-role key to `.env` or any `VITE_*` variable.

With the CLI linked to your project:

```bash
supabase functions deploy register-customer
supabase functions deploy get-reward
supabase functions deploy redeem-reward
supabase functions deploy send-message
supabase functions deploy run-automations
supabase functions deploy create-review-token
supabase functions deploy get-review-context
supabase functions deploy submit-feedback
```

Or in the Supabase dashboard: **Edge Functions → Create function**, then paste each folder's `index.ts`.

Keep JWT verification enabled (the default) for every function. `supabase-js` sends the anon key when invoking the functions, which is enough to pass the gateway check without exposing the service role.

### What each function does

- `register-customer` — validates the Phase 2 form. A new customer gets exactly one welcome reward from the business's active template. A returning customer never gets a second welcome reward; the function returns their most recent active code, or `null`.
- `get-reward` — public. Returns only the business name/logo/brand color, reward title/description/terms/status/expiry/code, and the customer's first name. Expires overdue rewards on read and limits lookups to 30 per IP per minute.
- `redeem-reward` — staff. Verifies the bcrypt PIN, then performs a `lookup` or an atomic `redeem`. A redeem only succeeds for an active, unexpired reward that belongs to that business. It also increments `customers.visit_count`, updates `last_seen_at` / `last_visit_at`, creates the one review token for that visit, and queues one review request per channel. Five failed PINs per IP per 15 minutes return `429`.
- `send-message` — internal. Claims one queued message, re-checks consent, opt-outs, channel settings, and quiet hours, renders `{{variables}}` (including `{{review_link}}`), then calls the mock messaging provider. Returns `202` when a message is deferred.
- `run-automations` — internal. Finds due reward reminders, win-backs, and birthdays and enqueues them. Guarded by `AUTOMATION_RUNNER_SECRET` and `MESSAGING_MODE=mock`.
- `create-review-token` — internal. Creates or reuses the stable review token for a `(business, customer, reward)` triple. Guarded by `REVIEW_INTERNAL_SECRET` (falling back to `MESSAGE_INTERNAL_SECRET`).
- `get-review-context` — public. Validates the token and returns the business display data, customer first name, configured platform links, and friendly `expired` / `used` / `invalid` states. Limited to 30 requests per IP per minute. Never returns phone or email.
- `submit-feedback` — public. Validates with Zod, silently accepts honeypot hits, records one rating per token, allows comment/contact/platform updates for 15 minutes, and sends the owner-only low-rating email when configured. Limited to 10 requests per IP per hour.

## 4. Configure environment variables

Copy `.env.example` to `.env` and fill in:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_SITE_URL=http://localhost:5173
```

Use the **anon** key only. Never put `SUPABASE_SERVICE_ROLE_KEY` in `.env` or any `VITE_*` variable.

`SITE_URL` is read when building public links (rewards and reviews). Set it as an Edge Function secret if it differs from the request origin:

```bash
supabase secrets set SITE_URL=https://your-domain.com
```

### Edge Function secrets

| Secret | Used by | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | all functions | Injected automatically by Supabase. |
| `SUPABASE_SERVICE_ROLE_KEY` | all functions | Injected automatically. Do not expose it. |
| `SITE_URL` | `register-customer`, `redeem-reward` | Public base URL for `/r/:code` and `/feedback/:token`. Falls back to the request origin. |
| `MESSAGING_MODE` | `send-message`, `run-automations` | `mock` enables the mock sender and the automation runner. |
| `MESSAGE_INTERNAL_SECRET` | `send-message` callers, `run-automations` | Shared secret for internal queue calls. |
| `REVIEW_INTERNAL_SECRET` | `create-review-token` | Shared secret for internal review-token calls. Falls back to `MESSAGE_INTERNAL_SECRET`. |
supabase secrets set \
  SITE_URL=https://your-domain.com \
  MESSAGING_MODE=mock \
  MESSAGE_INTERNAL_SECRET=$(openssl rand -hex 32) \
  REVIEW_INTERNAL_SECRET=$(openssl rand -hex 32)
```

### Local mock backend

`npm run dev` talks to whatever `VITE_SUPABASE_URL` points at. For offline UI and flow QA, a mock Supabase server lives at `%TEMP%\opencode\loopqr-mock-supabase.mjs` and listens on `http://127.0.0.1:54321`. Point `VITE_SUPABASE_URL` at it and  The mock seeds the three businesses, rewards, review links, and six feedback rows on every start.

Useful mock review links (also printed on start):

```text
http://127.0.0.1:5173/feedback/demo-bella-active-review-token-0001   # active, 3 platforms
http://127.0.0.1:5173/feedback/demo-luna-active-review-token-0002    # active, TripAdvisor only
http://127.0.0.1:5173/feedback/demo-glow-expired-review-token-003    # expired
http://127.0.0.1:5173/feedback/demo-bella-used-review-token-00004    # already submitted
```

## 5. Run

```bash
npm run dev
```

Open `http://localhost:5173/dashboard`.

### Testing from a phone

A phone cannot reach `localhost` on your computer. Use your computer's LAN IPv4 address:

1. Set `VITE_SITE_URL=http://192.168.x.x:5173` (your LAN address) in `.env`.
2. Run `npm run dev -- --host`.
3. Restart the dev server after changing `.env`.
4. Open `/dashboard/qr-codes`, create a QR code, and download it.
5. Scan it with a phone on the same Wi-Fi.

## Changing a staff PIN

Generate a bcrypt hash locally:

```bash
npm run hash-pin -- 1234
```

Then update the business:

```sql
update public.businesses
set staff_pin_hash = '<hash from the command above>'
where slug = 'bella-casa';
```

The PIN is 4–8 digits. Staff enter it once per device and it stays in `sessionStorage` for 8 hours. A wrong PIN clears the saved value.

## Changing a reward template

The newest active template with the earliest `created_at` is used for new signups. Deactivate an old template and insert a new one:

```sql
update public.reward_templates
set active = false
where business_id = (select id from public.businesses where slug = 'bella-casa');

insert into public.reward_templates
  (business_id, title, description, type, value, valid_days, terms)
select id, 'Free dessert', 'One free dessert with any entrée.', 'free_item', null, 14,
       'One per customer.'
from public.businesses
where slug = 'bella-casa';
```

Already-issued rewards keep the expiry and title they were created with.

## Mock messaging

Phases 4–5 ship only a mock `MessagingProvider`:

- Edge Function copy: `supabase/functions/_shared/messaging.ts`
- Browser mirror: `src/lib/integrations/messaging.ts`

`send-message` writes a line to the function logs instead of calling Twilio or Resend:

```text
[messaging:mock] simulated sms to +1***42 message=<message-id>
[messaging:mock] SMS to +1***42: Hi Jamie, thanks for visiting Bella Casa. How was it? Tell us in 10 seconds: https://your-domain.com/feedback/…
[messaging:mock] Email to j***@example.com subject="How was your visit?": Thanks for visiting Bella Casa…
```

View it with:

```bash
supabase functions logs send-message
```

or in the dashboard under **Edge Functions → send-message → Logs**. The provider interface is `sendSMS(to, body)` / `sendEmail(to, subject, body)`; Phase 6 swaps the implementation for Twilio/Resend without changing the queue or callers.

Phase 5 adds a second mock send for low-rating alerts:

```text
[messaging:mock] Email to o***@example.com subject="Low rating (2/5) for Bella Casa": New low-rating feedback for Bella Casa. …
```

That alert goes through the messaging provider too, but it is owner-only and never replies to the customer.

### Queue behavior

- `message_log` is the durable queue. One row per `(customer, automation, channel, reward)`.
- `send-message` atomically claims a row (`processing`), re-checks consent, opt-outs, channel enablement, and quiet hours, then sends.
- Consent is required even for transactional messages such as `review_request`; the `is_marketing=false` flag only exempts a message from the marketing frequency cap.
- Quiet hours (`quiet_start` / `quiet_end`, business timezone) defer a send to the next allowed window and return `202`.
- Failed sends retry with backoff and land in `failed` after the attempt limit.
- `run-automations` only runs when `MESSAGING_MODE=mock`; it is off in production until Phase 6 adds a scheduler and real providers.

## Phase 1 acceptance checks

- Open `/b/bella-casa`, `/b/luna-boutique`, `/b/glow-studio` — each uses a different color, name, and database headline.
- Open `/b/bella-casa?q=bella-table-1`, then check Supabase:

  ```sql
  select business_id, qr_code_id, user_agent, created_at
  from public.scans
  order by created_at desc
  limit 10;
  ```

- Open `/b/not-a-business` — the friendly not-found state should render.
- Resize to desktop — the same landing layout should sit in a 390px phone card.

## Phase 2 acceptance checks

1. Open `/b/bella-casa?q=bella-table-1` in a **390px** viewport.
2. Tap **Claim my reward**.
   - The bottom sheet opens, first name is focused, the submit button is disabled, and the page behind it does not scroll.
   - Pressing Escape or swiping down closes it.
3. Type an invalid phone such as `123` and tab away — an inline error appears under the phone field.
4. Fill the form:
   - First name: `Jamie`
   - Phone: `(415) 555-2671` (valid US test number; `+14155552671`)
   - Email and birthday are optional
   - Check the consent box
5. Submit. The screen should show a reward card and **You're in, Jamie!**
6. In Supabase, confirm:

   ```sql
   select business_id, first_name, phone, email, birthday_month, birthday_day,
          visit_count, consent_sms, consent_email, consent_text, created_at
   from public.customers
   order by created_at desc;
   ```

7. Confirm the API is not publicly readable. With the anon key, this must return no rows or a permission error:

   ```bash
   curl "https://<project>.supabase.co/rest/v1/customers?select=*" \
     -H "apikey: <anon-key>" -H "Authorization: Bearer <anon-key>"
   ```

8. Rate limiting: six submissions from the same IP within an hour return `429` on the sixth. Entries older than one hour are ignored by the count, so the table can be pruned periodically:

   ```sql
   delete from public.customer_submission_attempts
   where created_at < now() - interval '24 hours';
   ```

   Note that the limit is per public IP. Customers on the same venue Wi-Fi share one IP, so a busy venue can hit the limit; adjust `RATE_LIMIT` in the Edge Function if that becomes a problem.

The consent text stored on each row is built on the server:

> I agree to receive text messages and emails with offers from {business name}. Msg & data rates may apply. Reply STOP to opt out.

## Phase 3 acceptance checks

Use a fresh phone number for the first step (`(415) 555-01xx` is reserved for testing).

1. **New signup issues one reward**
   - Open `/b/bella-casa`, tap **Claim my reward**, submit a new name and phone.
   - The success sheet immediately shows a digital gift card with a code like `JA-7K2Q`, a QR code, **Valid until**, terms, an **Active** badge, and **Save this link**.
   - The code starts with the customer's initials and uses only `A–Z` and `2–9` after the dash.
   - Tap **Save this link** — it copies `/r/<code>`.
2. **Reopening the link shows the same card**
   - Open the copied `/r/<code>` URL in a new tab.
   - The code, reward, business, and expiry match the success card.
   - The page has `<meta name="robots" content="noindex, nofollow">`.
3. **Same phone gets no second welcome reward**
   - Submit the form again with the same phone.
   - The screen says **Welcome back, Jamie!** and shows the same card/code.
   - `select count(*) from public.rewards where customer_id = '<id>';` stays `1`.
4. **Staff redeem exactly once**
   - Open `/staff/redeem/bella-casa` from **Admin → QR → Staff redeem**.
   - Enter PIN `1234`, then the code (or use **Scan QR**).
   - The confirmation card shows the customer, reward, status, and expiry.
   - Tap **Mark as redeemed** — a checkmark and **Next customer** appear.
   - Reopen `/r/<code>`: the card shows **Redeemed** with the date.
   - Look the code up again: the page reports that it was already redeemed, and a second redeem returns “Already redeemed”.
5. **Wrong PIN is limited**
   - Enter a wrong PIN. The app returns to the PIN step with **Incorrect PIN. Try again.** and clears the saved PIN.
   - Five wrong PINs from the same IP within 15 minutes return `429` until the window passes.
6. **Cross-business and expired codes are blocked**
   - A Bella Casa code looked up at `/staff/redeem/glow-studio` returns “No reward with that code at this business.”
   - An expired reward shows **Expired** and has no redeem button. Redemption returns `410`.
7. **No customer contact data is exposed**
   - `get-reward` returns only the fields listed above. It never returns `phone` or `email`.
   - With the anon key, these must return no rows or a permission error:

   ```bash
   curl "https://<project>.supabase.co/rest/v1/rewards?select=*" \
     -H "apikey: <anon-key>" -H "Authorization: Bearer <anon-key>"

   curl "https://<project>.supabase.co/rest/v1/businesses?select=staff_pin_hash" \
     -H "apikey: <anon-key>" -H "Authorization: Bearer <anon-key>"
   ```

8. **Check the database**

   ```sql
   select r.code, r.status, r.issued_at, r.expires_at, r.redeemed_at,
          t.title, c.first_name, c.visit_count
   from public.rewards r
   join public.reward_templates t on t.id = r.template_id
   join public.customers c on c.id = r.customer_id
   order by r.issued_at desc;

   select scope, success, count(*)
   from public.function_rate_attempts
   group by scope, success;
   ```

   A redeem increments `visit_count` and updates `last_seen_at`. `redeemed_by` stays `null` because Phase 3 does not have staff accounts yet.

9. **Mock message is logged**
   - Confirm the `[messaging:mock] SMS ...` line in the `register-customer` logs (see above).

The rate-limit table can be pruned in the same way as Phase 2:

```sql
delete from public.function_rate_attempts
where created_at < now() - interval '24 hours';
```

## Phase 4 acceptance checks

Phase 4 is mock-only. Use the mock backend or watch the deployed function logs.

1. **Templates and automations exist**
   - After migrating, run:

   ```sql
   select b.slug, a.key, a.channel, a.delay_value, a.delay_unit, a.is_marketing, a.active
   from public.automations a
   join public.businesses b on b.id = a.business_id
   order by b.slug, a.key, a.channel;
   ```

   - Each business has `reward_reminder`, `winback`, and `birthday` rows on SMS and email.
   - `review_request` is active for every business (Phase 5) at 3 hours for restaurants and 24 hours for boutiques/services.

2. **Queue is idempotent**
   - Enqueue the same `(customer, automation, channel, reference)` twice.
   - `select count(*) from public.message_log where ...;` stays `1`; the unique index absorbs the duplicate.

3. **Consent and opt-outs win**
   - Set `sms_opted_out = true` on a test customer, then queue an SMS for them.
   - `send-message` marks it `skipped` and writes a reason; it never calls the provider.
   - Clearing the opt-out and re-queueing works. `is_marketing = false` does **not** bypass consent.

4. **Quiet hours defer**
   - Set `quiet_start` / `quiet_end` to cover “now” in the business timezone.
   - Send a queued message. The function returns `202`, the row stays `queued`, and `next_attempt_at` moves to the end of the quiet window.
   - Move the window away from “now” and the next run sends normally.

5. **Marketing cap**
   - For a `is_marketing = true` automation, queue more messages than the cap within the window.
   - The excess is skipped/deferred; transactional messages are unaffected.

6. **Automation runner guard**
   - With `MESSAGING_MODE` unset or not `mock`, `run-automations` refuses to run.
   - With `mock` and the correct `AUTOMATION_RUNNER_SECRET`, due reminders/win-backs/birthdays land in `message_log`.

## Phase 5 acceptance checks

Use the mock links above, or create fresh tokens:

```bash
curl -X POST "$SUPABASE_URL/functions/v1/create-review-token" \
  -H "Authorization: Bearer $ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"business_id":"<uuid>","customer_id":"<uuid>"}'
```

1. **One question per screen**
   - Open an active link at a 390px width.
   - The rating screen shows only the star question. Each star target is at least 56×56px, has a visible focus ring, and the group supports arrow keys plus `1`–`5` shortcuts.
   - The document title includes the business name, and the page is `noindex`.

2. **High rating (4–5)**
   - Pick 4 or 5 stars.
   - The next screen offers one public button per configured platform, in the saved order, plus **Maybe later** and an optional private note.
   - No incentive or reward wording appears anywhere.

3. **Low rating (1–3)**
   - Pick 1–3 stars.
   - The private form appears **and** the same public-review buttons are equally visible. Neither is hidden or visually demoted.
   - The note is optional, and “Please contact me about this” is opt-in (unchecked by default).

4. **Platform tap is best-effort**
   - Tap a platform button. A `platform_clicked` value is recorded, the link opens in a new tab with `rel="noopener noreferrer"`, and the page switches to its thank-you state.
   - If the business has no configured platforms, the flow goes straight to thank-you.

5. **Token states**
   - Expired link: **This link has expired** with no rating controls.
   - Reused link: **Already submitted**.
   - Malformed or unknown token: **Link not found**.
   - All three are friendly, branded, and mobile-first.

6. **Submit rules**
   - First submit writes one `feedback` row and sets `review_tokens.used_at`.
   - Within 15 minutes, a second submit can update the comment, `contact_ok`, and platform, but a different rating returns `409`.
   - After 15 minutes, another submit returns `already_submitted`.
   - Honeypot hits return `ok` without writing anything.
   - More than 10 submits per IP per hour return `429`.

7. **Owner low-rating alert**
   - A 1–3 star submit sends one owner-only email/log line when `owner_notify_low_ratings = true` and `owner_email` is set.
   - Turning the toggle off (or clearing the email) suppresses it.
   - The customer never gets an automatic reply.

8. **Admin feedback**
   - `/dashboard/reviews` lists newest first, with rating and status filters.
   - New 1–3 star rows show **Needs attention**.
   - **Start** moves a row to `in_progress`; **Resolve** sets `resolved` and a `resolved_at` timestamp.
   - The dashboard requires a member session; RLS scopes rows to the member.

9. **Admin review settings**
   - `/dashboard/reviews` shows review platform settings and validated test links.
   - Reordering platforms changes the public button order after **Save settings**.
   - Invalid URLs (wrong host, non-http) and invalid emails are rejected inline.
   - Each row's **Test** button opens the resolved public URL and only enables when the field is valid.

10. **Redeem queues exactly one review request**
    - Redeem a reward at `/staff/redeem/bella-casa` with PIN `1234`.
    - `review_tokens` gains one row for that reward; `message_log` gains one `review_request` per enabled channel.
    - `reference_id` equals the reward id, `next_attempt_at` is +3h for a restaurant and +24h for a boutique/service.
    - Redeeming the same reward again does not create a second token or queue another message.

11. **No public access**
    - With the anon key, `review_tokens` and `feedback` return no rows or a permission error.
    - `get-review-context` never returns phone or email; it returns only first name, business display data, platforms, and expiry.

## What Phase 1 includes

- Mobile-first landing page, designed at 390px with no scrolling.
- Brand color, logo, name, headline, and gradient all come from Supabase.
- Loading skeleton and friendly not-found/error states.
- One `scans` insert per landing-page visit (QR code linked when `?q=` is valid).
- RLS policies and seed data.
- Admin QR list with generated QR images and PNG downloads.
- Responsive desktop presentation as a centered phone-width card.

## What Phase 2 includes

- Mobile bottom sheet (vaul) and desktop centered dialog (Radix), both brand-colored.
- React Hook Form + Zod validation with inline errors on blur and submit.
- International phone input via `libphonenumber-js` (US default, E.164 on submit).
- Optional email and month/day birthday, honeypot field, required consent.
- Accessible focus handling: first-name autofocus, focus trap, Escape and swipe close, internal scrolling.
- `register-customer` Edge Function with server-side validation, business lookup, returning-customer updates, and hashed-IP rate limiting.
- Lazy-loaded modal chunk so the landing page's initial bundle stays small.

## What Phase 3 includes

- `reward_templates`, `rewards`, and hashed-IP rate-limit schema, with no public access.
- One welcome reward per customer, ever, with a partial unique index as a concurrency safety net.
- Crypto-secure reward codes (`XX-XXXX`, 31-character alphabet), collision retries, and an `LQ` initials fallback.
- Reusable premium gift-card component with brand gradient, ticket notches, monospace code + copy, QR, expiry, terms, status stamps, and a disabled wallet button.
- Public `/r/:code` reward page with expiry-on-read and per-IP lookup limiting.
- Staff `/staff/redeem/:slug` flow with numeric keypad, 8-hour session PIN, manual code entry, html5-qrcode camera scanning, confirmation, exactly-once redemption, and error states.
- Staff redeem links on the admin QR page.
- Mock messaging provider that logs reward links to the Edge Function logs.

## What Phase 4 includes

- Consent-aware message queue (`message_log`) with atomic claiming, retries, backoff, and dedupe.
- `message_templates` + `automations` per business, with SMS and email copy for reward reminders, win-backs, birthdays, and review requests.
- Mock `send-message` and `run-automations` Edge Functions, gated behind `MESSAGING_MODE=mock`.
- Opt-out handling, quiet hours per business timezone, channel enablement, and an optional marketing frequency cap.
- A browser-side messaging mirror so the provider interface stays in one place.

## What Phase 5 includes

- Post-visit review flow at `/feedback/:token`: tactile 56px star radiogroup, then a platform or private-note step.
- Swappable `ReviewProvider` registry with Google, TripAdvisor, and Yelp implementations; platform order comes from `businesses.review_platforms`.
- Stable 48-character crypto review tokens, 30-day expiry, one per redeemed reward, with friendly expired/used/invalid states.
- `get-review-context` and `submit-feedback` public Edge Functions with Zod validation, honeypot, per-IP limits, and 15-minute comment edits.
- Low-rating owner alerts through the messaging provider, controlled by `owner_notify_low_ratings`; no customer auto-reply.
- Phase 6 replaced these temporary admin pages with the authenticated `/dashboard`.
- Redeem-time review queueing at 3 hours (restaurant) or 24 hours (boutique/service) with `{{review_link}}` resolved into the message body.

## Phase 7 candidates


- Audit trails, advanced roles, and SCIM.
- Real Twilio/Resend providers, delivery receipts/webhooks, and unsubscribe handling.
- Review provider sync hooks/APIs (fetching existing reviews, reply management) and additional platforms.
- Apple/Google Wallet passes and the wallet button.
- Reward editing UI, campaign scheduling, and multiple active templates per business.
- POS integration, tenant settings, logo uploads, and self-serve onboarding.
- Scheduled/pruned background jobs (rate-limit tables, stale `processing` messages) and production monitoring.
- End-to-end tests and CI for the review and messaging flows.

## Phase 6 acceptance checks

- Only signed-in members can read dashboard data. A user from Business A cannot read Business B rows, even by calling the REST/RPC API directly; RLS uses `is_business_member()`. Platform admins (`profiles.is_platform_admin`) see all businesses.
- `/admin/*` no longer exists; `/dashboard/*` redirects signed-out users to `/login`. `/login` supports email + password and magic link.
- Multi-business owners get a business switcher in the header; platform admins see a platform list. `/dashboard` has 7 tabs (Overview, Customers, Rewards, Messages, Reviews, QR codes, Settings); bottom bar on phones, left sidebar at >=1024px.
- Overview uses the `dashboard_overview` security-invoker RPC (no browser aggregation). 7d/30d/90d (default 30d) with previous-period comparison. KPIs: Scans, Sign-ups, Scan-to-signup rate, Rewards redeemed, Redemption rate, Repeat-visit rate, Average rating, Messages sent. Charts: scans vs sign-ups, rewards issued vs redeemed, scans by QR label. "Needs attention" panel + real empty states. Numbers match raw table counts for the selected range.
- Customers: search/sort, masked phone with tap-to-reveal, consent icons, filters (new this week, lapsed, birthday this month, opted out), timeline drawer, CSV export (respects filters, includes consent timestamps, only the member's own customers), delete with confirmation.
- Rewards: edit title/description/type/value/valid days/terms/active with live reward-card preview; issued rewards with status filters.
- Messages: automations toggle + delay + channel, template text with variable chips + live preview, log with status filter + plain-English skip reasons, "Send test to me".
- Reviews: Google Place ID / TripAdvisor / Yelp / order / owner email + low-rating toggle with "Test link"; feedback inbox with rating + in-progress/resolved status.
- QR codes: create/rename/deactivate, PNG + SVG download, print sheet on A4/Letter with logo + brand color.
- Settings: profile + logo upload (max 1MB, client resize), brand color with WCAG AA contrast check, timezone + quiet hours, SMS/email kill switches, staff PIN (hashed, last changed), team invite/remove, read-only integrations with "Coming soon".
- Sound/haptics per Part B. `/dashboard/settings` and staff header have a mute toggle persisted in `localStorage` (`loopqr_sound_muted`).
- Design tokens, no gradient outside the reward card header, no purple-to-blue/neon/glassmorphism/sparkle/robot/emoji icons, no endless animation, `prefers-reduced-motion` respected, visible focus rings, labels, AA contrast, semantic headings, `aria-live`, loading/empty/error + retry, 44px targets, 320/390/desktop, 404 + error boundary, lazy dashboard routes/charts.

### Test checklist

1. `npm run build` passes.
2. Apply migrations through `supabase/migrations/20261211000000_phase6_dashboard.sql`; deploy `manage-team`, `update-staff-pin`, `send-test-message`.
3. `/dashboard` while signed out -> `/login`. Sign in (password + magic link). Wrong password shows plain error.
4. Member of Business A cannot `GET /rest/v1/customers?business_id=eq.<business-b>` nor call `dashboard_overview` for Business B (RLS). Platform admin can.
5. Overview default 30d; toggle 7d/30d/90d; previous-period +/-; KPIs match raw counts; charts render or show empty states; needs-attention populates.
6. Customers search/sort/filter; reveal phone; timeline; CSV contains consent timestamps + only own customers; delete confirm removes data.
7. Rewards edit + live preview saves; issued list filters.
8. Messages automation toggle/delay/channel; template + chips + preview; log filter + skip reason; "Send test to me".
9. Reviews settings save + Test link; feedback filters + status.
10. QR create/rename/deactivate; PNG/SVG; print sheet.
11. Settings save profile + logo + contrast warning + quiet hours + kill switches + PIN + team + sound mute persistence.
12. Staff redeem: redeemed plays chime + 50ms vibration; error low double-beep + [100,100,100]; mute silences everything + persists reload; no sound before first tap; staff success/error still play under `prefers-reduced-motion`.
13. No `/admin`; no `Phase`/`temporary` labels; no endless animation; no console errors; 320/390/desktop; a11y target >=95.

### Phase 7 (left for later)

- Real Twilio/Resend messaging providers + delivery receipts/webhooks + unsubscribe handling; scheduled `run-automations`.
- Review provider sync (fetching existing reviews, reply management) + extra platforms.
- AI assistant, referrals, POS, Apple/Google Wallet (explicitly out of Phase 6; integration cards read-only "Coming soon").
- Advanced roles/audit trails/SCIM, org-wide billing/onboarding, scheduled background jobs, production monitoring, dark mode, E2E tests + CI.
