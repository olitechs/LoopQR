// Edge Function: pos-oauth (public callback + authenticated actions)
//
// POST (dashboard):
//   { action: "status", business_id }
//   { action: "start", business_id, provider? }       -> { url }
//   { action: "disconnect", business_id, provider? }
//   { action: "set_location", business_id, provider?, location_id, currency? }
//   { action: "rotate", business_id, provider? }
//
// GET (provider redirect): registered as <base>/functions/v1/pos-oauth
//   Square appends ?code=...&state=...; every GET is treated as a callback.
//
// The callback is public because the provider redirects the browser to it; the
// signed state binds the callback to the owner who started the flow. JWT
// verification is disabled for this function in supabase/config.toml.

import { z } from "npm:zod@3.24.1";

import {
  getAuthUserId,
  isBusinessMember,
} from "../_shared/member-auth.ts";
import { recordPosAudit } from "../_shared/pos/audit.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import {
  currentKeyVersion,
  decryptSecret,
  encryptSecret,
  keyVersionOf,
} from "../_shared/pos/crypto.ts";
import { signOAuthState, verifyOAuthState } from "../_shared/pos/oauth-state.ts";
import { isOwnerOrAdmin } from "../_shared/pos/owner.ts";
import {
  consumePosRateLimit,
  hashRateLimitKey,
} from "../_shared/pos/rate-limit.ts";
import { getPosProvider } from "../_shared/pos/registry.ts";
import {
  squareIsConfigured,
  squareOAuthRedirectUri,
  squareWebhookIsConfigured,
} from "../_shared/pos/square.ts";
import type {
  PosConnection,
  PosLocation,
  PosProviderId,
} from "../_shared/pos/types.ts";
import {
  createServiceRoleClient,
  supabaseAnonKey,
  supabaseUrl,
} from "../_shared/service-role.ts";

