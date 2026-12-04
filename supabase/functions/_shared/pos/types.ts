// POS provider contract, shared by the browser mirror and Edge Functions.
//
// Adding a real provider means adding one class + one registry entry. The
// dashboard never imports provider internals; it only calls Edge Functions.

export type PosProviderId = "mock" | "square" | "toast" | "shopify" | "lightspeed";

export type PosEventType = "purchase" | "refund";

export type PosConnectionStatus = "active" | "error" | "disconnected";

export interface PosLocation {
  id: string;
  name: string;
  currency?: string;
  timezone?: string;
  status?: string;
}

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
  provider_event_type?: string;
  /** Provider-specific identifiers used by enrichEvent (never shown in the UI). */
  metadata?: Record<string, unknown>;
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
  status: PosConnectionStatus;
  external_account_id: string | null;
  currency?: string | null;
  location_id?: string | null;
  locations?: PosLocation[] | null;
  webhook_url?: string | null;
  external_webhook_id?: string | null;
  credential_key_version?: number | null;
  last_event_at?: string | null;
  last_success_at?: string | null;
  last_error?: string | null;
  last_error_at?: string | null;
  consecutive_failures?: number | null;
  last_backfill_at?: string | null;
  backfill_cursor?: string | null;
  created_at?: string | null;
  // Server-only fields. They are present only inside Edge Functions.
  webhook_secret?: string | null;
  credentials_encrypted?: string | null;
  /** Decrypted credentials. Never return this object to the browser. */
  credentials?: Record<string, unknown> | null;
}

export interface ConnectionResult {
  externalAccountId: string;
  credentials: Record<string, unknown>;
  webhookSecret?: string | null;
  currency?: string;
  locationId?: string | null;
  locations?: PosLocation[];
  webhookUrl?: string | null;
  externalWebhookId?: string | null;
}

export interface PosWebhookRequest {
  rawBody: string;
  headers: Headers;
  /** Exact public URL the provider called. Square signs URL + body. */
  url: string;
  connection: PosConnection;
}

export interface PosOAuthStartInput {
  businessId: string;
  redirectUri: string;
  state: string;
}

export interface PosOAuthCompleteInput {
  code: string;
  redirectUri: string;
  business: PosBusiness;
}

export interface PosReconcileOptions {
  since: string;
  until: string;
  locationId?: string | null;
}

export interface PosProvider {
  id: PosProviderId;
  label: string;
  description?: string;
  /** True when the provider can start a real OAuth connection. */
  supportsOAuth?: boolean;

  /** Legacy/simple connection used by the mock provider. */
  connect?(
    business: PosBusiness,
    params: Record<string, unknown>,
  ): Promise<ConnectionResult>;

  beginOAuth?(input: PosOAuthStartInput): Promise<{ url: string }>;
  completeOAuth?(input: PosOAuthCompleteInput): Promise<ConnectionResult>;

  /** Refresh short-lived credentials. Return null when nothing changed. */
  refresh?(
    connection: PosConnection,
    credentials: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null>;

  disconnect(
    connection: PosConnection,
    credentials?: Record<string, unknown> | null,
  ): Promise<void>;

  /**
   * Verify the provider's signature over the raw request body. Implementations
   * must compare in constant time and reject anything unsigned.
   */
  verifyWebhook(request: PosWebhookRequest): Promise<boolean>;

  /** Convert the provider payload into LoopQR's normalized event. */
  parseEvent(
    payload: unknown,
    connection: PosConnection,
  ): NormalizedPosEvent | null;

  /**
   * Fetch customer contact details, order references, or reward codes from the
   * provider. Runs asynchronously before the atomic apply RPC. Best-effort:
   * returning the original event means the pipeline continues.
   */
  enrichEvent?(
    event: NormalizedPosEvent,
    connection: PosConnection,
  ): Promise<NormalizedPosEvent | null>;

  /** Backfill/reconciliation for events that never reached the webhook. */
  reconcile?(
    connection: PosConnection,
    credentials: Record<string, unknown>,
    options: PosReconcileOptions,
  ): Promise<NormalizedPosEvent[]>;

  /** Optional external webhook registration / cleanup. */
  registerWebhook?(
    connection: PosConnection,
    credentials: Record<string, unknown>,
    url: string,
  ): Promise<{ id: string } | null>;
  deleteWebhook?(
    connection: PosConnection,
    credentials: Record<string, unknown>,
  ): Promise<void>;

  /** Optional future hook to mark the reward as used inside the POS. */
  redeemAtCheckout?(
    connection: PosConnection,
    reward: { id: string; code: string },
  ): Promise<void>;
}
