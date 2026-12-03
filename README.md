# LoopQR

Multi-tenant QR-to-repeat-customer app. The repository currently contains **Phase 1** (public landing pages + QR tools), **Phase 2** (customer capture form + protected `customers` table), and **Phase 3** (digital reward cards, public reward page, and staff redemption).

Messaging is **mock-only** in Phase 3. Nothing is sent by SMS or email yet.

## Routes

- `/b/:slug` — public, branded customer landing page. Optional `?q=<qr_code>` links a scan to its QR label.
- `/r/:code` — public reward page. Shows the customer's gift card, `noindex`, and a friendly not-found state.
- `/staff/redeem/:slug` — staff-only redemption flow (PIN → scan/enter code → confirm → redeem).
- `/admin/qr` — temporary QR tools page (no auth yet), with a **Staff redeem** link for each business.
- `/privacy` — short privacy page linked from the landing footer.
- `/terms` — placeholder terms page linked from the consent checkbox.
- `/` redirects to `/admin/qr` for convenience.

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

## 3. Deploy the Edge Functions

The browser invokes three functions. Each function uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase injects automatically. Do not add the service-role key to `.env` or any `VITE_*` variable.

With the CLI linked to your project:

```bash
supabase functions deploy register-customer
supabase functions deploy get-reward
supabase functions deploy redeem-reward
```

Or in the Supabase dashboard: **Edge Functions → Create function**, then paste each folder's `index.ts`.

Keep JWT verification enabled (the default). `supabase-js` sends the anon key when invoking the functions, which is enough to pass the gateway check without exposing the service role.

### What each function does

- `register-customer` — validates the Phase 2 form. A new customer gets exactly one welcome reward from the business's active template. A returning customer never gets a second welcome reward; the function returns their most recent active code, or `null`.
- `get-reward` — public. Returns only the business name/logo/brand color, reward title/description/terms/status/expiry/code, and the customer's first name. Expires overdue rewards on read and limits lookups to 30 per IP per minute.
- `redeem-reward` — staff. Verifies the bcrypt PIN, then performs a `lookup` or an atomic `redeem`. A redeem only succeeds for an active, unexpired reward that belongs to that business. It also increments `customers.visit_count` and updates `last_seen_at`. Five failed PINs per IP per 15 minutes return `429`.

## 4. Configure environment variables

Copy `.env.example` to `.env` and fill in:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_SITE_URL=http://localhost:5173
```

Use the **anon** key only.

`SITE_URL` is read by `register-customer` when building the `/r/:code` link in the mock message. Set it as an Edge Function secret if it differs from the request origin:

```bash
supabase secrets set SITE_URL=https://your-domain.com
```

## 5. Run

```bash
npm run dev
```

Open `http://localhost:5173/admin/qr`.

### Testing from a phone

A phone cannot reach `localhost` on your computer. Use your computer's LAN IPv4 address:

1. Set `VITE_SITE_URL=http://192.168.x.x:5173` (your LAN address) in `.env`.
2. Run `npm run dev -- --host`.
3. Restart the dev server after changing `.env`.
4. Open `/admin/qr` and download a QR code.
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

Phase 3 ships only a mock `MessagingProvider`:

- Edge Function copy: `supabase/functions/_shared/messaging.ts`
- Browser mirror: `src/lib/integrations/messaging.ts`

After a reward is issued, `register-customer` logs a line to the function logs:

```text
[messaging:mock] SMS to +1***42: Hi Jamie! Your Free appetizer at Bella Casa is ready: https://your-domain.com/r/JA-7K2Q
```

View it with:

```bash
supabase functions logs register-customer
```

or in the dashboard under **Edge Functions → register-customer → Logs**. Real Twilio/Resend providers arrive in Phase 4.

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

## Not included yet (Phase 4 candidates)

- Auth, tenant dashboards, customer lists, and staff accounts/audit trails.
- Real Twilio/Resend providers, delivery receipts, opt-out handling, and campaign automations.
- Apple/Google Wallet passes and the wallet button.
- Reward editing UI, campaign scheduling, and multiple active templates.
- Reviews, POS integration, analytics, tenant settings, and logo uploads.
- Automated pruning/cron for rate-limit and submission-attempt tables.

## Phase 5 — scheduled automation queue (mock-only)

The Phase 5 runner now generates due campaign messages before processing the queue:

- **Reward reminders:** queues a reminder for an active reward on the configured local calendar date before expiry (`before_expiry` delay).
- **Win-back:** queues a message when a customer has been inactive for the configured number of days. The seeded cadence is 7 days for restaurants, 30 days for services, and 45 days for boutiques.
- Each campaign uses the active business-specific message template and automation settings.
- Only enabled channels with recorded customer consent, a contact address, and no channel opt-out are queued.
- A unique `(customer_id, automation_key, channel, reference_id)` key prevents duplicate campaign entries. Win-back references the customer's last-visit timestamp; reward reminders reference the reward code.
- The runner still requires `AUTOMATION_RUNNER_SECRET`, calls the internal sender with `MESSAGE_INTERNAL_SECRET`, and refuses any messaging mode other than `mock`.

Birthday campaigns are not generated yet. They need a yearly birthday-reward issuance rule that is compatible with the existing one-reward-per-customer/template uniqueness constraint. Review requests remain inactive. No cron schedule or real provider is enabled by this phase; invoke the runner manually during acceptance testing.

### Phase 5 acceptance checks

1. Use a dedicated test customer whose last visit is older than that business's win-back delay and whose test contact addresses are in `TEST_ALLOWLIST`.
2. Invoke `run-automations` with the runner secret. Confirm `generation.inserted` reports the new queued candidates and `processed.simulated` reports mock processing.
3. Query `message_log` for the test customer. Confirm campaign rows have `status = 'sent'`, a `provider_message_id` beginning with `mock:`, and `error = 'MOCK_ONLY_NOT_DELIVERED'`.
4. Invoke the runner again. Confirm the same reference does not create another row.
5. Confirm customers without channel consent, with an opt-out, or without a contact address do not receive generated queue rows.
6. Keep `MESSAGING_MODE=mock` and `TEST_MODE=true`. A `mock:` message ID means simulated only, never delivered.
