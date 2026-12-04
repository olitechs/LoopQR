// export-csv (owner only; server-side feature gate csv_export). No customer-facing change.
import { requireOwner } from "../_shared/billing-auth.ts";
import { getPlan, getSubscription } from "../_shared/entitlements.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: { business_id?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const businessId = String(body.business_id ?? "").trim();
  if (!businessId) return json({ error: "business_id_required" }, 400);

  const auth = await requireOwner(req, businessId);
  if (auth instanceof Response) return auth;
  // Owner can always export data, even after trial expiry / cancellation.
  // Only the plan feature gate applies, not subscription active status.
  const sub = await getSubscription(auth.db, businessId);
  const plan = await getPlan(auth.db, sub?.plan_key ?? "starter");
  if (!(plan?.limits?.features ?? []).includes("csv_export")) {
    return json({ error: "feature_locked", message: "Available on Growth" }, 403);
  }

  const { data: customers, error } = await auth.db
    .from("customers")
    .select("id,first_name,phone,email,birthday_month,birthday_day,visit_count,created_at,consent_sms,consent_email,consent_at,consent_text,sms_opted_out,email_opted_out,opted_out_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false });
  if (error) return json({ error: "read_failed" }, 500);

  const header = ["id","first_name","phone","email","birthday_month","birthday_day","visit_count","created_at","consent_sms","consent_email","consent_at","consent_text","sms_opted_out","email_opted_out","opted_out_at"];
  const esc = (v: unknown) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [header.join(","), ...(customers ?? []).map((r) => header.map((h) => esc((r as Record<string, unknown>)[h])).join(","))];

  return new Response(lines.join("\n"), {
    headers: { ...CORS, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers.csv"`, "Cache-Control": "no-store" },
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
