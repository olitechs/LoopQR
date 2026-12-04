import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { assertEntitlement } from "../_shared/entitlements.ts";

type Channel = "sms" | "email";
type Business = {
  id: string; name: string; timezone: string | null;
  sms_enabled: boolean; email_enabled: boolean;
};
type Customer = {
  id: string; first_name: string; phone: string; email: string | null;
  consent_sms: boolean; consent_email: boolean;
  sms_opted_out: boolean; email_opted_out: boolean;
  last_visit_at: string | null;
};
type Automation = {
  business_id: string; key: string; trigger_type: string;
  delay_value: number; delay_unit: string; channel: Channel;
  template_key: string; active: boolean;
};
type Template = { body: string; active: boolean };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function localDate(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return get("year") + "-" + get("month") + "-" + get("day");
}

function addCalendarDays(dateString: string, days: number): string {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function delayMs(value: number, unit: string): number {
  if (unit === "minutes") return value * 60_000;
  if (unit === "hours") return value * 3_600_000;
  return value * 86_400_000;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const runnerSecret = Deno.env.get("AUTOMATION_RUNNER_SECRET") ?? "";
  if (!runnerSecret || !safeEqual(runnerSecret, req.headers.get("x-runner-secret") ?? "")) {
    return json({ error: "unauthorized" }, 401);
  }

  const mode = (Deno.env.get("MESSAGING_MODE") ?? "mock").toLowerCase();
  if (mode !== "mock") return json({ error: "live_sending_disabled" }, 503);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const messageSecret = Deno.env.get("MESSAGE_INTERNAL_SECRET") ?? "";
  if (!url || !serviceKey || !messageSecret) {
    return json({ error: "server_config", message: "Internal test-mode secrets are not configured." }, 503);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const nowDate = new Date();
  const now = nowDate.toISOString();

  // Phase 5: create due reward-reminder and win-back queue entries.
  // Birthday campaigns are intentionally held for the next increment because
  // birthday rewards need a yearly issuance rule that respects existing reward uniqueness.
  const generation = { candidates: 0, inserted: 0, duplicates: 0, errors: 0 };
  const { data: businesses, error: businessesError } = await admin
    .from("businesses")
    .select("id,name,timezone,sms_enabled,email_enabled");
  if (businessesError) return json({ error: "business_read_failed" }, 500);

  const { data: automations, error: automationsError } = await admin
    .from("automations")
    .select("business_id,key,trigger_type,delay_value,delay_unit,channel,template_key,active")
    .eq("active", true)
    .in("trigger_type", ["before_expiry", "inactive_days"]);
  if (automationsError) return json({ error: "automation_read_failed" }, 500);

  for (const business of (businesses ?? []) as Business[]) {
    const businessAutomations = ((automations ?? []) as Automation[])
      .filter((item) => item.business_id === business.id);
    if (!businessAutomations.length) continue;
    // Phase 8: automations pause immediately when not entitled.
    const gate = await assertEntitlement(admin, business.id, "automations");
    if (!gate.allowed) continue;
    const timezone = business.timezone || "UTC";
    const { data: customers, error: customerError } = await admin
      .from("customers")
      .select("id,first_name,phone,email,consent_sms,consent_email,sms_opted_out,email_opted_out,last_visit_at")
      .eq("business_id", business.id)
      .limit(5000);
    if (customerError) { generation.errors++; continue; }
    const customerById = new Map(((customers ?? []) as Customer[]).map((c) => [c.id, c]));

    for (const automation of businessAutomations) {
      const { data: template, error: templateError } = await admin
        .from("message_templates")
        .select("body,active")
        .eq("business_id", business.id)
        .eq("key", automation.template_key)
        .eq("channel", automation.channel)
        .eq("active", true)
        .maybeSingle<Template>();
      if (templateError) { generation.errors++; continue; }
      if (!template?.active || !template.body) continue;

      const channel = automation.channel;
      const channelEnabled = channel === "sms" ? business.sms_enabled : business.email_enabled;
      if (!channelEnabled) continue;

      const rows: Record<string, unknown>[] = [];
      const eligible = (customer: Customer) => {
        const hasConsent = channel === "sms" ? customer.consent_sms : customer.consent_email;
        const optedOut = channel === "sms" ? customer.sms_opted_out : customer.email_opted_out;
        const address = channel === "sms" ? customer.phone : customer.email;
        return hasConsent && !optedOut && Boolean(address);
      };

      if (automation.trigger_type === "inactive_days" && automation.key === "winback") {
        const cutoff = new Date(nowDate.getTime() - delayMs(automation.delay_value, automation.delay_unit)).toISOString();
        for (const customer of customerById.values()) {
          if (!customer.last_visit_at || customer.last_visit_at > cutoff || !eligible(customer)) continue;
          const address = channel === "sms" ? customer.phone : customer.email!;
          rows.push({
            business_id: business.id,
            customer_id: customer.id,
            automation_key: automation.key,
            channel,
            to_address: address,
            body: template.body,
            status: "queued",
            reference_id: customer.last_visit_at,
          });
        }
      }

      if (automation.trigger_type === "before_expiry" && automation.key === "reward_reminder") {
        const targetDate = addCalendarDays(localDate(nowDate, timezone), automation.delay_value);
        const horizon = new Date(nowDate.getTime() + delayMs(automation.delay_value, automation.delay_unit) + 48 * 60 * 60 * 1000).toISOString();
        const { data: rewards, error: rewardError } = await admin
          .from("rewards")
          .select("code,customer_id,expires_at")
          .eq("business_id", business.id)
          .eq("status", "active")
          .gte("expires_at", now)
          .lte("expires_at", horizon)
          .limit(5000);
        if (rewardError) { generation.errors++; continue; }
        for (const reward of rewards ?? []) {
          if (localDate(new Date(reward.expires_at), timezone) !== targetDate) continue;
          const customer = customerById.get(reward.customer_id);
          if (!customer || !eligible(customer)) continue;
          const address = channel === "sms" ? customer.phone : customer.email!;
          rows.push({
            business_id: business.id,
            customer_id: customer.id,
            automation_key: automation.key,
            channel,
            to_address: address,
            body: template.body,
            status: "queued",
            reference_id: reward.code,
          });
        }
      }

      generation.candidates += rows.length;
      for (let i = 0; i < rows.length; i += 100) {
        const chunk = rows.slice(i, i + 100);
        const { data: inserted, error: insertError } = await admin
          .from("message_log")
          .upsert(chunk, {
            onConflict: "customer_id,automation_key,channel,reference_id",
            ignoreDuplicates: true,
          })
          .select("id");
        if (insertError) generation.errors++;
        else {
          const count = inserted?.length ?? 0;
          generation.inserted += count;
          generation.duplicates += chunk.length - count;
        }
      }
    }
  }

  const { data: batch, error } = await admin.from("message_log")
    .select("id")
    .in("status", ["queued", "failed"])
    .lt("attempts", 3)
    .or("next_attempt_at.is.null,next_attempt_at.lte." + now)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) return json({ error: "queue_read_failed", generation }, 500);

  const counts = { simulated: 0, skipped: 0, deferred: 0, failed: 0, conflicts: 0 };
  for (const item of batch ?? []) {
    try {
      const response = await fetch(url.replace(/\/+$/, "") + "/functions/v1/send-message", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + serviceKey,
          "apikey": serviceKey,
          "x-internal-secret": messageSecret,
        },
        body: JSON.stringify({ message_id: item.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (result?.status === "sent" && result?.mode === "mock") counts.simulated++;
      else if (result?.status === "skipped") counts.skipped++;
      else if (result?.deferred || result?.status === "queued") counts.deferred++;
      else if (response.status === 409) counts.conflicts++;
      else if (result?.status === "failed" || !response.ok) counts.failed++;
    } catch {
      counts.failed++;
    }
  }

  return json({
    mode: "mock",
    delivered: false,
    generation,
    selected: batch?.length ?? 0,
    processed: counts,
    note: "This runner only simulates messages. No SMS or email provider is configured.",
  });
});
