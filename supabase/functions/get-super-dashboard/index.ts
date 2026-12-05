// get-super-dashboard — platform operator read API.
// Access: Supabase Auth user with profiles.is_platform_admin = true.
// Uses the service role for aggregates; returns no secrets (staff PIN hashes,
// API keys, tokens) and no customer phone/email.
import { requirePlatformAdmin } from "../_shared/billing-auth.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUSINESS_COLUMNS =
  "id,slug,name,logo_url,brand_color,business_type,headline,created_at,timezone,sms_enabled,email_enabled,quiet_start,quiet_end,google_place_id,tripadvisor_url,yelp_url,review_platforms,owner_email,owner_notify_low_ratings,staff_pin_changed_at,suspended,suspended_at";

type Plan = {
  id: string;
  key: string;
  name: string;
  price_monthly_cents: number;
  price_yearly_cents: number;
  stripe_price_monthly_id: string | null;
  stripe_price_yearly_id: string | null;
  limits: Record<string, unknown>;
  active: boolean;
};

type Subscription = {
  id: string;
  business_id: string;
  plan_key: string;
  status: string;
  billing_cycle: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  grace_period_ends_at: string | null;
  customer_grace_until: string | null;
  notes: string | null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = await requirePlatformAdmin(req);
  if (auth instanceof Response) return auth;
  const db = auth.db;

  let body: { action?: string; search?: string; business_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    // empty body is fine
  }

  const action = body.action ?? "dashboard";
  if (action === "dashboard" || action === "list") {
    return json(await dashboard(db, body.search ?? ""));
  }
  if (action === "business_detail") {
    if (!body.business_id) return json({ error: "business_id_required" }, 400);
    return json(await businessDetail(db, String(body.business_id)));
  }
  if (action === "invoices") {
    return json(await invoices(db));
  }
  if (action === "messaging") {
    return json(await messaging(db));
  }
  if (action === "audit") {
    return json(await audit(db));
  }
  return json({ error: "unknown_action" }, 400);
});