// deno-lint-ignore no-explicit-any
type DB = any;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const bodySchema = z.object({
  action: z.enum(["status", "start", "disconnect", "set_location", "rotate"]),
  business_id: z.string().uuid(),
  provider: z.enum(["square", "toast", "shopify", "lightspeed"]).optional(),
  location_id: z.string().trim().min(1).max(200).optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeSiteUrl(): string {
  return (
    Deno.env.get("SITE_URL")?.trim() ||
    Deno.env.get("APP_URL")?.trim() ||
    ""
  ).replace(/\/+$/, "");
}

function redirectToSettings(params: Record<string, string>): Response {
  const site = safeSiteUrl();
  if (!site) {
    return json({ ok: Object.keys(params).length === 0, ...params }, 200);
  }
  const url = new URL(`${site}/dashboard/settings`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Response(null, {
    status: 302,
    headers: { ...CORS_HEADERS, Location: url.toString(), "Cache-Control": "no-store" },
  });
}

function providerId(value: string | undefined): PosProviderId {
  return (value ?? "square") as PosProviderId;
}

function safeConnection(connection: PosConnection) {
  return {
    id: connection.id,
    provider: connection.provider,
    status: connection.status,
    external_account_id: connection.external_account_id,
    currency: connection.currency ?? "USD",
    location_id: connection.location_id ?? null,
    locations: Array.isArray(connection.locations) ? connection.locations : [],
    webhook_url: connection.webhook_url ?? null,
    last_event_at: connection.last_event_at ?? null,
    last_success_at: connection.last_success_at ?? null,
    last_error: connection.last_error ?? null,
    last_error_at: connection.last_error_at ?? null,
    consecutive_failures: connection.consecutive_failures ?? 0,
    last_backfill_at: connection.last_backfill_at ?? null,
    created_at: connection.created_at ?? null,
  };
}

async function loadConnection(
  db: DB,
  businessId: string,
  provider: PosProviderId,
): Promise<PosConnection | null> {
  const { data } = await db
    .from("pos_connections")
    .select("*")
    .eq("business_id", businessId)
    .eq("provider", provider)
    .maybeSingle<PosConnection>();
  return data ?? null;
}

async function decryptCredentials(
  db: DB,
  connection: PosConnection,
): Promise<Record<string, unknown> | null> {
  if (!connection.credentials_encrypted) return null;
  try {
    const credentials = JSON.parse(
      await decryptSecret(connection.credentials_encrypted),
    ) as Record<string, unknown>;
    const version = keyVersionOf(connection.credentials_encrypted);
    const current = currentKeyVersion();
    if (version !== current) {
      const upgraded = await encryptSecret(JSON.stringify(credentials));
      await db
        .from("pos_connections")
        .update({
          credentials_encrypted: upgraded,
          credential_key_version: current,
        })
        .eq("id", connection.id);
    }
    return credentials;
  } catch (error) {
    console.error(
      "POS credential decrypt failed:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

function callbackUrl(): string {
  return (
    Deno.env.get("POS_OAUTH_REDIRECT_URI")?.trim() ||
    squareOAuthRedirectUri(supabaseUrl())
  );
}

async function providerStatus(db: DB, businessId: string) {
  const connection = await loadConnection(db, businessId, "square");
  const { data: backfillRuns } = await db
    .from("pos_backfill_runs")
    .select("id, status, since, until, events_seen, events_imported, error, started_at, finished_at")
    .eq("business_id", businessId)
    .order("started_at", { ascending: false })
    .limit(5);
  const { data: audit } = await db
    .from("pos_audit_log")
    .select("id, action, actor_type, detail, created_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(20);

  return {
    provider: "square",
    environment:
      (Deno.env.get("SQUARE_ENVIRONMENT")?.trim().toLowerCase() === "sandbox"
        ? "sandbox"
        : "production"),
    configured: {
      application_id: Boolean(Deno.env.get("SQUARE_APPLICATION_ID")?.trim()),
      application_secret: Boolean(
        Deno.env.get("SQUARE_APPLICATION_SECRET")?.trim(),
      ),
      webhook_signature_key: squareWebhookIsConfigured(),
      oauth_ready: squareIsConfigured(),
      redirect_uri: callbackUrl(),
    },
    connection: connection ? safeConnection(connection) : null,
    backfill_runs: backfillRuns ?? [],
    audit: audit ?? [],
  };
}

async function handleCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const errorCode = url.searchParams.get("error")?.trim() ?? "";
  if (errorCode) {
    return redirectToSettings({
      pos_error: errorCode.slice(0, 80),
      pos_provider: "square",
    });
  }

  const code = url.searchParams.get("code")?.trim() ?? "";
  const state = url.searchParams.get("state")?.trim() ?? "";
  if (!code || !state) {
    return redirectToSettings({ pos_error: "missing_code_or_state" });
  }

  const db = createServiceRoleClient();
  const callerHash = await hashRateLimitKey(
    (req.headers.get("x-forwarded-for") ?? "callback").split(",")[0].trim(),
  );
  const limit = await consumePosRateLimit(db, {
    scope: "pos_oauth_callback",
    key: callerHash,
    limit: 30,
    windowSeconds: 600,
  });
  if (!limit.allowed) {
    return redirectToSettings({ pos_error: "rate_limited" });
  }

  const payload = await verifyOAuthState(state).catch(() => null);
  if (!payload) {
    return redirectToSettings({ pos_error: "invalid_state" });
  }

  const provider = getPosProvider(payload.provider);
  if (!provider?.completeOAuth) {
    return redirectToSettings({ pos_error: "provider_not_supported" });
  }

  const { data: business } = await db
    .from("businesses")
    .select("id, slug, name, business_type")
    .eq("id", payload.businessId)
    .maybeSingle();
  if (!business) {
    return redirectToSettings({ pos_error: "business_not_found" });
  }

  try {
    const result = await provider.completeOAuth({
      code,
      redirectUri: payload.redirectUri,
      business,
    });
    const credentialsEncrypted = await encryptSecret(
      JSON.stringify(result.credentials),
    );
    const version = currentKeyVersion();
    const existing = await loadConnection(db, business.id, provider.id);
    const connectionId = existing?.id ?? crypto.randomUUID();
    const webhookUrl = `${supabaseUrl().replace(/\/+$/, "")}/functions/v1/pos-webhook/${connectionId}`;

    // Remove an old subscription before registering a new one so reconnecting
    // never leaves duplicate webhook installations behind.
    if (existing?.external_webhook_id) {
      try {
        await provider.deleteWebhook?.(
          existing,
          (await decryptCredentials(db, existing)) ?? {},
        );
      } catch (error) {
        console.warn(
          "POS old webhook cleanup failed:",
          error instanceof Error ? error.message : error,
        );
      }
    }

    let externalWebhookId: string | null = null;
    let webhookError: string | null = null;
    if (provider.registerWebhook) {
      try {
        const registration = await provider.registerWebhook(
          {
            ...(existing ?? {}),
            id: connectionId,
            business_id: business.id,
            provider: provider.id,
            status: "active",
            external_account_id: result.externalAccountId,
            currency: result.currency ?? "USD",
            location_id: result.locationId ?? null,
          } as PosConnection,
          result.credentials,
          webhookUrl,
        );
        externalWebhookId = registration?.id ?? null;
      } catch (error) {
        webhookError = error instanceof Error ? error.message : "webhook_registration_failed";
        console.error("POS webhook registration failed:", webhookError);
      }
    }

    const now = new Date().toISOString();
    const row = {
      business_id: business.id,
      provider: provider.id,
      status: "active",
      external_account_id: result.externalAccountId,
      credentials_encrypted: credentialsEncrypted,
      credential_key_version: version,
      currency: result.currency ?? "USD",
      location_id: result.locationId ?? null,
      locations: result.locations ?? [],
      webhook_url: webhookUrl,
      external_webhook_id: externalWebhookId,
      last_error: webhookError,
      last_error_at: webhookError ? now : null,
      consecutive_failures: 0,
    };

    const { error: writeError } = existing
      ? await db.from("pos_connections").update(row).eq("id", connectionId)
      : await db.from("pos_connections").insert({
          id: connectionId,
          ...row,
          created_at: now,
        });

    if (writeError) {
      console.error("POS connection write failed:", writeError.message);
      return redirectToSettings({ pos_error: "connection_write_failed" });
    }

    await recordPosAudit(db, {
      businessId: business.id,
      connectionId,
      provider: provider.id,
      action: "connection_connected",
      actorType: "owner",
      actorId: payload.userId,
      detail: {
        external_account_id: result.externalAccountId,
        currency: result.currency ?? "USD",
        location_count: result.locations?.length ?? 0,
        webhook_registered: Boolean(externalWebhookId),
        webhook_error: webhookError ? webhookError.slice(0, 160) : null,
      },
    });

    return redirectToSettings({
      pos: webhookError ? "connected_with_warning" : "connected",
      pos_provider: provider.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "oauth_failed";
    console.error("POS OAuth completion failed:", message);
    await recordPosAudit(db, {
      businessId: business.id,
      provider: provider.id,
      action: "connection_failed",
      actorType: "owner",
      actorId: payload.userId,
      detail: { error: message.slice(0, 200) },
    });
    return redirectToSettings({
      pos_error: "oauth_failed",
      pos_provider: provider.id,
    });
  }
}

async function handleAction(req: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      { error: "invalid_input", message: parsed.error.issues[0]?.message },
      400,
    );
  }
  const input = parsed.data;
  const provider = getPosProvider(providerId(input.provider));
  if (!provider) return json({ error: "unknown_provider" }, 400);

  const userId = await getAuthUserId(
    req.headers.get("authorization"),
    supabaseUrl(),
    supabaseAnonKey(),
  );
  if (!userId) return json({ error: "unauthorized" }, 401);

  const db = createServiceRoleClient();
  if (!(await isBusinessMember(db, userId, input.business_id))) {
    return json({ error: "forbidden" }, 403);
  }

  const owner = await isOwnerOrAdmin(db, userId, input.business_id);
  if (!owner && input.action !== "status") {
    return json(
      { error: "forbidden", message: "Only owners can manage POS connections." },
      403,
    );
  }

  if (input.action === "status") {
    const limit = await consumePosRateLimit(db, {
      scope: "pos_oauth_status",
      key: `${input.business_id}:${userId}`,
      limit: 120,
      windowSeconds: 60,
    });
    if (!limit.allowed) return json({ error: "rate_limited" }, 429);
    return json(await providerStatus(db, input.business_id));
  }

  const actionLimit = await consumePosRateLimit(db, {
    scope: `pos_oauth_${input.action}`,
    key: `${input.business_id}:${userId}`,
    limit: 10,
    windowSeconds: 600,
  });
  if (!actionLimit.allowed) return json({ error: "rate_limited" }, 429);

  if (input.action === "start") {
    if (provider.id !== "square") {
      return json({ error: "provider_not_supported" }, 400);
    }
    const posGate = await assertEntitlement(db, input.business_id, "pos");
    if (!posGate.allowed) {
      return json({ error: "feature_locked", message: posGate.locked_label ?? "Available on Growth" }, 403);
    }
    if (!squareIsConfigured()) {
      return json(
        {
          error: "provider_not_configured",
          message:
            "Set SQUARE_APPLICATION_ID and SQUARE_APPLICATION_SECRET before connecting Square.",
        },
        409,
      );
    }
    const redirectUri = callbackUrl();
    const state = await signOAuthState({
      v: 1,
      businessId: input.business_id,
      provider: provider.id,
      userId,
      redirectUri,
      exp: Math.floor(Date.now() / 1000) + 600,
      nonce: crypto.randomUUID(),
    });
    const started = await provider.beginOAuth?.({
      businessId: input.business_id,
      redirectUri,
      state,
    });
    if (!started?.url) return json({ error: "oauth_start_failed" }, 500);

    await recordPosAudit(db, {
      businessId: input.business_id,
      provider: provider.id,
      action: "connection_started",
      actorType: "owner",
      actorId: userId,
      detail: { redirect_uri: redirectUri },
    });
    return json({ url: started.url, redirect_uri: redirectUri });
  }

  if (input.action === "disconnect") {
    const connection = await loadConnection(db, input.business_id, provider.id);
    if (!connection) return json({ ok: true, already_disconnected: true });

    const credentials = await decryptCredentials(db, connection);
    try {
      await provider.disconnect(connection, credentials);
    } catch (error) {
      console.warn(
        "POS provider disconnect failed:",
        error instanceof Error ? error.message : error,
      );
    }

    const { error } = await db
      .from("pos_connections")
      .update({
        status: "disconnected",
        credentials_encrypted: null,
        credential_key_version: currentKeyVersion(),
        webhook_secret: null,
        external_webhook_id: null,
        webhook_url: null,
        last_error: null,
        last_error_at: null,
        consecutive_failures: 0,
      })
      .eq("id", connection.id);
    if (error) {
      console.error("POS disconnect failed:", error.message);
      return json({ error: "server_error" }, 500);
    }

    await recordPosAudit(db, {
      businessId: input.business_id,
      connectionId: connection.id,
      provider: provider.id,
      action: "connection_disconnected",
      actorType: "owner",
      actorId: userId,
    });
    return json({ ok: true });
  }

  if (input.action === "set_location") {
    const connection = await loadConnection(db, input.business_id, provider.id);
    if (!connection) return json({ error: "not_connected" }, 409);

    const locations: PosLocation[] = Array.isArray(connection.locations)
      ? connection.locations
      : [];
    const location = input.location_id
      ? locations.find((item) => item.id === input.location_id)
      : null;
    if (input.location_id && !location && locations.length > 0) {
      return json({ error: "location_not_found" }, 400);
    }

    const currency =
      input.currency ??
      location?.currency ??
      connection.currency ??
      "USD";
    const { error } = await db
      .from("pos_connections")
      .update({
        location_id: input.location_id ?? connection.location_id ?? null,
        currency,
      })
      .eq("id", connection.id);
    if (error) {
      console.error("POS location update failed:", error.message);
      return json({ error: "server_error" }, 500);
    }

    await recordPosAudit(db, {
      businessId: input.business_id,
      connectionId: connection.id,
      provider: provider.id,
      action: "connection_settings_updated",
      actorType: "owner",
      actorId: userId,
      detail: {
        location_id: input.location_id ?? connection.location_id ?? null,
        currency,
      },
    });
    return json({ ok: true, location_id: input.location_id ?? null, currency });
  }

  // rotate: re-encrypt every connection for this business with the current key.
  const { data: connections } = await db
    .from("pos_connections")
    .select("*")
    .eq("business_id", input.business_id);
  let rotated = 0;
  let skipped = 0;
  for (const connection of (connections ?? []) as PosConnection[]) {
    if (!connection.credentials_encrypted) {
      skipped += 1;
      continue;
    }
    try {
      const credentials = await decryptCredentials(db, connection);
      if (!credentials) {
        skipped += 1;
        continue;
      }
      const encrypted = await encryptSecret(JSON.stringify(credentials));
      const version = currentKeyVersion();
      await db
        .from("pos_connections")
        .update({
          credentials_encrypted: encrypted,
          credential_key_version: version,
        })
        .eq("id", connection.id);
      rotated += 1;
    } catch (error) {
      console.error(
        "POS credential rotation failed:",
        error instanceof Error ? error.message : error,
      );
      skipped += 1;
    }
  }

  await recordPosAudit(db, {
    businessId: input.business_id,
    provider: provider.id,
    action: "credentials_rotated",
    actorType: "owner",
    actorId: userId,
    detail: { rotated, skipped, key_version: currentKeyVersion() },
  });
  return json({ ok: true, rotated, skipped, key_version: currentKeyVersion() });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method === "GET") {
    // Square redirects the browser here with ?code=...&state=... appended to
    // the registered redirect URL, which itself has no query string. Treat
    // every GET as a provider callback.
    return await handleCallback(req);
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }
  return await handleAction(req);
});
