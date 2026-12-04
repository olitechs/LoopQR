// Mock POS provider. Used by "Test POS (mock)" so the full pipeline can be
// exercised without a real Square/Toast/Shopify/Lightspeed account.

import { constantTimeEqual, hmacSha256Hex, randomHex } from "./crypto.ts";
import type {
  ConnectionResult,
  NormalizedPosEvent,
  PosConnection,
  PosEventType,
  PosProvider,
  PosWebhookRequest,
} from "./types.ts";

const PROVIDER: PosProvider = {
  id: "mock",
  label: "Test POS (mock)",
  description: "Simulate purchases and refunds without a real POS account.",

  async connect(business): Promise<ConnectionResult> {
    return {
      externalAccountId: `mock_${business.id}`,
      credentials: { provider: "mock", connected_at: new Date().toISOString() },
      webhookSecret: randomHex(32),
      currency: "USD",
      locationId: "mock_main",
      locations: [
        {
          id: "mock_main",
          name: "Main location",
          currency: "USD",
          timezone: "UTC",
          status: "ACTIVE",
        },
      ],
    };
  },
  async disconnect(): Promise<void> {
    // Nothing external to revoke for the mock provider.
  },

  async verifyWebhook(request: PosWebhookRequest): Promise<boolean> {
    const secret = request.connection.webhook_secret ?? "";
    const provided =
      request.headers.get("x-loopqr-signature") ??
      request.headers.get("x-pos-signature") ??
      "";
    if (!secret || !provided) return false;
    const expected = await hmacSha256Hex(secret, request.rawBody);
    return constantTimeEqual(expected, provided.trim().toLowerCase());
  },

  parseEvent(payload: unknown): NormalizedPosEvent | null {
    if (!payload || typeof payload !== "object") return null;
    const value = payload as Record<string, unknown>;

    const externalId = typeof value.external_id === "string" ? value.external_id.trim() : "";
    const type = value.type;
    const occurredAt = typeof value.occurred_at === "string" ? value.occurred_at : "";
    const total = Number(value.total_cents);

    if (!externalId || externalId.length > 200) return null;
    if (type !== "purchase" && type !== "refund") return null;
    if (!occurredAt || Number.isNaN(Date.parse(occurredAt))) return null;
    if (!Number.isFinite(total) || total < 0 || total > 100_000_000) return null;

    const items = Array.isArray(value.items)
      ? value.items
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
          .map((item) => ({
            name: String(item.name ?? "Item").slice(0, 200),
            qty: Math.max(1, Math.round(Number(item.qty ?? 1))),
            price_cents: Math.round(Number(item.price_cents ?? 0)),
          }))
      : undefined;

    return {
      external_id: externalId,
      type: type as PosEventType,
      occurred_at: new Date(occurredAt).toISOString(),
      total_cents: Math.round(total),
      currency: String(value.currency ?? "USD").slice(0, 8).toUpperCase(),
      customer_phone: typeof value.customer_phone === "string" ? value.customer_phone : undefined,
      customer_email: typeof value.customer_email === "string" ? value.customer_email : undefined,
      reward_code: typeof value.reward_code === "string" ? value.reward_code.toUpperCase() : undefined,
      location_id: typeof value.location_id === "string" ? value.location_id : undefined,
      provider_event_type:
        typeof value.provider_event_type === "string" ? value.provider_event_type : "mock.simulated",
      items,
    };
  },

  async redeemAtCheckout(): Promise<void> {
    // TODO(mock): when a real checkout API exists, mark the reward used there.
    // The mock provider intentionally does nothing.
  },
};

export const mockPosProvider = PROVIDER;
export type { PosConnection };
