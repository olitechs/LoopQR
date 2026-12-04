// Browser mirror of the POS provider contract.
//
// The dashboard only uses this for labels/metadata and to keep the interface in
// one place. Real connections always go through Edge Functions, so no secret is
// ever handled in the browser.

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
  /** True when the provider can start a real OAuth connection. */
  supportsOAuth?: boolean;
  /** True when the provider is live (not "Coming soon"). */
  available?: boolean;
  connect(business: PosBusiness, params: Record<string, unknown>): Promise<ConnectionResult>;
  disconnect(connection: PosConnection): Promise<void>;
  verifyWebhook(request: PosWebhookRequest): Promise<boolean>;
  parseEvent(payload: unknown, connection: PosConnection): NormalizedPosEvent | null;
  redeemAtCheckout?(
    connection: PosConnection,
    reward: { id: string; code: string },
  ): Promise<void>;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const mockProvider: PosProvider = {
  id: "mock",
  label: "Test POS (mock)",
  description: "Simulate purchases and refunds without a real POS account.",
  async connect() {
    // The real connection is created server-side by pos-simulate.
    throw new Error("Mock POS connections are created by the server.");
  },
  async disconnect() {
    // no-op: server-side
  },
  async verifyWebhook({ rawBody, headers, connection }) {
    const secret = connection.webhook_secret ?? "";
    const provided =
      headers.get("x-loopqr-signature") ?? headers.get("x-pos-signature") ?? "";
    if (!secret || !provided) return false;
    return constantTimeEqual(await hmacSha256Hex(secret, rawBody), provided.toLowerCase());
  },
  parseEvent(payload) {
    if (!payload || typeof payload !== "object") return null;
    const value = payload as Record<string, unknown>;
    if (typeof value.external_id !== "string") return null;
    if (value.type !== "purchase" && value.type !== "refund") return null;
    if (typeof value.occurred_at !== "string") return null;
    if (!Number.isFinite(Number(value.total_cents))) return null;
    return {
      external_id: value.external_id,
      type: value.type,
      occurred_at: value.occurred_at,
      total_cents: Math.round(Number(value.total_cents)),
      currency: String(value.currency ?? "USD"),
      customer_phone: typeof value.customer_phone === "string" ? value.customer_phone : undefined,
      customer_email: typeof value.customer_email === "string" ? value.customer_email : undefined,
      reward_code: typeof value.reward_code === "string" ? value.reward_code : undefined,
    };
  },
};

function comingSoon(id: PosProviderId, label: string, description: string): PosProvider {
  return {
    id,
    label,
    description,
    async connect() {
      // TODO: server-side OAuth for this provider.
      throw new Error(`${label} is not available yet.`);
    },
    async disconnect() {},
    async verifyWebhook() {
      // TODO: verify the provider signature server-side.
      return false;
    },
    parseEvent() {
      // TODO: map the provider payload server-side.
      return null;
    },
  };
}

const squareProvider: PosProvider = {
  id: "square",
  label: "Square",
  description: "Connect Square with OAuth to sync payments, refunds, customers, and locations.",
  supportsOAuth: true,
  available: true,
  async connect() {
    throw new Error("Square connections are created server-side with OAuth.");
  },
  async disconnect() {
    // Server-side via the pos-oauth Edge Function.
  },
  async verifyWebhook() {
    return false;
  },
  parseEvent() {
    return null;
  },
};

const PROVIDERS: Record<PosProviderId, PosProvider> = {
  mock: mockProvider,
  square: squareProvider,
  toast: comingSoon("toast", "Toast", "Restaurant checks log visits and spend."),
  shopify: comingSoon("shopify", "Shopify", "Online orders count toward loyalty."),
  lightspeed: comingSoon("lightspeed", "Lightspeed", "Retail sales update customer spend."),
};

export function getPosProvider(id: string): PosProvider | null {
  return PROVIDERS[id as PosProviderId] ?? null;
}

export function listPosProviders(): PosProvider[] {
  return Object.values(PROVIDERS);
}

// Derived from the registry: adding a provider only needs a class + entry.
export const FUTURE_POS_PROVIDERS = listPosProviders()
  .filter((provider) => provider.id !== "mock" && !provider.available)
  .map((provider) => ({
    id: provider.id,
    label: provider.label,
    description: provider.description ?? "More partners arrive over time.",
  }));

export const AVAILABLE_POS_PROVIDERS = listPosProviders().filter(
  (provider) => provider.available,
);
