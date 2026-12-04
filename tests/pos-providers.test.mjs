// Node-based provider tests. These run without Deno or a database:
//   node --test tests/pos-providers.test.mjs
//
// Node 22+ strips TypeScript types on import, and every Deno.env read happens
// inside a function, so stubbing globalThis.Deno before importing is enough.

import test from "node:test";
import assert from "node:assert/strict";

const env = new Map();
globalThis.Deno = {
  env: {
    get: (name) => env.get(name),
  },
};

const { squareProvider } = await import(
  "../supabase/functions/_shared/pos/square.ts"
);
const { mockPosProvider } = await import(
  "../supabase/functions/_shared/pos/mock.ts"
);
const {
  decryptSecret,
  encryptSecret,
  hmacSha256Base64,
  keyVersionOf,
} = await import("../supabase/functions/_shared/pos/crypto.ts");
const { signOAuthState, verifyOAuthState } = await import(
  "../supabase/functions/_shared/pos/oauth-state.ts"
);

const connection = {
  id: "conn-1",
  business_id: "biz-1",
  provider: "square",
  status: "active",
  external_account_id: "merchant-1",
  currency: "USD",
  location_id: "LOC1",
  webhook_url:
    "https://project.supabase.co/functions/v1/pos-webhook/conn-1",
};

function paymentPayload(status = "COMPLETED") {
  return {
    merchant_id: "merchant-1",
    type: "payment.updated",
    event_id: "evt-1",
    created_at: "2026-12-04T10:00:00Z",
    data: {
      type: "payment",
      id: "pay-1",
      object: {
        id: "pay-1",
        status,
        order_id: "order-1",
        customer_id: "customer-1",
        location_id: "LOC1",
        buyer_email_address: "guest@example.com",
        total_money: { amount: 2450, currency: "USD" },
        created_at: "2026-12-04T09:59:00Z",
        updated_at: "2026-12-04T10:00:00Z",
      },
    },
  };
}

test("Square maps a completed payment to a purchase", () => {
  const event = squareProvider.parseEvent(paymentPayload(), connection);
  assert.ok(event);
  assert.equal(event.external_id, "payment:pay-1");
  assert.equal(event.type, "purchase");
  assert.equal(event.total_cents, 2450);
  assert.equal(event.currency, "USD");
  assert.equal(event.location_id, "LOC1");
  assert.equal(event.customer_email, "guest@example.com");
  assert.equal(event.provider_event_type, "payment.updated");
  assert.equal(event.metadata.square_order_id, "order-1");
  assert.equal(event.metadata.square_customer_id, "customer-1");
});

test("Square ignores non-completed payments", () => {
  assert.equal(squareProvider.parseEvent(paymentPayload("APPROVED"), connection), null);
  assert.equal(squareProvider.parseEvent(paymentPayload("CANCELED"), connection), null);
});

test("Square maps an approved refund", () => {
  const payload = {
    type: "refund.updated",
    created_at: "2026-12-04T11:00:00Z",
    data: {
      type: "refund",
      id: "refund-1",
      object: {
        id: "refund-1",
        payment_id: "pay-1",
        status: "APPROVED",
        location_id: "LOC1",
        amount_money: { amount: 500, currency: "USD" },
        created_at: "2026-12-04T11:00:00Z",
        updated_at: "2026-12-04T11:00:00Z",
      },
    },
  };
  const event = squareProvider.parseEvent(payload, connection);
  assert.ok(event);
  assert.equal(event.external_id, "refund:refund-1");
  assert.equal(event.type, "refund");
  assert.equal(event.total_cents, 500);
  assert.equal(event.metadata.square_refund_payment_id, "pay-1");
});

test("Square webhook signature uses notification URL + raw body", async () => {
  env.set("SQUARE_WEBHOOK_SIGNATURE_KEY", "square-signature-key");
  const rawBody = JSON.stringify(paymentPayload());
  const expected = await hmacSha256Base64(
    "square-signature-key",
    `${connection.webhook_url}${rawBody}`,
  );

  const ok = await squareProvider.verifyWebhook({
    rawBody,
    url: connection.webhook_url,
    headers: new Headers({ "x-square-hmacsha256-signature": expected }),
    connection,
  });
  assert.equal(ok, true);

  const bad = await squareProvider.verifyWebhook({
    rawBody,
    url: connection.webhook_url,
    headers: new Headers({ "x-square-hmacsha256-signature": "not-a-signature" }),
    connection,
  });
  assert.equal(bad, false);
});

test("Mock provider normalizes a simulated event", () => {
  const event = mockPosProvider.parseEvent(
    {
      external_id: "mock-1",
      type: "purchase",
      occurred_at: "2026-12-04T10:00:00Z",
      total_cents: 1200,
      currency: "usd",
      reward_code: "mj-7k2q",
    },
    {
      id: "conn",
      business_id: "biz",
      provider: "mock",
      status: "active",
      external_account_id: null,
    },
  );
  assert.ok(event);
  assert.equal(event.total_cents, 1200);
  assert.equal(event.currency, "USD");
  assert.equal(event.reward_code, "MJ-7K2Q");
});

test("OAuth state round-trips and rejects tampering", async () => {
  env.set("POS_OAUTH_STATE_SECRET", "a-very-long-oauth-state-secret");
  const payload = {
    v: 1,
    businessId: "11111111-1111-1111-1111-111111111111",
    provider: "square",
    userId: "22222222-2222-2222-2222-222222222222",
    redirectUri: "https://project.supabase.co/functions/v1/pos-oauth?action=callback",
    exp: Math.floor(Date.now() / 1000) + 300,
    nonce: "nonce-1",
  };
  const state = await signOAuthState(payload);
  const verified = await verifyOAuthState(state);
  assert.equal(verified?.businessId, payload.businessId);
  assert.equal(verified?.provider, "square");

  const tampered = state.slice(0, -1) + (state.endsWith("A") ? "B" : "A");
  assert.equal(await verifyOAuthState(tampered), null);
});

test("Credential keyring encrypts with the current version and decrypts old keys", async () => {
  env.set("POS_ENCRYPTION_KEYS", JSON.stringify({ 1: "old-key", 2: "new-key" }));
  env.set("POS_ENCRYPTION_KEY_VERSION", "2");

  const ciphertext = await encryptSecret("refresh-token-value");
  assert.match(ciphertext, /^v2:/);
  assert.equal(keyVersionOf(ciphertext), 2);
  assert.equal(await decryptSecret(ciphertext), "refresh-token-value");

  // A legacy v1 ciphertext must still decrypt while the old key is present.
  env.set("POS_ENCRYPTION_KEY_VERSION", "1");
  const legacy = await encryptSecret("legacy-token");
  env.set("POS_ENCRYPTION_KEY_VERSION", "2");
  assert.equal(keyVersionOf(legacy), 1);
  assert.equal(await decryptSecret(legacy), "legacy-token");
});
