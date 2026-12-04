# Phase 7d — Square POS provider + POS reliability hardening

Phase 7d adds a real **Square** provider on top of the Phase 7c POS pipeline,
keeps the **mock** provider, and hardens reliability: provider health, webhook
retry/replay, reconciliation/backfill, currency + multi-location handling,
credential-key versioning/rotation, audit logging, per-provider rate limits, and
Deno/CI + disposable-database tests.

> The assistant cannot log in to Supabase, has no Deno runtime, no Vercel
> access, and no real Square credentials. You apply the migration, set secrets,
> deploy Edge Functions, and redeploy the web app yourself. Nothing here needs a
> new paid service. Messaging stays in **mock/test mode**; no Square credentials
> are committed.

## What changed

### Square provider (`supabase/functions/_shared/pos/square.ts`)
- **OAuth**: `beginOAuth` -> Square `/oauth2/authorize`; `completeOAuth` -> `/oauth2/token` (`grant_type=authorization_code`); scope `MERCHANT_PROFILE_READ PAYMENTS_READ ORDERS_READ CUSTOMERS_READ ITEMS_READ`.
- **Token refresh**: `refresh_token` grant; tokens are re-encrypted and persisted; `expires_at` honored (refresh when <5 min remain). Used by event processing and reconciliation.
- **Revocation**: `disconnect` deletes any installed webhook subscription and calls `/oauth2/revoke`.
- **Webhook HMAC**: Square `x-square-hmacsha256-signature`, base64 **HMAC-SHA256** over `notification_url + raw_body`, constant-time compare; rejects unsigned requests. `notification_url` is the stored `webhook_url` (no query string).
- **Event mapping**: `payment.created`/`payment.updated` + `status=COMPLETED` -> purchase (`payment:<id>`); `refund.created`/`refund.updated` + `APPROVED|COMPLETED` -> refund (`refund:<id>`); non-terminal events ignored. `money.amount` cents; `money.currency`; `location_id`.
- **Enrichment** (async, best-effort): Orders API for reward reference/code; Customers API for phone/email; **Payments API for refunds** (refund webhooks lack customer contact) + `refund_for_external_id` -> `payment:<id>`.
- **Reward codes**: `order.reference_id`, `order.metadata.loopqr_reward_code`, `metadata.reward_code`, `metadata.loopqr_reward`, `metadata.reward`.
- **Multi-location**: `GET /v2/locations`; locations + per-location currency stored; `location_id` on every event/visit; `set_location` action.
- **Installed-webhook cleanup**: `registerWebhook` -> `POST /v2/webhooks/subscriptions` (`notification_url`, event types, `api_version`); `deleteWebhook` -> `DELETE /v2/webhooks/subscriptions/<id>`; old subscription removed on reconnect/disconnect. `external_webhook_id` stored server-side.
- **Reconciliation**: `GET /v2/payments` + `GET /v2/refunds`, 7-day chunks (Square 31-day cap), ASC, 100/page, 20 pages; dedupes by `external_id`.
- **API version**: `Square-Version` header; `SQUARE_API_VERSION` override; default `2024-10-17`. `SQUARE_ENVIRONMENT=sandbox|production`.

