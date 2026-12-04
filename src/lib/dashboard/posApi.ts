import { supabase, supabaseConfigError } from "@/lib/supabase";

export interface PosConnectionRow {
  id: string;
  business_id: string;
  provider: "mock" | "square" | "toast" | "shopify" | "lightspeed";
  status: "active" | "error" | "disconnected";
  external_account_id: string | null;
  last_event_at: string | null;
  created_at: string;
}

export interface PosEventRow {
  id: string;
  external_id: string;
  type: "purchase" | "refund";
  total_cents: number;
  currency: string;
  status: "pending" | "processing" | "processed" | "failed" | "ignored";
  matched_customer_id: string | null;
  matched_reward_id: string | null;
  error: string | null;
  created_at: string;
  processed_at: string | null;
  customer_first_name: string | null;
}

export interface VisitRow {
  id: string;
  source: "reward_redemption" | "pos" | "manual";
  amount_cents: number | null;
  occurred_at: string;
  pos_event_id: string | null;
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
    .select("id, business_id, provider, status, external_account_id, last_event_at, created_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as PosConnectionRow[];
}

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
}

export async function simulatePosEvent(input: SimulatePosInput): Promise<{
  duplicate: boolean;
  event?: { id: string; external_id: string; type: string; total_cents: number };
  result?: {
    status: "processed" | "failed" | "ignored";
    matchedCustomerId: string | null;
    matchedRewardId: string | null;
    error: string | null;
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
  });
}

export async function listPosEvents(businessId: string): Promise<PosEventRow[]> {
  const { data, error } = await client()
    .from("pos_events")
    .select(
      "id, external_id, type, total_cents, currency, status, matched_customer_id, matched_reward_id, error, created_at, processed_at, customers(first_name)",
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
      status: row.status,
      matched_customer_id: row.matched_customer_id,
      matched_reward_id: row.matched_reward_id,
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
    .select("id, source, amount_cents, occurred_at, pos_event_id")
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
