// POS provider contract, shared by the browser mirror and Edge Functions.
//
// Adding a real provider means adding one class + one registry entry. The
// dashboard never imports provider internals; it only calls Edge Functions.

export type PosProviderId = "mock" | "square" | "toast" | "shopify" | "lightspeed";

export type PosEventType = "purchase" | "refund";

export interface NormalizedPosEvent {
  external_id: string;
  type: PosEventType;
  occurred_at: string;
  total_cents: number;
  currency: string;
  customer_phone?: string;
  customer_email?: string;
  reward_code?: string;
  location_id?: string;
  items?: Array<{ name: string; qty: number; price_cents: number }>;
}

export interface PosBusiness {
  id: string;
  slug?: string;
  name?: string;
  business_type?: string;
}

export interface PosConnection {
  id: string;
  business_id: string;
  provider: PosProviderId;
  status: "active" | "error" | "disconnected";
  external_account_id: string | null;
  // Server-only fields. They are present only inside Edge Functions.
  webhook_secret?: string | null;
  credentials_encrypted?: string | null;
}

export interface ConnectionResult {
  externalAccountId: string;
  credentials: Record<string, unknown>;
  webhookSecret: string;
}

export interface PosWebhookRequest {
  rawBody: string;
  headers: Headers;
  connection: PosConnection;
}

export interface PosProvider {
  id: PosProviderId;
  label: string;
  description?: string;
  /**
   * Real providers will open OAuth / API-key setup here and return the
   * credentials to encrypt at rest.
   */
  connect(
    business: PosBusiness,
    params: Record<string, unknown>,
  ): Promise<ConnectionResult>;
  disconnect(connection: PosConnection): Promise<void>;
  /**
   * Verify the provider's signature over the raw request body. Implementations
   * must compare in constant time and reject anything unsigned.
   *
   * Real providers: Square -> x-square-hmacsha256-signature,
   * Toast -> x-toast-signature, Shopify -> x-shopify-hmac-sha256,
   * Lightspeed -> provider-specific HMAC header.
   */
  verifyWebhook(request: PosWebhookRequest): Promise<boolean>;
  /** Convert the provider payload into LoopQR's normalized event. */
  parseEvent(payload: unknown, connection: PosConnection): NormalizedPosEvent | null;
  /** Optional future hook to mark the reward as used inside the POS. */
  redeemAtCheckout?(
    connection: PosConnection,
    reward: { id: string; code: string },
  ): Promise<void>;
}