### Reliability
- `apply_pos_event` (`security definer`): atomic visit insert + customer counters + win-back reset + event status in one transaction; `applied_at` idempotency; `on conflict do nothing` on `visits.pos_event_id`; **refund-to-original-payment customer linkage** (`refund_for_external_id`/`square_refund_payment_id` -> `payment:<id>` matched event); `customer_not_found` -> `ignored`.
- `fail_pos_event`: exponential backoff `min(60m, 2^n)`, `attempts`, `next_attempt_at`, `max_attempts`, `last_error_at`; **never mutates already-applied events**; clears `processing_started_at`.
- `processing_started_at` on `pos_events` for **stale-claim detection** (5-min lease); claim requires `applied_at is null`.
- Connection health: `last_success_at`, `last_error`, `last_error_at`, `consecutive_failures`, `status active|error|disconnected`; `error` after 5 consecutive failures; recovered on success; event/health audit.
- **pos-retry** (`owner/admin` or cron `x-loopqr-cron-secret`): `retry_event`, `replay`, `retry_due`; due = `pending|failed` + `applied_at is null` + `next_attempt_at <= now`; force re-run resets pending.
- **pos-reconcile** (`owner/admin` or cron): refresh token before listing; insert **all** events (dedupe; cap 5000); process bounded batch (50); **rest stay pending** for retry; advance `backfill_cursor`; `pos_backfill_runs` history; `last_backfill_at`; `events_seen/imported`, `processed`, `failed`, `pending`.
- Rate limiting (`consume_pos_rate_limit`, fixed-window): `pos_webhook` 120/60s, `pos_oauth_callback` 30/600s, `pos_oauth_status` 120/60s, `pos_oauth_*` 10/600s, `pos_retry` 12/600s (60 cron), `pos_reconcile` 4/3600s (30 cron); `429 rate_limited`.
- **Audit log** `pos_audit_log` (no secrets/tokens/PII): `connection_started`, `connection_connected`, `connection_failed`, `connection_disconnected`, `connection_settings_updated`, `webhook_registered`, `webhook_rejected`, `event_processed`, `event_ignored`, `event_failed`, `event_retry_requested`, `event_duplicate`, `reward_redeemed`, `credentials_rotated`, `backfill_completed`, `backfill_failed`, `rate_limited`. RLS member-read.
- **Currency**: per-event/visit currency; `pos_connections.currency`; `dashboard_spend_overview_currency`; UI picks one currency, never sums mixed; `listSpendCurrencies`.
- **Multi-location**: `locations`, `location_id`, per-location currency; `set_location`.
- **Credential key versioning + rotation**: AES-GCM-256, `POS_ENCRYPTION_KEYS` + `POS_ENCRYPTION_KEY_VERSION`, legacy `POS_ENCRYPTION_KEY`, ciphertext `v<n>:<iv>:<ct>`, legacy `v1`, lazy re-encryption, `pos-oauth` `rotate`, `credential_key_version`. Never returned to browser. No secrets in audit/logs. Service-role only writes; safe-column browser grants.
- **Messaging stays mock/test mode**: `src/lib/integrations` `send-message` uses test channel; no new paid SMS/email. No new paid services.

### Edge functions
- `pos-webhook` (public; HMAC; no JWT) — `/functions/v1/pos-webhook/<connection_id>`.
- `pos-oauth` (public GET callback + authenticated POST; no JWT) — **registered redirect URL is `<base>/functions/v1/pos-oauth` (no query string); Square appends `?code&state`; every GET is a callback.**
  - POST `status|start|disconnect|set_location|rotate`. `start` returns signed `state` (`POS_OAUTH_STATE_SECRET`, 10-min exp, provider/business/user/redirect/nonce); callback verifies.
- `pos-retry` (no JWT; owner/admin or cron).
- `pos-reconcile` (no JWT; owner/admin or cron).
- `pos-simulate` (verify_jwt=false at platform; **in-function** `getAuthUserId` + owner/admin check; mock provider).

### DB (`supabase/migrations/20261216000000_phase7d_pos_square.sql`, additive)
Adds `pos_connections` health/currency/location/webhook/key/backfill columns; `pos_events` retry/`applied_at`/`processing_started_at`/provider/location; `visits.currency/location_id`; `pos_audit_log`, `pos_rate_limits`, `pos_backfill_runs` (+ RLS/grants/service-role); `apply_pos_event`, `fail_pos_event`, `consume_pos_rate_limit`, `dashboard_spend_overview_currency`. Requires Phase 7c first. Phase 7c `dashboard_spend_overview` remains; app falls back on `PGRST202/42883`. Phase 7c mock is preserved.

## Frontend (`src/...`)
- `src/lib/dashboard/posApi.ts` + `api.ts`: `pos-oauth`, `pos-retry`, `pos-reconcile`, `pos-simulate`; currency overview w/ fallback; `listSpendCurrencies`; safe types (no secrets); `retryDuePosEvents`, `reconcilePos`, `rotatePosCredentials`, `listPosAudit`, `listPosBackfillRuns`, `listSpendCurrencies`.
- `src/pages/dashboard/Settings.tsx`: Square card; `connectSquare`; health; location/currency selector; backfill; retry/reconcile; rotate; audit; mock UI. `src/lib/integrations/pos/index.ts` mirror; messaging mock mode.
- `src/pages/dashboard/Overview.tsx`: single-currency spend; default first; no "All currencies"; no mixed sum. `src/lib/dashboard/types.ts`.

