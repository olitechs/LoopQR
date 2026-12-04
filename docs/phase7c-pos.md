# Phase 7c — POS integration foundation (mock provider)

Phase 7c ships the POS architecture and a **mock provider only**. Square,
Toast, Shopify, and Lightspeed are shown as “Coming soon” and are not wired to
real APIs yet. Real connections are intentionally out of scope.

## What is included

- Provider contract: `supabase/functions/_shared/pos/types.ts`
- Registry (one class + one entry adds a provider): `.../pos/registry.ts`
- Mock provider: `.../pos/mock.ts`
- Real-provider stubs with OAuth/webhook TODOs: `.../pos/real.ts`
- Encrypted credentials + constant-time HMAC helpers: `.../pos/crypto.ts`
- Shared event pipeline: `.../pos/process.ts`
- Shared redemption core used by both staff redemption and POS:
  `supabase/functions/_shared/redemption.ts`
- Edge Functions:
  - `pos-webhook` — public, signature-verified, idempotent
  - `pos-simulate` — dashboard-authenticated, owners only
- Migration: `supabase/migrations/20261215000000_phase7c_pos.sql`
- Browser mirror: `src/lib/integrations/pos/index.ts`
- Dashboard data layer: `src/lib/dashboard/posApi.ts`

## Data model (additive)

- `customers.lifetime_spend_cents` (bigint, non-negative)
- `pos_connections` — one row per business/provider; `credentials_encrypted`
  and `webhook_secret` are server-only and never granted to `authenticated`
- `pos_events` — `UNIQUE (connection_id, external_id)` for idempotency
- `visits` — `source` in `reward_redemption | pos | manual`; a partial unique
  index on `pos_event_id` prevents duplicate visit rows
- `business_has_active_pos(p_slug)` — returns only a boolean for the staff screen
- `dashboard_spend_overview(...)` — average spend + repeat revenue KPIs

RLS: members can read their own business's connections/events/visits. All
writes go through Edge Functions with the service role.

## Configuration

Set these as Supabase Edge Function secrets (never in `VITE_*` variables):

| Secret | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | yes (auto) | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | yes (auto) | Server writes |
| `SUPABASE_ANON_KEY` | yes (auto) | Verifying dashboard JWTs |
| `SITE_URL` | recommended | Base URL used in review links |
| `POS_ENCRYPTION_KEY` | recommended | AES-GCM key for credentials at rest |

`POS_ENCRYPTION_KEY` falls back to `SUPABASE_SERVICE_ROLE_KEY` when unset, so
rotating it later requires re-connecting POS integrations.

`supabase/config.toml` disables JWT verification for `pos-webhook` only:

```toml
[functions.pos-webhook]
verify_jwt = false
```

## Apply + deploy

```bash
# 1. Apply the additive migration
supabase db push

# 2. Deploy the functions
#    --no-verify-jwt is the CLI equivalent of the config.toml entry above.
supabase functions deploy pos-webhook --no-verify-jwt
supabase functions deploy pos-simulate
supabase functions deploy redeem-reward

# 3. Set secrets (if not already set)
supabase secrets set POS_ENCRYPTION_KEY="<32+ random chars>"
supabase secrets set SITE_URL="https://loopqrs.vercel.app"
```

## Webhook contract

URL:

```
POST https://<project>.supabase.co/functions/v1/pos-webhook/<connection_id>
```

Headers:

```
content-type: application/json
x-loopqr-signature: <hex hmac-sha256 of the raw body>
```

The signature is computed over the exact raw request body with the
per-connection `webhook_secret`:

```js
import crypto from "node:crypto";

const body = JSON.stringify({
  external_id: "order_123",
  type: "purchase",
  occurred_at: new Date().toISOString(),
  total_cents: 2450,
  currency: "USD",
  customer_phone: "+15551234567",
  reward_code: "MJ-7K2Q", // optional
});

const signature = crypto
  .createHmac("sha256", process.env.POS_WEBHOOK_SECRET)
  .update(body)
  .digest("hex");

await fetch(`${SUPABASE_URL}/functions/v1/pos-webhook/${CONNECTION_ID}`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-loopqr-signature": signature },
  body,
});
```

Responses:

- `200` stored (or `{ duplicate: true }` on replay)
- `401 invalid_signature` — bad/missing signature
- `404 connection_not_found`
- `410 connection_disabled`
- `400 invalid_json` / `invalid_event`

The handler stores the event, returns quickly, and processes it
asynchronously via `EdgeRuntime.waitUntil`. A bad signature is rejected before
the body is parsed or logged.

## Processing rules

For a purchase with a matched customer:

1. Insert one `visits` row (`source = 'pos'`, `amount_cents = total`).
2. Increment `visit_count`, set `last_seen_at` / `last_visit_at`, and add to
   `lifetime_spend_cents`.
3. Clear queued win-back messages (the visit restarts the cycle).
4. If a reward code is present and belongs to the same customer, redeem it
   through the shared redemption core: queue review requests and qualify
   referrals exactly like the staff scanner.

Refunds subtract from lifetime spend (floored at 0) and record a negative
visit amount. Duplicate `(connection_id, external_id)` events return 200 and do
nothing twice.

## Acceptance checklist

1. **Simulate purchase** — Settings → Integrations → Test POS → Connect, then
   simulate a purchase for a customer. Event appears as `processed`; customer
   `last_visit_at` and `lifetime_spend_cents` update; a visit row exists.
2. **Win-back reset** — a queued win-back message for that customer is removed.
3. **Reward redemption** — simulate a purchase with an active reward code.
   The reward becomes `redeemed`; review requests queue; referral qualifies.
   Re-submitting the same code does not redeem twice.
4. **Duplicate event** — pass the same `external_id` twice (webhook or
   simulate). Second response is `duplicate: true`; no double counters/spend.
5. **Bad signature** — POST to the webhook with a wrong/absent signature;
   expect `401` and no `pos_events` row.
6. **Refund** — simulate a refund; lifetime spend decreases, visit amount is
   negative, and it never drops below zero.
7. **Overview** — Average spend per visit and Revenue from repeat customers
   populate; empty state shows before any paid visit exists.
8. **Customer drawer** — Visits section lists POS and redemption visits with
   source + amount.
9. **Staff screen** — `/r/:slug/staff` shows the connected-POS hint when the
   business has an active connection.
10. **Manager access** — managers see status and events but no
    connect/disconnect/simulate controls.

## Adding a real provider later

1. Implement the class in `_shared/pos/real.ts` (OAuth/API key exchange,
   signature verification, payload → `NormalizedPosEvent`).
2. Add it to `PROVIDERS` in `_shared/pos/registry.ts`.
3. Mirror the label/metadata in `src/lib/integrations/pos/index.ts`.

No dashboard, database, or webhook changes are required: provider cards are
derived from the registry and the webhook resolves providers by id.