async function dashboard(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>, search: string) {
  const [bizRes, subRes, planRes, usageRes, customerRes, invoiceRes] = await Promise.all([
    db.from("businesses").select(BUSINESS_COLUMNS).order("created_at", { ascending: false }),
    db.from("subscriptions").select("*"),
    db.from("plans").select("*"),
    db.from("usage_counters").select("business_id,sms_sent,email_sent,period_start").order("period_start", { ascending: false }),
    db.from("customers").select("business_id"),
    db.from("invoices").select("amount_cents,status,paid_at,created_at"),
  ]);

  const plans = (planRes.data ?? []) as Plan[];
  const subscriptions = (subRes.data ?? []) as Subscription[];
  const planByKey = new Map(plans.map((p) => [p.key, p]));
  const subByBusiness = new Map(subscriptions.map((s) => [s.business_id, s]));

  const latestUsage = new Map<string, { sms_sent: number; email_sent: number; period_start: string }>();
  for (const row of (usageRes.data ?? []) as Array<{ business_id: string; sms_sent: number; email_sent: number; period_start: string }>) {
    if (!latestUsage.has(row.business_id)) latestUsage.set(row.business_id, row);
  }

  const customerCounts = new Map<string, number>();
  for (const row of (customerRes.data ?? []) as Array<{ business_id: string }>) {
    customerCounts.set(row.business_id, (customerCounts.get(row.business_id) ?? 0) + 1);
  }

  const needle = search.trim().toLowerCase();
  const rows: Array<Record<string, unknown> & { sms_sent: number; suspended?: boolean }> = ((bizRes.data ?? []) as Array<Record<string, unknown>>)
    .map((biz) => {
      const id = String(biz.id);
      const sub = subByBusiness.get(id) ?? null;
      const plan = sub ? planByKey.get(sub.plan_key) ?? null : null;
      const usage = latestUsage.get(id);
      return {
        ...biz,
        plan_key: sub?.plan_key ?? null,
        plan_name: plan?.name ?? null,
        plan_price_monthly_cents: plan?.price_monthly_cents ?? 0,
        status: sub?.status ?? null,
        billing_cycle: sub?.billing_cycle ?? null,
        trial_ends_at: sub?.trial_ends_at ?? null,
        current_period_end: sub?.current_period_end ?? null,
        cancel_at_period_end: sub?.cancel_at_period_end ?? false,
        mrr_cents: mrrCents(sub, plan),
        customer_count: customerCounts.get(id) ?? 0,
        sms_sent: usage?.sms_sent ?? 0,
        email_sent: usage?.email_sent ?? 0,
        trial_converted: trialConverted(sub),
      };
    })
    .filter((row) => {
      if (!needle) return true;
      return (
        String((row as unknown as Record<string, unknown>).name ?? "").toLowerCase().includes(needle) ||
        String((row as unknown as Record<string, unknown>).slug ?? "").toLowerCase().includes(needle) ||
        String(row.plan_key ?? "").toLowerCase().includes(needle) ||
        String(row.status ?? "").toLowerCase().includes(needle)
      );
    });

  const activeSubscriptions = subscriptions.filter((s) => s.status === "active").length;
  const trialingSubscriptions = subscriptions.filter((s) => s.status === "trialing").length;
  const mrr = subscriptions.reduce((sum, sub) => sum + mrrCents(sub, planByKey.get(sub.plan_key) ?? null), 0);

  const now = Date.now();
  const expiringTrials = subscriptions
    .filter((s) => {
      if (s.status !== "trialing" || !s.trial_ends_at) return false;
      const end = Date.parse(s.trial_ends_at);
      return Number.isFinite(end) && end - now <= 14 * 86400000;
    })
    .map((s) => {
      const biz = ((bizRes.data ?? []) as Array<Record<string, unknown>>).find((b) => b.id === s.business_id);
      const plan = planByKey.get(s.plan_key);
      const daysLeft = s.trial_ends_at ? Math.ceil((Date.parse(s.trial_ends_at) - now) / 86400000) : null;
      return {
        business_id: s.business_id,
        business_name: biz?.name ?? "Business",
        business_slug: biz?.slug ?? "",
        plan_name: plan?.name ?? s.plan_key,
        trial_ends_at: s.trial_ends_at,
        days_left: daysLeft,
      };
    })
    .sort((a, b) => (a.days_left ?? 999) - (b.days_left ?? 999));

  const planDist = plans.map((p) => ({
    key: p.key,
    name: p.name,
    count: subscriptions.filter((s) => s.plan_key === p.key).length,
    active: p.active,
  }));

  return {
    stats: {
      total_businesses: rows.length,
      active_subscriptions: activeSubscriptions,
      trialing_subscriptions: trialingSubscriptions,
      mrr_cents: mrr,
      total_customers: (customerRes.data ?? []).length,
      total_sms_sent: rows.reduce((sum, r) => sum + r.sms_sent, 0),
      suspended_businesses: rows.filter((r) => r.suspended === true).length,
    },
    businesses: rows,
    plans,
    plan_dist: planDist,
    expiring_trials: expiringTrials,
    mrr_history: mrrHistory((invoiceRes.data ?? []) as Array<{ amount_cents: number; status: string; paid_at: string | null; created_at: string }>),
    alerts: [
      {
        key: "messaging_mock",
        title: "Messaging provider mode",
        description: `MESSAGING_MODE=${Deno.env.get("MESSAGING_MODE") ?? "mock"} · TEST_MODE=${Deno.env.get("TEST_MODE") ?? "true"}`,
        severity: (Deno.env.get("MESSAGING_MODE") ?? "mock") === "live" ? "info" : "warning",
      },
      {
        key: "admin_qr",
        title: "/admin/qr is not in this bundle",
        description: "Legacy QR admin route is not part of the authenticated super-admin area.",
        severity: "info",
      },
    ],
    messaging_mode: Deno.env.get("MESSAGING_MODE") ?? "mock",
    test_mode: Deno.env.get("TEST_MODE") ?? "true",
  };
}

