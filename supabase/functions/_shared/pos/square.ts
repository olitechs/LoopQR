// Square POS provider (Phase 7d).
//
// OAuth:          /oauth2/authorize + /oauth2/token (authorization_code,
//                 refresh_token) + /oauth2/revoke
// Webhooks:       HMAC-SHA256(notification_url + raw_body), base64, header
//                 x-square-hmacsha256-signature
// Event mapping:  payment.updated COMPLETED -> purchase
//                 refund.updated APPROVED/COMPLETED -> refund
// Enrichment:     Orders API (reward code/reference) + Customers API (phone/email)
// Reconciliation: payments + refunds list endpoints, chunked into 7-day windows
//
// Secrets are only read inside Edge Functions. Nothing here is imported by the
// browser bundle.

import { constantTimeEqual, hmacSha256Base64 } from "./crypto.ts";
import type {
  ConnectionResult,
  NormalizedPosEvent,
  PosConnection,
  PosLocation,
  PosOAuthCompleteInput,
  PosOAuthStartInput,
  PosProvider,
  PosReconcileOptions,
  PosWebhookRequest,
} from "./types.ts";

const DEFAULT_API_VERSION = "2024-10-17";
const WEBHOOK_EVENT_TYPES = [
  "payment.created",
  "payment.updated",
  "refund.created",
  "refund.updated",
];
const OAUTH_SCOPES = [
  "MERCHANT_PROFILE_READ",
  "PAYMENTS_READ",
  "ORDERS_READ",
  "CUSTOMERS_READ",
  "ITEMS_READ",
];
const REWARD_CODE = /^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function env(name: string): string {
  return Deno.env.get(name)?.trim() ?? "";
}

export type SquareEnvironment = "sandbox" | "production";

export function squareEnvironment(): SquareEnvironment {
  const value = env("SQUARE_ENVIRONMENT").toLowerCase();
  // Fail safe: Square must be explicitly switched to production after a
  // separately reviewed launch. Missing configuration always targets sandbox.
  return value === "production" ? "production" : "sandbox";
}

function squareBaseUrl(): string {
  return squareEnvironment() === "sandbox"
    ? "https://connect.squareupsandbox.com"
    : "https://connect.squareup.com";
}

function apiVersion(): string {
  return env("SQUARE_API_VERSION") || DEFAULT_API_VERSION;
}

function applicationId(): string {
  return env("SQUARE_APPLICATION_ID");
}

function applicationSecret(): string {
  return env("SQUARE_APPLICATION_SECRET");
}

function webhookSignatureKey(): string {
  return env("SQUARE_WEBHOOK_SIGNATURE_KEY");
}

export function squareIsConfigured(): boolean {
  return Boolean(applicationId() && applicationSecret());
}

export function squareWebhookIsConfigured(): boolean {
  return Boolean(webhookSignatureKey());
}

export function squareOAuthRedirectUri(supabaseUrl: string): string {
  // Square appends ?code=...&state=... itself, so the registered redirect URL
  // must not contain a query string of its own.
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/pos-oauth`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function moneyAmount(value: unknown): number | null {
  if (!isRecord(value)) return null;
  return num(value.amount);
}

function moneyCurrency(value: unknown): string {
  if (!isRecord(value)) return "";
  return str(value.currency).toUpperCase();
}

function safeIso(value: unknown, fallback?: string): string {
  const raw = str(value);
  if (raw && !Number.isNaN(Date.parse(raw))) return new Date(raw).toISOString();
  if (fallback && !Number.isNaN(Date.parse(fallback))) {
    return new Date(fallback).toISOString();
  }
  return new Date().toISOString();
}

interface SquareErrors {
  category?: string;
  code?: string;
  detail?: string;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

function squareErrorMessage(body: unknown, status: number): string {
  if (isRecord(body) && Array.isArray(body.errors)) {
    const first = body.errors[0] as SquareErrors | undefined;
    const code = str(first?.code) || str(first?.category);
    const detail = str(first?.detail);
    if (code || detail) return `square_api_${status}: ${[code, detail].filter(Boolean).join(" ")}`;
  }
  return `square_api_${status}`;
}

async function tokenRequest(
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const clientId = applicationId();
  const clientSecret = applicationSecret();
  if (!clientId || !clientSecret) {
    throw new Error("square_oauth_not_configured");
  }

  const response = await fetch(`${squareBaseUrl()}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Square-Version": apiVersion(),
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      ...params,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) throw new Error(squareErrorMessage(body, response.status));
  if (!isRecord(body)) throw new Error("square_token_invalid_response");
  return body;
}