## Square setup (manual)
1. Square Developer account; create an app (Sandbox first, then Production).
2. **Application ID** -> `SQUARE_APPLICATION_ID`; **Application secret** -> `SQUARE_APPLICATION_SECRET`. `SQUARE_ENVIRONMENT=sandbox|production`. Optional `SQUARE_API_VERSION`.
3. In Square app settings, **OAuth**, add redirect URL `<SUPABASE_URL>/functions/v1/pos-oauth` (no query string; `POS_OAUTH_REDIRECT_URI` optional override). Request scopes `MERCHANT_PROFILE_READ PAYMENTS_READ ORDERS_READ CUSTOMERS_READ ITEMS_READ`.
4. **Webhooks**: we auto-create a subscription on connect (notification `<SUPABASE_URL>/functions/v1/pos-webhook/<connection_id>`, events `payment.created payment.updated refund.created refund.updated`). Copy Square **Webhook signature key** -> `SQUARE_WEBHOOK_SIGNATURE_KEY`. Do not add a query string to the notification URL. If webhook registration fails you get `connected_with_warning`.
5. Site URL for redirects: `SITE_URL` (`APP_URL` fallback). We redirect to `<SITE_URL>/dashboard/settings?pos=connected...`.
6. **Never commit secrets**; set them with `supabase secrets set`.

## Supabase secrets (server-only; never `VITE_*`, never committed)
```
SQUARE_APPLICATION_ID=...
SQUARE_APPLICATION_SECRET=...
SQUARE_ENVIRONMENT=sandbox            # or production
# SQUARE_API_VERSION=2024-10-17
SQUARE_WEBHOOK_SIGNATURE_KEY=...      # Square webhook signature key
POS_OAUTH_STATE_SECRET=...            # long random; signs OAuth state
# POS_OAUTH_REDIRECT_URI=<SUPABASE_URL>/functions/v1/pos-oauth
POS_ENCRYPTION_KEYS={"2":"new-secret","1":"old-secret"}   # JSON keyring
POS_ENCRYPTION_KEY_VERSION=2
# POS_ENCRYPTION_KEY=...              # legacy single key (v1) fallback
# legacy fallback: SUPABASE_SERVICE_ROLE_KEY
POS_CRON_SECRET=...                   # >=16 chars; cron header value
SITE_URL=https://your-app.vercel.app
# APP_URL=https://your-app.vercel.app
SUPABASE_URL=...                      # provided by platform
SUPABASE_ANON_KEY=...                 # provided by platform
SUPABASE_SERVICE_ROLE_KEY=...         # provided by platform
```

### Key rotation
1. Add new key: `POS_ENCRYPTION_KEYS={"2":"new","1":"old"}`, `POS_ENCRYPTION_KEY_VERSION=2`. Keep old versions in keyring while old ciphertext exists. Decrypt tries `v<n>`, legacy `v1`, `POS_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Lazy re-encryption on read; `pos-oauth` `rotate` re-encrypts all. Remove old key only after `rotated` with `skipped=0`. Audit `credentials_rotated` (no secrets).

### Cron (optional; schedule externally, e.g. Supabase cron `pg_net` or GitHub Actions — no new paid service)
```
POST <SUPABASE_URL>/functions/v1/pos-retry
  headers: x-loopqr-cron-secret: <POS_CRON_SECRET>, content-type: application/json
  body: {"action":"retry_due","limit":50}
POST <SUPABASE_URL>/functions/v1/pos-reconcile
  headers: x-loopqr-cron-secret: <POS_CRON_SECRET>, content-type: application/json
  body: {"provider":"square","max_days":7}
