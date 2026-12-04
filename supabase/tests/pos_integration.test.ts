// Deno integration test for the POS pipeline.
//
// Runs against a disposable local Supabase database:
//   supabase start
//   SUPABASE_TEST_URL=http://127.0.0.1:54321 \
//   SUPABASE_TEST_SERVICE_ROLE_KEY=<local service_role key> \
//   deno test --allow-env --allow-net supabase/tests/pos_integration.test.ts
//
// The test is skipped automatically when the env vars are absent, so CI can
// run it in a database job without failing on machines that only run unit
// tests.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { assert, assertEquals } from "jsr:@std/assert@1";

const url = Deno.env.get("SUPABASE_TEST_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_TEST_SERVICE_ROLE_KEY") ?? "";
const enabled = Boolean(url && serviceKey);

function db() {
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

Deno.test({
  name: "POS apply/fail/rate-limit/overview round trip",
  ignore: !enabled,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const client = db();
    const suffix = crypto.randomUUID().slice(0, 8);
    const businessId = crypto.randomUUID();
    const customerId = crypto.randomUUID();
    const connectionId = crypto.randomUUID();
    const purchaseId = crypto.randomUUID();
    const refundId = crypto.randomUUID();
    const retryId = crypto.randomUUID();
    const phone = `+1555${String(Date.now()).slice(-7)}`;

    try {
      const business = await client.from("businesses").insert({
        id: businessId,
        slug: `pos-integration-${suffix}`,
        name: "POS Integration",
        business_type: "restaurant",
      });
      assert(!business.error, business.error?.message);

      const customer = await client.from("customers").insert({
        id: customerId,
        business_id: businessId,
        first_name: "Integration",
        phone,
        visit_count: 1,
      });
      assert(!customer.error, customer.error?.message);

      const connection = await client.from("pos_connections").insert({
        id: connectionId,
        business_id: businessId,
        provider: "mock",
        status: "active",
        currency: "USD",
        location_id: "mock_main",
        locations: [{ id: "mock_main", name: "Main", currency: "USD" }],
      });
      assert(!connection.error, connection.error?.message);

      const normalized = (externalId: string, type: "purchase" | "refund", amount: number) => ({
        external_id: externalId,
        type,
        occurred_at: new Date().toISOString(),
        total_cents: amount,
        currency: "USD",
        customer_phone: phone,
        location_id: "mock_main",
      });

      const purchase = await client.from("pos_events").insert({
        id: purchaseId,
        business_id: businessId,
        connection_id: connectionId,
        external_id: "payment:integration-1",
        type: "purchase",
        total_cents: 2450,
        currency: "USD",
        location_id: "mock_main",
        provider_event_type: "mock.simulated",
        raw: normalized("payment:integration-1", "purchase", 2450),
        status: "pending",
      });
      assert(!purchase.error, purchase.error?.message);

      const applied = await client.rpc("apply_pos_event", { p_event_id: purchaseId });
      assert(!applied.error, applied.error?.message);
      assertEquals(applied.data.status, "processed");

      const appliedAgain = await client.rpc("apply_pos_event", { p_event_id: purchaseId });
      assertEquals(appliedAgain.data.duplicate, true);

      const customerAfter = await client
        .from("customers")
        .select("visit_count, lifetime_spend_cents")
        .eq("id", customerId)
        .single();
      assertEquals(customerAfter.data?.visit_count, 2);
      assertEquals(Number(customerAfter.data?.lifetime_spend_cents), 2450);

      const visitCount = await client
        .from("visits")
        .select("id", { count: "exact", head: true })
        .eq("pos_event_id", purchaseId);
      assertEquals(visitCount.count, 1);

      const refund = await client.from("pos_events").insert({
        id: refundId,
        business_id: businessId,
        connection_id: connectionId,
        external_id: "refund:integration-1",
        type: "refund",
        total_cents: 500,
        currency: "USD",
        location_id: "mock_main",
        provider_event_type: "refund.updated",
        raw: normalized("refund:integration-1", "refund", 500),
        status: "pending",
      });
      assert(!refund.error, refund.error?.message);
      await client.rpc("apply_pos_event", { p_event_id: refundId });

      const customerRefunded = await client
        .from("customers")
        .select("lifetime_spend_cents")
        .eq("id", customerId)
        .single();
      assertEquals(Number(customerRefunded.data?.lifetime_spend_cents), 1950);

      const retryEvent = await client.from("pos_events").insert({
        id: retryId,
        business_id: businessId,
        connection_id: connectionId,
        external_id: "payment:integration-retry",
        type: "purchase",
        total_cents: 100,
        currency: "USD",
        raw: normalized("payment:integration-retry", "purchase", 100),
        status: "pending",
      });
      assert(!retryEvent.error, retryEvent.error?.message);
      const failed = await client.rpc("fail_pos_event", {
        p_event_id: retryId,
        p_error: "integration_test",
        p_max_attempts: 6,
      });
      assert(!failed.error, failed.error?.message);
      assertEquals(Number(failed.data.attempts), 1);
      assert(failed.data.retry_at);

      const first = await client.rpc("consume_pos_rate_limit", {
        p_scope: "integration",
        p_key: suffix,
        p_limit: 2,
        p_window_seconds: 60,
      });
      const third = await client.rpc("consume_pos_rate_limit", {
        p_scope: "integration",
        p_key: suffix,
        p_limit: 2,
        p_window_seconds: 60,
      });
      assertEquals(first.data.allowed, true);
      assertEquals(third.data.allowed, true);

      const blocked = await client.rpc("consume_pos_rate_limit", {
        p_scope: "integration",
        p_key: suffix,
        p_limit: 2,
        p_window_seconds: 60,
      });
      assertEquals(blocked.data.allowed, false);

      const overview = await client.rpc("dashboard_spend_overview_currency", {
        p_business_id: businessId,
        p_start: new Date(Date.now() - 86_400_000).toISOString(),
        p_end: new Date(Date.now() + 86_400_000).toISOString(),
        p_currency: "USD",
      });
      assert(!overview.error, overview.error?.message);
      assertEquals(Number(overview.data.total_spend_cents), 1950);
    } finally {
      await client.from("businesses").delete().eq("id", businessId);
    }
  },
});