async function squareFetch(
  credentials: Record<string, unknown>,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const token = str(credentials.access_token);
  if (!token) throw new Error("square_access_token_missing");
  const response = await fetch(`${squareBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Square-Version": apiVersion(),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = await readJson(response);
  if (!response.ok) throw new Error(squareErrorMessage(body, response.status));
  return body;
}

async function fetchLocations(
  credentials: Record<string, unknown>,
): Promise<PosLocation[]> {
  const body = await squareFetch(credentials, "/v2/locations");
  if (!isRecord(body) || !Array.isArray(body.locations)) return [];
  return body.locations
    .filter(isRecord)
    .map((location) => ({
      id: str(location.id),
      name: str(location.name) || "Location",
      currency: str(location.currency).toUpperCase() || undefined,
      timezone: str(location.timezone) || undefined,
      status: str(location.status) || undefined,
    }))
    .filter((location) => Boolean(location.id));
}

function credentialsExpireSoon(credentials: Record<string, unknown>): boolean {
  const expiresAt = str(credentials.expires_at);
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return false;
  return parsed - Date.now() < 5 * 60 * 1000;
}

async function refreshSquareCredentials(
  credentials: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const refreshToken = str(credentials.refresh_token);
  if (!refreshToken) return null;
  const body = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const accessToken = str(body.access_token);
  if (!accessToken) throw new Error("square_refresh_missing_access_token");
  return {
    ...credentials,
    access_token: accessToken,
    refresh_token: str(body.refresh_token) || refreshToken,
    expires_at: str(body.expires_at) || str(credentials.expires_at),
    merchant_id: str(body.merchant_id) || str(credentials.merchant_id),
    token_type: str(body.token_type) || str(credentials.token_type),
    refreshed_at: new Date().toISOString(),
  };
}

function rewardCodeFromOrder(order: Record<string, unknown>): string {
  const candidates: unknown[] = [
    order.reference_id,
    isRecord(order.metadata) ? order.metadata.loopqr_reward_code : undefined,
    isRecord(order.metadata) ? order.metadata.reward_code : undefined,
    isRecord(order.metadata) ? order.metadata.loopqr_reward : undefined,
    isRecord(order.metadata) ? order.metadata.reward : undefined,
  ];
  for (const candidate of candidates) {
    const value = str(candidate).trim().toUpperCase();
    if (REWARD_CODE.test(value)) return value;
  }
  return "";
}

function paymentToEvent(
  payload: Record<string, unknown>,
  object: Record<string, unknown>,
  connection: PosConnection,
): NormalizedPosEvent | null {
  const status = str(object.status).toUpperCase();
  // payment.created can arrive while a payment is still APPROVED. Only the
  // COMPLETED payment is revenue; the shared external_id dedupes created+updated.
  if (status !== "COMPLETED") return null;

  const amount =
    moneyAmount(object.total_money) ??
    moneyAmount(object.approved_money) ??
    moneyAmount(object.amount_money);
  if (amount == null || amount < 0) return null;

  const currency =
    moneyCurrency(object.total_money) ||
    moneyCurrency(object.approved_money) ||
    moneyCurrency(object.amount_money) ||
    str(connection.currency).toUpperCase() ||
    "USD";

  const id = str(object.id);
  if (!id) return null;

  return {
    external_id: `payment:${id}`,
    type: "purchase",
    occurred_at: safeIso(object.updated_at, str(object.created_at) || str(payload.created_at)),
    total_cents: Math.round(amount),
    currency,
    customer_email: str(object.buyer_email_address) || undefined,
    location_id: str(object.location_id) || connection.location_id || undefined,
    provider_event_type: str(payload.type) || "payment.updated",
    metadata: {
      square_payment_id: id,
      square_order_id: str(object.order_id) || undefined,
      square_customer_id: str(object.customer_id) || undefined,
    },
  };
}

function refundToEvent(
  payload: Record<string, unknown>,
  object: Record<string, unknown>,
  connection: PosConnection,
): NormalizedPosEvent | null {
  const status = str(object.status).toUpperCase();
  if (!["APPROVED", "COMPLETED"].includes(status)) return null;

  const amount = moneyAmount(object.amount_money);
  if (amount == null || amount < 0) return null;

  const id = str(object.id);
  if (!id) return null;
  const paymentId = str(object.payment_id);

  return {
    external_id: `refund:${id}`,
    type: "refund",
    occurred_at: safeIso(object.updated_at, str(object.created_at) || str(payload.created_at)),
    total_cents: Math.round(amount),
    currency:
      moneyCurrency(object.amount_money) ||
      str(connection.currency).toUpperCase() ||
      "USD",
    location_id: str(object.location_id) || connection.location_id || undefined,
    provider_event_type: str(payload.type) || "refund.updated",
    metadata: {
      square_refund_id: id,
      square_refund_payment_id: paymentId || undefined,
      refund_for_external_id: paymentId ? `payment:${paymentId}` : undefined,
    },
  };
}

function credentialsFor(connection: PosConnection): Record<string, unknown> {
  return connection.credentials ?? {};
}

async function enrichFromSquare(
  event: NormalizedPosEvent,
  connection: PosConnection,
): Promise<NormalizedPosEvent> {
  const credentials = credentialsFor(connection);
  if (!str(credentials.access_token)) return event;

  let next = event;
  let metadata: Record<string, unknown> = isRecord(event.metadata)
    ? { ...event.metadata }
    : {};

  // Square refund webhooks do not carry customer contact details. Look up the
  // original payment so the refund can be linked to the same customer (and to
  // the original payment event in apply_pos_event).
  if (next.type === "refund" && !next.customer_phone && !next.customer_email) {
    const paymentId = str(metadata.square_refund_payment_id);
    if (paymentId) {
      try {
        const body = await squareFetch(
          credentials,
          `/v2/payments/${encodeURIComponent(paymentId)}`,
        );
        if (isRecord(body) && isRecord(body.payment)) {
          const payment = body.payment;
          metadata = {
            ...metadata,
            square_order_id:
              metadata.square_order_id || str(payment.order_id) || undefined,
            square_customer_id:
              metadata.square_customer_id || str(payment.customer_id) || undefined,
            refund_for_external_id:
              metadata.refund_for_external_id || `payment:${paymentId}`,
          };
          next = {
            ...next,
            customer_email:
              next.customer_email || str(payment.buyer_email_address) || undefined,
            location_id: next.location_id || str(payment.location_id) || undefined,
            metadata,
          };
        }
      } catch (error) {
        console.warn(
          "Square refund payment enrichment failed:",
          error instanceof Error ? error.message : error,
        );
      }
    }
  }

  const orderId = str(metadata.square_order_id);
  const customerId = str(metadata.square_customer_id);

  if (!next.reward_code && orderId) {
    try {
      const body = await squareFetch(credentials, `/v2/orders/${encodeURIComponent(orderId)}`);
      if (isRecord(body) && isRecord(body.order)) {
        const code = rewardCodeFromOrder(body.order);
        if (code) next = { ...next, reward_code: code };
      }
    } catch (error) {
      console.warn("Square order enrichment failed:", error instanceof Error ? error.message : error);
    }
  }

  if ((!next.customer_phone || !next.customer_email) && customerId) {
    try {
      const body = await squareFetch(
        credentials,
        `/v2/customers/${encodeURIComponent(customerId)}`,
      );
      if (isRecord(body) && isRecord(body.customer)) {
        const phone = str(body.customer.phone_number);
        const email = str(body.customer.email_address);
        next = {
          ...next,
          customer_phone: next.customer_phone || phone || undefined,
          customer_email: next.customer_email || email || undefined,
        };
      }
    } catch (error) {
      console.warn(
        "Square customer enrichment failed:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  return next;
}

async function listPayments(
  credentials: Record<string, unknown>,
  connection: PosConnection,
  since: string,
  until: string,
  locationId: string | null,
): Promise<NormalizedPosEvent[]> {
  const events: NormalizedPosEvent[] = [];
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const params = new URLSearchParams({
      begin_time: since,
      end_time: until,
      limit: "100",
      sort_order: "ASC",
    });
    if (locationId) params.set("location_id", locationId);
    if (cursor) params.set("cursor", cursor);
    const body = await squareFetch(
      credentials,
      `/v2/payments?${params.toString()}`,
    );
    if (!isRecord(body)) break;
    const payments = Array.isArray(body.payments) ? body.payments : [];
    for (const payment of payments) {
      if (!isRecord(payment)) continue;
      const event = paymentToEvent({ type: "payment.updated" }, payment, connection);
      if (event) events.push(event);
    }
    cursor = str(body.cursor);
    if (!cursor) break;
  }
  return events;
}

async function listRefunds(
  credentials: Record<string, unknown>,
  connection: PosConnection,
  since: string,
  until: string,
  locationId: string | null,
): Promise<NormalizedPosEvent[]> {
  const events: NormalizedPosEvent[] = [];
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const params = new URLSearchParams({
      begin_time: since,
      end_time: until,
      limit: "100",
      sort_order: "ASC",
    });
    if (locationId) params.set("location_id", locationId);
    if (cursor) params.set("cursor", cursor);
    const body = await squareFetch(
      credentials,
      `/v2/refunds?${params.toString()}`,
    );
    if (!isRecord(body)) break;
    const refunds = Array.isArray(body.refunds) ? body.refunds : [];
    for (const refund of refunds) {
      if (!isRecord(refund)) continue;
      const event = refundToEvent({ type: "refund.updated" }, refund, connection);
      if (event) events.push(event);
    }
    cursor = str(body.cursor);
    if (!cursor) break;
  }
  return events;
}

async function deleteSquareWebhook(
  connection: PosConnection,
  credentials: Record<string, unknown>,
): Promise<void> {
  const id = connection.external_webhook_id;
  if (!id || !str(credentials.access_token)) return;
  try {
    await squareFetch(
      credentials,
      `/v2/webhooks/subscriptions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.includes("square_api_404")) throw error;
  }
}