```
Cron skips owner auth; still rate limited; `x-loopqr-cron-secret` constant-time.

## User-run deploy commands (DO NOT let the assistant run these; no Supabase/Deno/Vercel access)
```bash
# 0. Prereqs: `supabase login`, `supabase link --project-ref <PROJECT_REF>`, project-ref, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
cd /path/to/LoopQR

# 1. Phase 7c must already be applied. Then additive Phase 7d migration:
supabase db push
#   (or: supabase migration up  /  psql "$DATABASE_URL" -f supabase/migrations/20261216000000_phase7d_pos_square.sql)

# 2. Secrets (NEVER commit). Sandbox first; repeat production.
supabase secrets set \
  SQUARE_APPLICATION_ID=... \
  SQUARE_APPLICATION_SECRET=... \
  SQUARE_ENVIRONMENT=sandbox \
  SQUARE_WEBHOOK_SIGNATURE_KEY=... \
  POS_OAUTH_STATE_SECRET=... \
  'POS_ENCRYPTION_KEYS={"2":"new-secret","1":"old-secret"}' \
  POS_ENCRYPTION_KEY_VERSION=2 \
  POS_CRON_SECRET=... \
  SITE_URL=https://your-app.vercel.app

# 3. Deploy Edge Functions. JWT disabled for public/cron ones (also set in supabase/config.toml).
supabase functions deploy pos-webhook   --no-verify-jwt
supabase functions deploy pos-oauth     --no-verify-jwt
supabase functions deploy pos-retry     --no-verify-jwt
supabase functions deploy pos-reconcile --no-verify-jwt
supabase functions deploy pos-simulate
supabase functions deploy redeem-reward
# (any other functions you rely on, e.g. send-message for messaging test mode)

