// Per-provider / per-connection fixed-window rate limits. Backed by the
// database so separate Edge Function isolates share the same counters.

// deno-lint-ignore no-explicit-any
type DB = any;

export interface PosRateLimitInput {
  scope: string;
  key: string;
  limit: number;
  windowSeconds: number;
}

/** Hash caller-supplied identifiers (for example an IP) before storing them. */
export async function hashRateLimitKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export interface PosRateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  /** True when the limiter table/RPC is not available (pre-migration). */
  degraded?: boolean;
}

function isMissingFunction(error: unknown): boolean {
  const value = error as { code?: string; message?: string } | null;
  if (!value) return false;
  return (
    value.code === "PGRST202" ||
    value.code === "42883" ||
    /could not find the function|does not exist/i.test(value.message ?? "")
  );
}

export async function consumePosRateLimit(
  db: DB,
  input: PosRateLimitInput,
): Promise<PosRateLimitResult> {
  if (!input.key || input.limit <= 0 || input.windowSeconds <= 0) {
    return { allowed: false, count: 0, limit: input.limit };
  }

  try {
    const { data, error } = await db.rpc("consume_pos_rate_limit", {
      p_scope: input.scope,
      p_key: input.key,
      p_limit: input.limit,
      p_window_seconds: input.windowSeconds,
    });

    if (error) {
      if (isMissingFunction(error)) {
        return { allowed: true, count: 0, limit: input.limit, degraded: true };
      }
      console.error("POS rate limit failed:", error.message);
      // Availability over strictness: a limiter outage must not drop webhooks.
      return { allowed: true, count: 0, limit: input.limit, degraded: true };
    }

    const result = data as {
      allowed?: boolean;
      count?: number;
      limit?: number;
    } | null;
    return {
      allowed: result?.allowed !== false,
      count: Number(result?.count ?? 0),
      limit: Number(result?.limit ?? input.limit),
    };
  } catch (error) {
    console.error(
      "POS rate limit failed:",
      error instanceof Error ? error.message : error,
    );
    return { allowed: true, count: 0, limit: input.limit, degraded: true };
  }
}
