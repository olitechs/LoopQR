// Minimal Stripe API helper. No card data touches our code. Secrets server-only.

import { constantTimeEqual, hmacSha256Hex } from "./pos/crypto.ts";

export const STRIPE_API_VERSION = "2024-12-18.acacia";

export function stripeSecretKey(): string {
  return Deno.env.get("STRIPE_SECRET_KEY")?.trim() ?? "";
}

export function stripeWebhookSecret(): string {
  return Deno.env.get("STRIPE_WEBHOOK_SECRET")?.trim() ?? "";
}

export function siteUrl(): string {
  return (Deno.env.get("SITE_URL") ?? Deno.env.get("APP_URL") ?? "").replace(/\/+$/, "");
}

function encodeForm(params: Record<string, string>): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) usp.set(key, value);
  }
  return usp.toString();
}

export async function stripeRequest(
  method: string,
  path: string,
  body?: Record<string, string>,
): Promise<Record<string, unknown>> {
  const key = stripeSecretKey();
  if (!key) throw new Error("stripe_not_configured");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Stripe-Version": STRIPE_API_VERSION,
  };
  let payload: string | undefined;
  if (body) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    payload = encodeForm(body);
  }
  const response = await fetch(`https://api.stripe.com${path}`, { method, headers, body: payload });
  const text = await response.text();
  const json = text ? JSON.parse(text) as Record<string, unknown> : {};
  if (!response.ok) {
    const err = (json.error ?? {}) as { message?: string };
    throw new Error(`stripe_api_${response.status}: ${err.message ?? text.slice(0, 200)}`);
  }
  return json;
}

// Verify Stripe-Signature: t=...,v1=...; constant-time. Rejects stale (>5min).
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret = stripeWebhookSecret(),
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",");
  let t = "";
  const v1: string[] = [];
  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k === "t") t = v ?? "";
    else if (k === "v1") v1.push(v ?? "");
  }
  if (!t || v1.length === 0) return false;
  const ts = Number(t);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
  return v1.some((sig) => constantTimeEqual(expected, sig));
}