# 4. Frontend redeploy (Vercel). No VITE_* secrets are required; no Square keys in browser.
npx vercel --prod
# or redeploy latest in Vercel dashboard. Confirm it serves a new bundle.
```
Project `supabase/config.toml` already sets `verify_jwt=false` for `pos-webhook`, `pos-oauth`, `pos-retry`, `pos-reconcile`, and `pos-simulate`. `pos-simulate` still requires a Supabase user + owner/admin inside; `pos-oauth` POST actions still require a Supabase user + membership + owner/admin inside. `supabase db reset` for local. CI uses `supabase start` + `supabase db reset` + `supabase test db` on disposable local DB; integration uses `supabase status -o env`.

## Square OAuth + webhook flow
1. Owner clicks **Connect Square**. `pos-oauth` `start` returns signed `state` + Square authorize URL. Redirect URI `<base>/functions/v1/pos-oauth`. PKCE not required (client secret). Square appends `?code&state`.
2. Square GETs `<base>/functions/v1/pos-oauth?code=...&state=...`. `pos-oauth` (any GET = callback) verifies `state`, rate limits, `completeOAuth`, fetches locations, removes old subscription, registers new webhook, stores **encrypted** credentials + `external_webhook_id` + `webhook_url`, audit `connection_connected`, redirect `<SITE_URL>/dashboard/settings?pos=connected`.
3. Square POSTs events to `<base>/functions/v1/pos-webhook/<connection_id>`. Verify HMAC over `webhook_url + raw_body`, rate limit, persist pending idempotently, ack 200, process. Irrelevant/valid -> 200. Invalid signature -> 401 + `webhook_rejected`.
4. Refunds enriched via Payments API + linked to original `payment:<id>`. Reward redemption (`redeem-reward`) after atomic apply; messaging stays test mode.

## Retry/replay + reconciliation
```
POST pos-retry {"action":"retry_event","event_id":"...","business_id":"..."}
POST pos-retry {"action":"replay","event_id":"...","business_id":"..."}
POST pos-retry {"action":"retry_due","limit":20}
POST pos-reconcile {"business_id":"...","provider":"square","since":"ISO","until":"ISO","max_days":7}
```
Reconciliation inserts all (cap 5000), processes 50, leaves rest pending; run `pos-retry retry_due` or cron until `pending=0`. Duplicates are no-ops (`duplicate:true`).

## Currency + multi-location
Per-event + per-visit currency; connection currency; per-location currency; `dashboard_spend_overview_currency(p_currency)`. **KPIs are per one currency; never sum mixed.** UI selector picks one; `listSpendCurrencies`. Square `set_location` sets `location_id` + `currency`. Refunds reduce same currency; lifetime floor 0. No FX conversion (no new paid service); mixed-currency spend must be viewed per currency.

## Security
- Service-role only writes `pos_*`, `visits`; browser safe-column `select`. RLS member-read audit/backfill; no policies on rate limits.
- Credentials + `webhook_secret` + `external_webhook_id` + `credential_key_version` never returned to browser; never in audit/logs; service-role key not in browser.
- Square secrets server-only `supabase secrets`. `POS_OAUTH_STATE_SECRET` required. HMAC constant-time. OAuth state expiry + provider + business + owner + redirect binding. Owner/admin checks; `pos-webhook` verifies provider signature instead of JWT; `pos-oauth` GET callback uses signed state; cron `POS_CRON_SECRET` constant-time. `pos-simulate` sets `verify_jwt=false` at the platform but still rejects unauthenticated/non-owner calls inside; `pos-webhook` verifies provider signature instead of JWT; `pos-oauth` POST actions still require a Supabase user + membership + owner/admin inside.
- `safeSiteUrl` + redirect to `/dashboard/settings`. `Cache-Control: no-store`. No secrets in git/`.env`; `.env` gitignored. `supabase/config.toml` valid UTF-8 TOML; `vercel.json` UTF-8 no BOM. Two hard lines preserved: no hiding actions/tampering with oversight; never deny being AI.
- Messaging mock/test mode; no new paid services; no real Square calls in tests.

## CI + tests
- `.github/workflows/ci.yml`: `npm ci && npm run build && npm run check:edge && npm run test:pos`; Deno `deno check --config supabase/functions/deno.json <all ts>`; **`supabase start`** (not `supabase db start`) + `supabase db reset` + `supabase test db` (pgTAP); integration `supabase status -o env` + `SUPABASE_TEST_URL` + `SUPABASE_TEST_SERVICE_ROLE_KEY` + `deno test`.
- `scripts/check-edge-functions.mjs`, `supabase/functions/deno.json`.
- `tests/pos-providers.test.mjs` (mock + Square HMAC/OAuth/refresh/refund/reconcile), `supabase/tests/pos_foundation.test.sql` (schema/RPC/atomic/refund-link/fail-guard/processing_started_at/rate-limit/currency), `supabase/tests/pos_integration.test.ts`.
- Mock `npm run test:pos`, `check:edge`, `check`. Phase 7c pgTAP + 7c `dashboard_spend_overview` preserved.
- **No real Square calls in tests**; Square tested with mocked `fetch`. `POS_ENCRYPTION_*` test values. **No secrets committed.** Messaging test mode.

## Local verification (assistant-run in this environment)
```
npm.cmd run check:edge      # esbuild parse all Edge TS  -> PASSED (43 files; rerun after edits)
npm.cmd run test:pos        # Node provider tests         -> PASSED 7/7 (rerun after edits)
npm.cmd run build           # tsc + vite build             -> PASSED (chunk >500 kB warning; rerun after edits)
npm.cmd run check           # all three
```
Not runnable here: `supabase db push/reset`, `supabase test db`, `supabase functions deploy`, `deno check` (no Deno; CI), Vercel. `npm audit` Zod advisory is non-blocking.

## Remaining work / next phase
- Apply migration + deploy functions + set secrets + redeploy; verify no `PGRST205`/`PGRST202`; run CI `supabase start` + pgTAP + Deno + integration; `deno check`.
- Connect a real Square sandbox merchant; verify OAuth, signed webhook, refund linkage, reward redemption, installed-webhook cleanup, retry, reconciliation, currency, multi-location, key rotation, audit, rate limits end-to-end; verify live Vercel bundle.
- Mock/test-mode messaging stays; no real Square + no real SMS/email in tests. No new paid services.
- Optional later: Square `redeemAtCheckout`, Orders item sync, webhook replay UI, per-location KPIs, FX conversion, Square `oauth.revoked` handler, DLQ, partial refunds netting, `refunded_money`, `processing_fee`. Currency KPIs remain per-currency unless FX is added (no new paid service).