async function businessDetail(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>, businessId: string) {
  const [bizRes, subRes, planRes, usageRes, customerRes, qrRes, scanRes, rewardRes, invoiceRes] = await Promise.all([
    db.from("businesses").select(BUSINESS_COLUMNS).eq("id", businessId).maybeSingle(),
    db.from("subscriptions").select("*").eq("business_id", businessId).maybeSingle(),
    db.from("plans").select("*").order("price_monthly_cents", { ascending: true }),
    db.from("usage_counters").select("*").eq("business_id", businessId).order("period_start", { ascending: false }).limit(6),
    db.from("customers").select("id,first_name,visit_count,last_seen_at,last_visit_at,created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(100),
    db.from("qr_codes").select("id", { count: "exact", head: true }).eq("business_id", businessId),
    db.from("scans").select("id", { count: "exact", head: true }).eq("business_id", businessId),
    db.from("rewards").select("status").eq("business_id", businessId),
    db.from("invoices").select("*").eq("business_id", businessId).order("created_at", { ascending: false }),
  ]);

  if (bizRes.error || !bizRes.data) return { error: "not_found" };

  const plans = (planRes.data ?? []) as Plan[];
  const subscription = (subRes.data ?? null) as Subscription | null;
  const plan = subscription ? plans.find((p) => p.key === subscription.plan_key) ?? null : null;
  const rewards = (rewardRes.data ?? []) as Array<{ status: string }>;

  return {
    business: bizRes.data,
    subscription,
    plan,
    plans,
    usage: usageRes.data ?? [],
    customers: customerRes.data ?? [],
    invoices: invoiceRes.data ?? [],
    counts: {
      customers: (customerRes.data ?? []).length,
      qr_codes: qrRes.count ?? 0,
      scans: scanRes.count ?? 0,
      rewards_issued: rewards.length,
      rewards_redeemed: rewards.filter((r) => r.status === "redeemed").length,
    },
  };
}

async function invoices(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>) {
  const [invoiceRes, bizRes] = await Promise.all([
    db.from("invoices").select("*").order("created_at", { ascending: false }).limit(500),
    db.from("businesses").select("id,name,slug").order("name", { ascending: true }),
  ]);
  const names = new Map(((bizRes.data ?? []) as Array<{ id: string; name: string; slug: string }>).map((b) => [b.id, b]));
  return {
    invoices: ((invoiceRes.data ?? []) as Array<Record<string, unknown>>).map((invoice) => ({
      ...invoice,
      business: names.get(String(invoice.business_id)) ?? null,
    })),
    businesses: bizRes.data ?? [],
  };
}

async function messaging(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>) {
  const [logRes, bizRes] = await Promise.all([
    db.from("message_log").select("id,business_id,customer_id,automation_key,channel,status,skip_reason,error,created_at,sent_at,attempts").order("created_at", { ascending: false }).limit(200),
    db.from("businesses").select("id,name,slug").order("name", { ascending: true }),
  ]);
  const logs = (logRes.data ?? []) as Array<Record<string, unknown>>;
  const names = new Map(((bizRes.data ?? []) as Array<{ id: string; name: string; slug: string }>).map((b) => [b.id, b]));

  const stats = { total: logs.length, queued: 0, sent: 0, failed: 0, skipped: 0, sms: 0, email: 0 };
  for (const log of logs) {
    const status = String(log.status);
    if (status === "queued") stats.queued += 1;
    else if (status === "sent") stats.sent += 1;
    else if (status === "failed") stats.failed += 1;
    else if (status === "skipped") stats.skipped += 1;
    if (log.channel === "sms") stats.sms += 1;
    if (log.channel === "email") stats.email += 1;
  }

  return {
    mode: Deno.env.get("MESSAGING_MODE") ?? "mock",
    test_mode: Deno.env.get("TEST_MODE") ?? "true",
    allowlist: Deno.env.get("TEST_ALLOWLIST") ?? "",
    stats,
    recent: logs.map((log) => ({
      ...log,
      business: names.get(String(log.business_id)) ?? null,
    })),
  };
}

async function audit(db: ReturnType<typeof import("../_shared/service-role.ts").createServiceRoleClient>) {
  const { data: rows } = await db
    .from("platform_audit_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  const actorIds = Array.from(new Set(((rows ?? []) as Array<{ actor_id: string | null }>).map((r) => r.actor_id).filter(Boolean))) as string[];
  let names = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: profiles } = await db.from("profiles").select("id,display_name").in("id", actorIds);
    names = new Map(((profiles ?? []) as Array<{ id: string; display_name: string | null }>).map((p) => [p.id, p.display_name ?? "Admin"]));
  }
  return {
    rows: ((rows ?? []) as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      actor_name: row.actor_id ? names.get(String(row.actor_id)) ?? "Admin" : "System",
    })),
  };
}

function mrrCents(sub: Subscription | null, plan: Plan | null): number {
  if (!sub || !plan) return 0;
  if (sub.status !== "active" && sub.status !== "past_due" && sub.status !== "paused") return 0;
  if (sub.status === "paused") return 0;
  if (sub.billing_cycle === "yearly") return Math.round(plan.price_yearly_cents / 12);
  return plan.price_monthly_cents;
}

function trialConverted(sub: Subscription | null): boolean {
  if (!sub) return false;
  if (sub.status !== "active") return false;
  if (!sub.trial_ends_at || !sub.current_period_start) return false;
  return Date.parse(sub.current_period_start) >= Date.parse(sub.trial_ends_at);
}

function mrrHistory(invoices: Array<{ amount_cents: number; status: string; paid_at: string | null; created_at: string }>) {
  const now = new Date();
  const months: Array<{ month: string; label: string; mrr_cents: number }> = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    months.push({
      month: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      mrr_cents: 0,
    });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const invoice of invoices) {
    if (invoice.status !== "paid") continue;
    const when = invoice.paid_at ?? invoice.created_at;
    if (!when) continue;
    const d = new Date(when);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const bucket = byMonth.get(key);
    if (bucket) bucket.mrr_cents += invoice.amount_cents;
  }
  return months;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
