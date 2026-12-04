// HMAC-SHA256 dashboard token for the guest loyalty card.
// token = HMAC-SHA256(customerId + '|' + expiresAt ISO, DASHBOARD_TOKEN_SECRET) hex.
// Never exposed via anon key. No hard-coded secret.

import { createHmac, timingSafeEqual } from "node:crypto";

export const DASHBOARD_TOKEN_TTL_DAYS = 90;

function secret(): string {
  const value = Deno.env.get("DASHBOARD_TOKEN_SECRET")?.trim() ?? "";
  if (!value) throw new Error("DASHBOARD_TOKEN_SECRET is required.");
  return value;
}

function payloadFor(customerId: string, expiresAtIso: string): string {
  return `${customerId}|${expiresAtIso}`;
}

function hmacHex(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

export function generateDashboardToken(customerId: string): {
  token: string;
  expiresAt: Date;
} {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + DASHBOARD_TOKEN_TTL_DAYS);
  const payload = payloadFor(customerId, expiresAt.toISOString());
  return { token: hmacHex(payload), expiresAt };
}

export function verifyDashboardToken(
  token: string,
  customerId: string,
  expiresAt: Date,
): boolean {
  if (!token || token.length !== 64) return false;
  if (Number.isNaN(expiresAt.getTime())) return false;
  if (new Date() > expiresAt) return false;

  const payload = payloadFor(customerId, expiresAt.toISOString());
  const expected = hmacHex(payload);

  // Constant-time comparison. Both are 32-byte hex values.
  let providedBuf: Buffer;
  let expectedBuf: Buffer;
  try {
    providedBuf = Buffer.from(token, "hex");
    expectedBuf = Buffer.from(expected, "hex");
  } catch {
    return false;
  }
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}
