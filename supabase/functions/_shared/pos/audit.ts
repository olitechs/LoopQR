// POS audit log. Detail must never contain tokens, secrets, phone numbers, or
// email addresses; callers pass only ids, counts, and error classes.

// deno-lint-ignore no-explicit-any
type DB = any;

export type PosAuditActor = "owner" | "system" | "webhook" | "cron";

export interface PosAuditInput {
  businessId: string;
  connectionId?: string | null;
  provider?: string | null;
  action: string;
  actorType: PosAuditActor;
  actorId?: string | null;
  detail?: Record<string, unknown>;
}

export async function recordPosAudit(
  db: DB,
  input: PosAuditInput,
): Promise<void> {
  try {
    const { error } = await db.from("pos_audit_log").insert({
      business_id: input.businessId,
      connection_id: input.connectionId ?? null,
      provider: input.provider ?? null,
      action: input.action,
      actor_type: input.actorType,
      actor_id: input.actorId ?? null,
      detail: input.detail ?? {},
    });
    if (error) {
      // Audit is best-effort: never fail a webhook or connection action for it.
      console.error("POS audit insert failed:", error.message);
    }
  } catch (error) {
    console.error(
      "POS audit insert failed:",
      error instanceof Error ? error.message : error,
    );
  }
}
