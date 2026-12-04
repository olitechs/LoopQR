import { supabase, supabaseConfigError } from "@/lib/supabase";

export type PosProviderId =
  | "mock"
  | "square"
  | "toast"
  | "shopify"
  | "lightspeed";

export interface PosLocation {
  id: string;
  name: string;
  currency?: string;
  timezone?: string;
  status?: string;
}

export interface PosConnectionRow {
  id: string;
  business_id: string;
  provider: PosProviderId;
  status: "active" | "error" | "disconnected";
  external_account_id: string | null;
  currency: string;
  location_id: string | null;
  locations: PosLocation[];
  last_event_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  consecutive_failures: number;
  last_backfill_at: string | null;
  created_at: string;
}

export interface PosEventRow {
  id: string;
  external_id: string;
  type: "purchase" | "refund";
  total_cents: number;
  currency: string;
  location_id: string | null;
  provider_event_type: string | null;
  status: "pending" | "processing" | "processed" | "failed" | "ignored";
  matched_customer_id: string | null;
  matched_reward_id: string | null;
  attempts: number;
  next_attempt_at: string | null;
  last_error_at: string | null;
  applied_at: string | null;
  error: string | null;
  created_at: string;
  processed_at: string | null;
  customer_first_name: string | null;
}

export interface VisitRow {
  id: string;
  source: "reward_redemption" | "pos" | "manual";
  amount_cents: number | null;
  currency: string;
  location_id: string | null;
  occurred_at: string;
  pos_event_id: string | null;
}

export interface PosAuditRow {
  id: number;
  action: string;
  actor_type: "owner" | "system" | "webhook" | "cron";
  detail: Record<string, unknown>;
  created_at: string;
}

export interface PosBackfillRunRow {
  id: string;
  status: "running" | "completed" | "failed";
  since: string | null;
  until: string | null;
  events_seen: number;
  events_imported: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface PosProviderStatus {
  provider: "square";
  environment: "sandbox" | "production";
  configured: {
    application_id: boolean;
    application_secret: boolean;
    webhook_signature_key: boolean;
    oauth_ready: boolean;
    redirect_uri: string;
  };
  connection: (Omit<PosConnectionRow, "business_id" | "created_at"> & {
    webhook_url: string | null;
    created_at: string | null;
  }) | null;
  backfill_runs: PosBackfillRunRow[];
  audit: PosAuditRow[];
}

function client() {
  if (!supabase) throw new Error(supabaseConfigError);
  return supabase;
}

async function readFunctionError(error: unknown): Promise<string | null> {
  const response = (error as { context?: Response }).context;
  if (!response) return null;
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message : null;
  } catch {
    return null;
  }
}

async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().functions.invoke<T>(name, { body });
  if (error) {
    throw new Error((await readFunctionError(error)) ?? "The request failed. Try again.");
  }
  if (!data) throw new Error("The request returned no data.");
  return data;
}

export async function listPosConnections(businessId: string): Promise<PosConnectionRow[]> {
  const { data, error } = await client()
    .from("pos_connections")
    .select(
      "id, business_id, provider, status, external_account_id, currency, location_id, locations, last_event_at, last_success_at, last_error, last_error_at, consecutive_failures, last_backfill_at, created_at",
    )
    .eq("business_id", businessId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    ...row,
    currency: row.currency ?? "USD",
    locations: Array.isArray(row.locations) ? row.locations : [],
    consecutive_failures: row.consecutive_failures ?? 0,
  })) as PosConnectionRow[];
}

// --- Square / real provider -------------------------------------------------

export async function getPosStatus(businessId: string): Promise<PosProviderStatus> {
  return invoke("pos-oauth", { action: "status", business_id: businessId });
}

export async function startPosOAuth(
  businessId: string,
  provider: "square" = "square",
): Promise<{ url: string; redirect_uri: string }> {
  return invoke("pos-oauth", { action: "start", business_id: businessId, provider });
}

export async function disconnectPos(
  businessId: string,
  provider: "square" = "square",
): Promise<void> {
  await invoke("pos-oauth", { action: "disconnect", business_id: businessId, provider });
}

export async function updatePosSettings(
  businessId: string,
  input: {
    provider?: "square" | "mock";
    locationId?: string | null;
    currency?: string;
  },
): Promise<{ location_id: string | null; currency: string }> {
  if (input.provider === "mock") {
    return invoke("pos-simulate", {
      action: "update_settings",
      business_id: businessId,
      location_id: input.locationId ?? undefined,
      currency: input.currency,
    });
  }
  return invoke("pos-oauth", {
    action: "set_location",
    business_id: businessId,
    provider: input.provider ?? "square",
    location_id: input.locationId ?? undefined,
    currency: input.currency,
  });
}

export async function rotatePosCredentials(
  businessId: string,
  provider: "square" = "square",
): Promise<{ rotated: number; skipped: number; key_version: number }> {
  return invoke("pos-oauth", { action: "rotate", business_id: businessId, provider });
}

export async function retryPosEvent(
  businessId: string,
  eventId: string,
): Promise<{ result: { status: string; error?: string | null; attempts?: number | null } }> {
  return invoke("pos-retry", {
    action: "retry_event",
    business_id: businessId,
    event_id: eventId,
  });
}

