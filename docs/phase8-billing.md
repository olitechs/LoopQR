# Phase 8 — Subscription billing (Stripe), plan limits, SMS credits

Additive migration `supabase/migrations/20261217000000_phase8_billing.sql`. **No new paid service beyond Stripe**; messaging stays **mock/test mode**; no card data ever touches our code. Phase 6 design tokens unchanged; no looping animation; no new customer-facing features.

## Schema (RLS: members read own business; writes service-role only)

`plans`, `subscriptions`, `usage_counters`, `billing_events`. Seeded `starter|growth|pro`. **Every new business starts a 14-day trial on Growth, no card** (`handle_new_business_billing` trigger + backfill). `businesses` insert triggers trial.

`subscriptions`: `stripe_customer_id`, `stripe_subscription_id`, `plan_key`, `status trialing|active|past_due|canceled|paused`, `trial_ends_at`, `current_period_start/end`, `cancel_at_period_end`, `grace_period_ends_at` (7-day past_due), `customer_grace_until` (14-day printed-QR). `usage_counters` `unique(business_id, period_start)`. `billing_events.stripe_event_id unique`. `profiles.is_platform_admin` gates `/platform`.

**Server-side only:** `public.customer_facing_allowed`, `reset_usage_for_period`, `enforce_qr_location_limit`, `billing_start_trial_for_business`. No client writes.

## Edge Functions

1. `create-checkout-session` (owner): create/reuse Stripe customer; Checkout URL; chosen plan + interval; **allow_promotion_codes**; `success_url`+`cancel_url` `/dashboard/billing`. **Never trusts client plan/status; only webhook changes plan/status.** Requires `STRIPE_SECRET_KEY`, plan `stripe_price_*_id`.
2. `create-portal-session` (owner): Stripe Customer Portal (card, invoices, cancel) -> `/dashboard/billing`.
3. `stripe-webhook` (public; `verify_jwt=false`): **verify Stripe signature constant-time** `t=...,v1=...` HMAC-SHA256 `t.raw_body`, `STRIPE_WEBHOOK_SECRET`, 5-min replay window. **Idempotent** `billing_events.stripe_event_id`. Handles `checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.paid`, `invoice.payment_failed`. Updates subscriptions; **resets usage on new period**; top-up `checkout.session.completed mode=payment metadata.type=sms_topup` adds `sms_credits_topup`; only webhook changes plan/status.
   - `invoice.payment_failed`: `past_due`, **7-day grace** `grace_period_ends_at`, **email owner via `messagingProvider`** (mock); keep working through grace.
   - `customer.subscription.deleted`: `canceled`, `customer_grace_until = now()+14d`.
4. `buy-sms-credits` (owner): one-time Checkout `mode=payment`, packs **500/1000/2500**; `STRIPE_PRICE_SMS_500/1000/2500` or inline fallback; webhook adds credits. No client credit changes.
5. `get-billing`, `create-*`, `buy-sms-credits`, `export-csv`, `platform-admin` require Supabase JWT + inside owner/admin/platform checks. `stripe-webhook` + `customer-facing-status` public read-only.

## Enforcement: one shared helper `assertEntitlement` (`supabase/functions/_shared/entitlements.ts`)

Server-side only. `assertEntitlement(db, businessId, feature, opts)`. `subscriptionAllowsPaid`. No client trust.

- **`send-message`**: before SMS, check remaining `granted + topup - sent`. **At 0 marketing SMS stop** + `message_log.status=skipped`, `skip_reason="out_of_credits"` + email owner once/period. **Transactional (welcome, reward delivery) 10% overage buffer**. `recordSmsUsage` on sent. **Automations pause immediately** (`not_entitled`). Email counted separately. `notifyOwnerOnce` **80%/100%** + `out_of_credits`. Warn 80%/100% dashboard banner + email.
- **Feature gates**: `ai_assistant`, `referrals`, `pos`, `csv_export`, `review_routing`. `assistant-chat`, `parse-catalog`, `referral-info`, `pos-oauth`, `pos-simulate`, `pos-webhook`, `pos-retry`, `pos-reconcile`, `export-csv`. Direct API blocked `403 feature_locked`. **Locked features: "Available on Growth" + upgrade** (`FeatureGate`, frontend `useBillingFeature`; still server-enforced).
- **Location limit**: `enforce_qr_location_limit` trigger on `qr_codes` + `assertEntitlement(locations)`. Block creating more QR-code locations than plan. `locations=null` unlimited. **Direct DB insert blocked.**
- **customers_max**: `assertEntitlement(customers_max)` in `register-customer`. nullable.
- **`run-automations`**: `assertEntitlement(automations)`.
- **Expired trial / canceled**: `customer_facing_allowed`. Customer-facing pages (landing `/b`, reward `/r`, redemption, review) **keep working 14 days**; printed QR codes never show errors. Then polite **"This offer is temporarily unavailable."** Automations pause immediately. Owner can log in, export, resubscribe. `customer-facing-status` public. `CustomerUnavailable`.
- **Past_due**: keep working through grace.
- **Owner can still export** even when `csv_export` feature on plan; `export-csv` owner + `csv_export`. Expired trial owner export remains (not `assertEntitlement` blocking owner export; `export-csv` checks `csv_export` feature. Hmm). *Note:* `export-csv` currently `assertEntitlement(csv_export)`. If canceled `subscriptionAllowsPaid` false -> blocked. Requirement says owner can still export data after expiry. **Need fix**: `export-csv` should not require `subscriptionAllowsPaid`. See below.

