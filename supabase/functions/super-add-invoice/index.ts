// super-add-invoice — platform operator invoice ledger.
// Access: profiles.is_platform_admin only.
// Actions: create | mark_paid | void
// Stripe invoices stay in Stripe; this is the manual/platform ledger.
import { z } from "npm:zod@3.24.1";

import { requirePlatformAdmin } from "../_shared/billing-auth.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  action: z.enum(["create", "mark_paid", "void"]),
  business_id: z.string().uuid().optional(),
  invoice_id: z.string().uuid().optional(),
  amount_cents: z.number().int().min(0).max(100_000_000).optional(),
  currency: z.string().trim().length(3).optional(),
  due_at: z.string().datetime().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  mark_paid: z.boolean().optional(),
});

type DB = ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await requirePlatformAdmin(req);
  if (auth instanceof Response) return auth;
  const db = auth.db;
  const userId = auth.userId;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return json({ error: "invalid_input", issues: parsed.error.flatten() }, 400);
  const input = parsed.data;

  if (input.action === "create") {
    if (!input.business_id) return json({ error: "business_id_required" }, 400);
    if (input.amount_cents === undefined) return json({ error: "amount_cents_required" }, 400);

    const { data: business } = await db
      .from("businesses")
      .select("id,name,slug")
      .eq("id", input.business_id)
      .maybeSingle<{ id: string; name: string; slug: string }>();
    if (!business) return json({ error: "not_found" }, 404);

    const { data: sub } = await db
      .from("subscriptions")
      .select("id")
      .eq("business_id", input.business_id)
      .maybeSingle<{ id: string }>();

    const now = new Date().toISOString();
    const markPaid = input.mark_paid === true;
    const { data: invoice, error } = await db
      .from("invoices")
      .insert({
        business_id: input.business_id,
        subscription_id: sub?.id ?? null,
        amount_cents: input.amount_cents,
        currency: (input.currency ?? "USD").toUpperCase(),
        status: markPaid ? "paid" : "open",
        due_at: input.due_at ?? null,
        paid_at: markPaid ? now : null,
        invoice_number: invoiceNumber(),
        notes: input.notes ?? null,
        created_by: userId,
      })
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);

    await audit(db, userId, markPaid ? "invoice.create_paid" : "invoice.create", "invoice", invoice?.id ?? null, {
      business_id: input.business_id,
      business_name: business.name,
      amount_cents: input.amount_cents,
      currency: input.currency ?? "USD",
    });
    return json({ ok: true, invoice });
  }

  if (!input.invoice_id) return json({ error: "invoice_id_required" }, 400);

  const { data: existing } = await db
    .from("invoices")
    .select("*")
    .eq("id", input.invoice_id)
    .maybeSingle<Record<string, unknown>>();
  if (!existing) return json({ error: "not_found" }, 404);

  if (input.action === "mark_paid") {
    if (existing.status === "void") return json({ error: "invoice_void" }, 409);
    const { data: invoice, error } = await db
      .from("invoices")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", input.invoice_id)
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    await audit(db, userId, "invoice.mark_paid", "invoice", input.invoice_id, {
      amount_cents: existing.amount_cents,
      business_id: existing.business_id,
    });
    return json({ ok: true, invoice });
  }

  if (input.action === "void") {
    if (existing.status === "paid") return json({ error: "invoice_already_paid" }, 409);
    const { data: invoice, error } = await db
      .from("invoices")
      .update({ status: "void" })
      .eq("id", input.invoice_id)
      .select("*")
      .maybeSingle();
    if (error) return json({ error: error.message }, 500);
    await audit(db, userId, "invoice.void", "invoice", input.invoice_id, {
      amount_cents: existing.amount_cents,
      business_id: existing.business_id,
    });
    return json({ ok: true, invoice });
  }

  return json({ error: "unknown_action" }, 400);
});

function invoiceNumber(): string {
  const now = new Date();
  const yyyymm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const suffix = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `LQ-${yyyymm}-${suffix}`;
}

async function audit(
  db: DB,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from("platform_audit_log").insert({
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    metadata,
  });
  if (error) console.error("platform_audit_log insert failed:", error.message);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
