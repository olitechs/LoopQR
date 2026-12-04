// Remaining real POS providers are intentionally stubs in Phase 7d. Square is
// live in ./square.ts. Each stub already satisfies the interface, so adding a
// real integration only touches its own file plus the registry entry.

import type {
  ConnectionResult,
  NormalizedPosEvent,
  PosConnection,
  PosProvider,
  PosProviderId,
  PosWebhookRequest,
} from "./types.ts";

function comingSoon(id: PosProviderId, label: string, oauthNote: string): PosProvider {
  return {
    id,
    label,
    description: oauthNote,
    supportsOAuth: false,
    async connect(): Promise<ConnectionResult> {
      // TODO: implement OAuth / API-key exchange here.
      throw new Error(`POS provider "${id}" is not implemented yet. ${oauthNote}`);
    },
    async disconnect(): Promise<void> {
      // TODO: revoke tokens and delete installed webhooks.
    },
    async verifyWebhook(_request: PosWebhookRequest): Promise<boolean> {
      // TODO: verify the provider's HMAC/signature header in constant time.
      return false;
    },
    parseEvent(_payload: unknown, _connection: PosConnection): NormalizedPosEvent | null {
      // TODO: map the provider payload to NormalizedPosEvent.
      return null;
    },
    async redeemAtCheckout(): Promise<void> {
      // TODO: optional checkout-side redemption.
    },
  };
}

export const toastProvider = comingSoon(
  "toast",
  "Toast",
  "Use Toast partner OAuth and register order webhooks for each restaurant location.",
);

export const shopifyProvider = comingSoon(
  "shopify",
  "Shopify",
  "Use Shopify OAuth for the shop, then register orders/create and refunds/create webhooks.",
);

export const lightspeedProvider = comingSoon(
  "lightspeed",
  "Lightspeed",
  "Use Lightspeed OAuth for the account and subscribe to sale/refund webhooks.",
);

export { squareProvider } from "./square.ts";