export const squareProvider: PosProvider = {
  id: "square",
  label: "Square",
  description: "Sync Square payments, refunds, customers, and locations with OAuth.",
  supportsOAuth: true,

  async beginOAuth(input: PosOAuthStartInput): Promise<{ url: string }> {
    if (!squareIsConfigured()) throw new Error("square_oauth_not_configured");
    const url = new URL("/oauth2/authorize", squareBaseUrl());
    url.searchParams.set("client_id", applicationId());
    url.searchParams.set("scope", OAUTH_SCOPES.join(" "));
    url.searchParams.set("state", input.state);
    url.searchParams.set("redirect_uri", input.redirectUri);
    return { url: url.toString() };
  },

  async completeOAuth(input: PosOAuthCompleteInput): Promise<ConnectionResult> {
    const body = await tokenRequest({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
    });
    const accessToken = str(body.access_token);
    const merchantId = str(body.merchant_id);
    if (!accessToken || !merchantId) {
      throw new Error("square_token_missing_merchant");
    }

    const credentials: Record<string, unknown> = {
      access_token: accessToken,
      refresh_token: str(body.refresh_token) || undefined,
      expires_at: str(body.expires_at) || undefined,
      token_type: str(body.token_type) || "bearer",
      merchant_id: merchantId,
      connected_at: new Date().toISOString(),
    };

    let locations: PosLocation[] = [];
    try {
      locations = await fetchLocations(credentials);
    } catch (error) {
      console.warn(
        "Square location lookup failed:",
        error instanceof Error ? error.message : error,
      );
    }
    const primary =
      locations.find((location) => location.status === "ACTIVE") ?? locations[0];

    return {
      externalAccountId: merchantId,
      credentials,
      currency: primary?.currency ?? "USD",
      locationId: primary?.id ?? null,
      locations,
    };
  },

  async refresh(connection, credentials) {
    if (!credentialsExpireSoon(credentials)) return null;
    try {
      return await refreshSquareCredentials(credentials);
    } catch (error) {
      console.error(
        `Square token refresh failed for ${connection.id}:`,
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  },

  async disconnect(connection, credentials) {
    const creds = credentials ?? {};
    if (connection.external_webhook_id && str(creds.access_token)) {
      try {
        await deleteSquareWebhook(connection, creds);
      } catch (error) {
        console.warn(
          "Square webhook cleanup failed:",
          error instanceof Error ? error.message : error,
        );
      }
    }
    const accessToken = str(creds.access_token);
    const clientId = applicationId();
    if (accessToken && clientId) {
      try {
        await fetch(`${squareBaseUrl()}/oauth2/revoke`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Square-Version": apiVersion(),
          },
          body: JSON.stringify({
            client_id: clientId,
            access_token: accessToken,
            merchant_id: str(creds.merchant_id) || undefined,
          }),
        });
      } catch (error) {
        console.warn(
          "Square token revoke failed:",
          error instanceof Error ? error.message : error,
        );
      }
    }
  },

  async verifyWebhook(request: PosWebhookRequest): Promise<boolean> {
    const secret = webhookSignatureKey() || request.connection.webhook_secret || "";
    if (!secret) return false;
    const provided = (
      request.headers.get("x-square-hmacsha256-signature") ?? ""
    ).trim();
    if (!provided) return false;
    const notificationUrl =
      request.connection.webhook_url?.trim() || request.url.split("?")[0];
    const expected = await hmacSha256Base64(
      secret,
      `${notificationUrl}${request.rawBody}`,
    );
    return constantTimeEqual(expected, provided);
  },

  parseEvent(payload: unknown, connection: PosConnection): NormalizedPosEvent | null {
    if (!isRecord(payload)) return null;
    const type = str(payload.type);
    if (!WEBHOOK_EVENT_TYPES.includes(type)) return null;
    const data = isRecord(payload.data) ? payload.data : null;
    const object = data && isRecord(data.object) ? data.object : null;
    if (!object) return null;
    if (type.startsWith("payment.")) {
      return paymentToEvent(payload, object, connection);
    }
    if (type.startsWith("refund.")) {
      return refundToEvent(payload, object, connection);
    }
    return null;
  },

  async enrichEvent(event, connection) {
    return await enrichFromSquare(event, connection);
  },

  async reconcile(connection, credentials, options: PosReconcileOptions) {
    const untilMs = Date.parse(options.until);
    const sinceMs = Date.parse(options.since);
    if (Number.isNaN(untilMs) || Number.isNaN(sinceMs) || sinceMs >= untilMs) {
      return [];
    }

    // Square limits list windows to 31 days. Use 7-day chunks so a long
    // backfill stays well inside the limit and each request stays small.
    const events: NormalizedPosEvent[] = [];
    const seen = new Set<string>();
    const chunkMs = 7 * DAY_MS;
    for (let cursorMs = sinceMs; cursorMs < untilMs; cursorMs += chunkMs) {
      const chunkEnd = Math.min(cursorMs + chunkMs, untilMs);
      const since = new Date(cursorMs).toISOString();
      const until = new Date(chunkEnd).toISOString();
      const payments = await listPayments(
        credentials,
        connection,
        since,
        until,
        options.locationId ?? null,
      );
      const refunds = await listRefunds(
        credentials,
        connection,
        since,
        until,
        options.locationId ?? null,
      );
      // Enrichment is deliberately deferred to processPosEvent so a long
      // backfill makes one Orders/Customers call per imported event, not two.
      for (const event of [...payments, ...refunds]) {
        if (!seen.has(event.external_id)) {
          seen.add(event.external_id);
          events.push(event);
        }
      }
    }
    return events;
  },

  async registerWebhook(connection, credentials, url) {
    if (!str(credentials.access_token)) return null;
    const body = await squareFetch(credentials, "/v2/webhooks/subscriptions", {
      method: "POST",
      body: JSON.stringify({
        idempotency_key: crypto.randomUUID(),
        subscription: {
          name: `LoopQR ${connection.business_id.slice(0, 8)}`,
          event_types: WEBHOOK_EVENT_TYPES,
          notification_url: url,
          api_version: apiVersion(),
        },
      }),
    });
    if (isRecord(body) && isRecord(body.subscription)) {
      const id = str(body.subscription.id);
      if (id) return { id };
    }
    return null;
  },

  async deleteWebhook(connection, credentials) {
    await deleteSquareWebhook(connection, credentials);
  },
};