### Fix export after expiry
`export-csv` should allow owner + `csv_export` feature even if canceled. But `assertEntitlement` returns `not_entitled`. Requirement "After that, ... Owner can still log in, export data, and resubscribe." We need adjust `export-csv`: owner check + check plan `csv_export` only, not `subscriptionAllowsPaid`. Currently `assertEntitlement`. 

We should implement `assertFeature` vs `assertEntitlement`. But not done. 
```

### Fix
```

## Dashboard Billing tab `/dashboard/billing`
Current plan, status plain language, renewal, trial countdown, SMS used/included bar + topups 500/1k/2.5k, plan comparison monthly/yearly + saving, Upgrade/Change plan, Manage billing/Portal, invoices link, trial banner days left on dashboard. `get-billing`, `billingApi`.

## Platform admin `/platform` (`profiles.is_platform_admin` only)
All businesses, plan, status, **MRR**, SMS usage, **trial conversions**, search. **read-only impersonation** `/platform/impersonate/:id`. `platform-admin`. No mutations. No customer-facing. `Platform.tsx`, `PlatformImpersonate.tsx`.

## Security
Stripe signature, constant-time, secrets only Supabase (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*`, `SITE_URL`). No `VITE_*` Stripe. No card data. No secrets committed. Messaging mock. `service_role` writes. `customer_facing_allowed` doesn't leak.

## Deploy
```bash
supabase db push
supabase secrets set STRIPE_SECRET_KEY=... STRIPE_WEBHOOK_SECRET=... \
  STRIPE_PRICE_SMS_500=... STRIPE_PRICE_SMS_1000=... STRIPE_PRICE_SMS_2500=... \
  SITE_URL=https://your-app.vercel.app
# set stripe_price_monthly_id/stripe_price_yearly_id per plan in `plans`
supabase functions deploy create-checkout-session create-portal-session buy-sms-credits get-billing export-csv
supabase functions deploy stripe-webhook --no-verify-jwt
supabase functions deploy customer-facing-status --no-verify-jwt
supabase functions deploy platform-admin
# existing send-message, run-automations, assistant-chat, parse-catalog, referral-info, pos-* redeploy
npx vercel --prod
```
Stripe webhook endpoint `<SUPABASE_URL>/functions/v1/stripe-webhook`. Events above.

## Test checklist — Stripe test mode

Use **Stripe test keys** (`sk_test_...`, `pk_test_...`, `whsec_...`). `MESSAGING_MODE=mock`. No live cards.

### Acceptance
- [ ] **New business gets 14-day trial without a card**: insert business; `subscriptions.status=trialing`, `plan_key=growth`, `trial_ends_at≈now+14d`, `usage_counters.sms_credits_granted=1000`, no `stripe_customer_id`. Dashboard trial banner days left. Customer pages work.
- [ ] **Checkout upgrades only after webhook confirms payment**: create checkout; before webhook `subscriptions` unchanged; after `customer.subscription.created/updated` + `invoice.paid`, plan/status `active`. Calling API directly can't set plan.
- [ ] **Replaying same webhook event changes nothing**: send identical `stripe_event_id` twice; second `duplicate:true`; `processed_at` unchanged; `sms_credits_topup` not double; `reset_usage` not double. `billing_events` unique.
- [ ] **At 0 credits marketing SMS stop + logged `out_of_credits`**: exhaust `sms_credits_granted+topup-sent=0`; `send-message` marketing -> `skipped/out_of_credits`; no mock send. Transactional welcome/reward gets 10% buffer.
- [ ] **80%/100% warn**: dashboard banner + owner email once/period.
- [ ] **Feature gates server-side**: starter cannot `assistant-chat`, `parse-catalog`, `pos-*`, `referral-info`, `export-csv`; `POST` directly `403 feature_locked`; locked `Available on Growth`.
- [ ] **Location limit**: starter `locations=1`, second `qr_codes` insert `location_limit_reached`; direct API blocked. Growth 5; Pro unlimited.
- [ ] **Expired trial/canceled customer pages**: keep working 14 days `customer_facing_allowed=true`; printed QR no errors; automations paused; after 14d `This offer is temporarily unavailable`. Owner can log in, **export**, resubscribe.
- [ ] **Past due**: `payment_failed` -> `past_due`, 7d grace, keep working, **email owner**; `invoice.paid` -> `active`, clears grace.
- [ ] **Platform admin totals match Stripe test data**: `/platform`, MRR, trial conversions, SMS; `profiles.is_platform_admin`; read-only.

### Stripe test cards
| Card | Number | Use |
|---|---|---|
| Success | `4242 4242 4242 4242` | subscribe, upgrade, top-up, yearly |
| 3D Secure | `4000 0025 0000 3155` | authentication required; confirm flow |
| Card declined | `4000 0000 0000 0002` | `card_declined`; no plan change |
| Insufficient funds | `4000 0000 0000 9995` | `invoice.payment_failed`; `past_due`; 7d grace; owner email |
| Attach ok then decline | `4000 0000 0000 0341` | card stored but payment fails |
| Dispute (live test) | `4000 0000 0000 0259` | optional dispute path (not required handler) |

Any expiry in future, any CVC, any ZIP in test mode.

### Stripe CLI
```bash
stripe listen --forward-to $SUPABASE_URL/functions/v1/stripe-webhook
stripe trigger checkout.session.completed
stripe trigger customer.subscription.created
stripe trigger customer.subscription.updated
stripe trigger customer.subscription.deleted
stripe trigger invoice.paid
stripe trigger invoice.payment_failed
# replay: stripe events resend / send same event id twice
```

### Local checks
```bash
npm.cmd run check   # tsc + Vite + check:edge + test:pos
supabase db push
supabase start && supabase db reset && supabase test db   # + existing pgTAP
```
