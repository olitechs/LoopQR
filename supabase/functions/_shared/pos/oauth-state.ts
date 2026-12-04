// Signed OAuth state for POS providers.
//
// State is HMAC-SHA256 signed with POS_OAUTH_STATE_SECRET (falling back to the
// service-role key). It carries the business/user/provider and expires quickly,
// so a callback cannot be replayed against another tenant.

import { constantTimeEqual, hmacSha256Base64 } from "./crypto.ts";
import type { PosProviderId } from "./types.ts";

export interface PosOAuthStatePayload {
  v: 1;
  businessId: string;
  provider: PosProviderId;
  userId: string;
  redirectUri: string;
  /** Unix seconds. */
  exp: number;
  nonce: string;
}

function stateSecret(): string {
  const secret =
    Deno.env.get("POS_OAUTH_STATE_SECRET")?.trim() ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ||
    "";
  if (!secret) throw new Error("pos_oauth_state_secret_missing");
  return secret;
}

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
}

export async function signOAuthState(
  payload: PosOAuthStatePayload,
): Promise<string> {
  const body = toBase64Url(JSON.stringify(payload));
  const signature = await hmacSha256Base64(stateSecret(), body);
  return `${body}.${toBase64Url(signature)}`;
}

export async function verifyOAuthState(
  state: string,
  maxAgeSeconds = 600,
): Promise<PosOAuthStatePayload | null> {
  const [body, signature] = state.split(".");
  if (!body || !signature) return null;

  const expected = toBase64Url(await hmacSha256Base64(stateSecret(), body));
  if (!constantTimeEqual(expected, signature)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(body));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const value = parsed as Partial<PosOAuthStatePayload>;
  if (value.v !== 1) return null;
  if (!value.businessId || !value.provider || !value.userId) return null;
  if (!value.redirectUri || typeof value.exp !== "number") return null;

  const now = Math.floor(Date.now() / 1000);
  if (value.exp < now) return null;
  if (value.exp > now + maxAgeSeconds) return null;

  return value as PosOAuthStatePayload;
}