export async function retryDuePosEvents(
  businessId: string,
  limit = 20,
): Promise<{ due: number; results: Array<{ status: string; error?: string | null }> }> {
  return invoke("pos-retry", {
    action: "retry_due",
    business_id: businessId,
    limit,
  });
}

export async function reconcilePos(
  businessId: string,
  options: { since?: string; until?: string; maxDays?: number } = {},
): Promise<{
  connections: number;
  results: Array<{
    connection_id: string;
    status: string;
    events_seen?: number;
    events_imported?: number;
    error?: string;
  }>;
}> {
  return invoke("pos-reconcile", {
    business_id: businessId,
    since: options.since,
    until: options.until,
    max_days: options.maxDays,
  });
}

export async function listPosAudit(businessId: string): Promise<PosAuditRow[]> {
  const { data, error } = await client()
    .from("pos_audit_log")
    .select("id, action, actor_type, detail, created_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as PosAuditRow[];
}

export async function listPosBackfillRuns(
  businessId: string,
): Promise<PosBackfillRunRow[]> {
  const { data, error } = await client()
    .from("pos_backfill_runs")
    .select(
      "id, status, since, until, events_seen, events_imported, error, started_at, finished_at",
    )
    .eq("business_id", businessId)
    .order("started_at", { ascending: false })
    .limit(10);
  if (error) throw new Error(error.message);
  return (data ?? []) as PosBackfillRunRow[];
}

export async function listSpendCurrencies(businessId: string): Promise<string[]> {
  const { data, error } = await client()
    .from("visits")
    .select("currency")
    .eq("business_id", businessId)
    .not("amount_cents", "is", null)
    .limit(1000);
  if (error) return [];
  const currencies = new Set<string>();
  for (const row of data ?? []) {
    const value = String(row.currency ?? "").toUpperCase();
    if (value) currencies.add(value);
  }
  return [...currencies].sort();
}

// --- Mock provider ----------------------------------------------------------

export async function connectMockPos(businessId: string): Promise<{
  connection: PosConnectionRow;
  webhook_url: string;
}> {
  return invoke("pos-simulate", { action: "connect", business_id: businessId });
}

export async function disconnectMockPos(businessId: string): Promise<void> {
  await invoke("pos-simulate", { action: "disconnect", business_id: businessId });
}

export interface SimulatePosInput {
  businessId: string;
  customerId?: string | null;
  amountCents: number;
  type?: "purchase" | "refund";
  rewardCode?: string | null;
  externalId?: string;
  currency?: string;
  locationId?: string | null;
}

export async function simulatePosEvent(input: SimulatePosInput): Promise<{
  duplicate: boolean;
  event?: { id: string; external_id: string; type: string; total_cents: number };
  result?: {
    status: "processed" | "failed" | "ignored";
    matchedCustomerId: string | null;
    matchedRewardId: string | null;
    error: string | null;
    attempts?: number;
    retryAt?: string | null;
  };
}> {
  return invoke("pos-simulate", {
    action: "simulate",
    business_id: input.businessId,
    customer_id: input.customerId ?? undefined,
    amount_cents: input.amountCents,
    type: input.type ?? "purchase",
    reward_code: input.rewardCode ?? undefined,
    external_id: input.externalId,
    currency: input.currency,
    location_id: input.locationId ?? undefined,
  });
}

export async function listPosEvents(businessId: string): Promise<PosEventRow[]> {
  const { data, error } = await client()
    .from("pos_events")
    .select(
      "id, external_id, type, total_cents, currency, location_id, provider_event_type, status, matched_customer_id, matched_reward_id, attempts, next_attempt_at, last_error_at, applied_at, error, created_at, processed_at, customers(first_name)",
    )
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(25);
  if (error) throw new Error(error.message);

  return (data ?? []).map((row: any) => {
    const relation = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    return {
      id: row.id,
      external_id: row.external_id,
      type: row.type,
      total_cents: row.total_cents,
      currency: row.currency,
      location_id: row.location_id ?? null,
      provider_event_type: row.provider_event_type ?? null,
      status: row.status,
      matched_customer_id: row.matched_customer_id,
      matched_reward_id: row.matched_reward_id,
      attempts: row.attempts ?? 0,
      next_attempt_at: row.next_attempt_at ?? null,
      last_error_at: row.last_error_at ?? null,
      applied_at: row.applied_at ?? null,
      error: row.error,
      created_at: row.created_at,
      processed_at: row.processed_at,
      customer_first_name: relation?.first_name ?? null,
    } as PosEventRow;
  });
}

export async function listCustomerVisits(
  businessId: string,
  customerId: string,
): Promise<VisitRow[]> {
  const { data, error } = await client()
    .from("visits")
    .select("id, source, amount_cents, currency, location_id, occurred_at, pos_event_id")
    .eq("business_id", businessId)
    .eq("customer_id", customerId)
    .order("occurred_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as VisitRow[];
}

export async function hasActivePos(businessId: string): Promise<boolean> {
  const { data, error } = await client()
    .from("pos_connections")
    .select("id")
    .eq("business_id", businessId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}
