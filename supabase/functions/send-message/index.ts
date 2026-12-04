import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { assertEntitlement, notifyOwnerOnce, recordEmailUsage, recordSmsUsage } from "../_shared/entitlements.ts";

type Channel = "sms" | "email";
type MessageRow = {
  id: string;
  business_id: string;
  customer_id: string;
  automation_key: string;
  channel: Channel;
  to_address: string;
  body: string;
  status: "queued" | "processing" | "sent" | "failed" | "skipped";
  reference_id: string;
  attempts: number;
  next_attempt_at: string | null;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function maskedAddress(value: string, channel: Channel): string {
  if (channel === "sms") return value.length < 5 ? "***" : value.slice(0, 3) + "***" + value.slice(-2);
  const parts = value.split("@");
  return parts.length === 2 ? parts[0].slice(0, 1) + "***@" + parts[1] : "***";
}

function localClock(timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return hour + ":" + minute;
}

function isQuietNow(timezone: string, start: string, end: string): boolean {
  const now = localClock(timezone);
  const quiet = start <= end
    ? now >= start && now < end
    : now >= start || now < end;
  return quiet;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function renderBody(template: string, values: Record<string, string>, channel: Channel): string {
  return template.replace(/\{\{([a-z_]+)\}\}/gi, (_match, key: string) => {
    const value = values[key] ?? "";
    return channel === "email" ? escapeHtml(value) : value.replace(/[\r\n\u0000-\u001f]/g, " ").slice(0, 500);
  }).slice(0, channel === "sms" ? 1600 : 20000);
}

function parseAllowlist(): Set<string> {
  return new Set((Deno.env.get("TEST_ALLOWLIST") ?? "")
    .split(",").map((item) => item.trim().toLowerCase()).filter(Boolean));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const internalSecret = Deno.env.get("MESSAGE_INTERNAL_SECRET") ?? "";
  const suppliedSecret = req.headers.get("x-internal-secret") ?? "";
  if (!internalSecret || !timingSafeEqual(internalSecret, suppliedSecret)) {
    return json({ error: "unauthorized" }, 401);
  }

  const mode = (Deno.env.get("MESSAGING_MODE") ?? "mock").toLowerCase();
  if (mode !== "mock") {
    return json({ error: "live_sending_disabled", message: "Only mock mode is enabled in this deployment." }, 503);
  }

  let payload: { message_id?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!payload.message_id || !/^[0-9a-f-]{36}$/i.test(payload.message_id)) {
    return json({ error: "invalid_message_id" }, 400);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "server_config" }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: initial, error: readError } = await admin
    .from("message_log")
    .select("id,business_id,customer_id,automation_key,channel,to_address,body,status,reference_id,attempts,next_attempt_at")
    .eq("id", payload.message_id)
    .maybeSingle<MessageRow>();

  if (readError) return json({ error: "message_read_failed" }, 500);
  if (!initial) return json({ error: "message_not_found" }, 404);
  if (initial.status !== "queued" && initial.status !== "failed") {
    return json({ status: initial.status, duplicate: true }, 200);
  }
  if (initial.next_attempt_at && Date.parse(initial.next_attempt_at) > Date.now()) {
    return json({ status: "queued", deferred: true, reason: "backoff" }, 202);
  }
  if ((initial.attempts ?? 0) >= 3) {
    return json({ status: "failed", exhausted: true }, 200);
  }

  // Atomic claim prevents two concurrent runners from sending the same row.
  const { data: claimed, error: claimError } = await admin
    .from("message_log")
    .update({
      status: "processing",
      attempts: (initial.attempts ?? 0) + 1,
      processing_started_at: new Date().toISOString(),
    })
    .eq("id", initial.id)
    .eq("status", initial.status)
    .select("id")
    .maybeSingle();

  if (claimError) return json({ error: "claim_failed" }, 500);
  if (!claimed) return json({ status: "processing", duplicate: true }, 409);

  const finish = async (status: string, extra: Record<string, unknown> = {}) => {
    await admin.from("message_log").update({
      status,
      processing_started_at: null,
      ...extra,
    }).eq("id", initial.id).eq("status", "processing");
  };

  try {
    const [{ data: customer, error: customerError }, { data: business, error: businessError }, { data: automation, error: automationError }] = await Promise.all([
      admin.from("customers").select("id,first_name,phone,email,consent_sms,consent_email,sms_opted_out,email_opted_out").eq("id", initial.customer_id).maybeSingle(),
      admin.from("businesses").select("id,name,timezone,sms_enabled,email_enabled,quiet_start,quiet_end").eq("id", initial.business_id).maybeSingle(),
      admin.from("automations").select("is_marketing").eq("business_id", initial.business_id).eq("key", initial.automation_key).eq("channel", initial.channel).maybeSingle(),
    ]);
    if (customerError || businessError || automationError || !customer || !business) {
      throw new Error("Required customer, business, or automation record is missing.");
    }

    const channelEnabled = initial.channel === "sms" ? business.sms_enabled : business.email_enabled;
    if (!channelEnabled) {
      await finish("skipped", { skip_reason: "channel_disabled" });
      return json({ status: "skipped", reason: "channel_disabled" });
    }

    const consented = initial.channel === "sms" ? customer.consent_sms : customer.consent_email;
    const optedOut = initial.channel === "sms" ? customer.sms_opted_out : customer.email_opted_out;
    if (!consented) {
      await finish("skipped", { skip_reason: "no_consent" });
      return json({ status: "skipped", reason: "no_consent" });
    }
    if (optedOut) {
      await finish("skipped", { skip_reason: "opted_out" });
      return json({ status: "skipped", reason: "opted_out" });
    }

    if (automation?.is_marketing || initial.automation_key === "review_request") {
      const timezone = business.timezone || "America/New_York";
      if (isQuietNow(timezone, String(business.quiet_start ?? "21:00").slice(0, 5), String(business.quiet_end ?? "09:00").slice(0, 5))) {
        await finish("queued", { attempts: initial.attempts, next_attempt_at: new Date(Date.now() + 15 * 60 * 1000).toISOString() });
        return json({ status: "queued", deferred: true, reason: "quiet_hours" }, 202);
      }
    }

    if (automation?.is_marketing) {
      const { data: marketingAutomations, error: marketingError } = await admin
        .from("automations").select("key").eq("business_id", initial.business_id).eq("is_marketing", true);
      if (marketingError) throw new Error("Could not check marketing frequency cap.");
      const keys = [...new Set((marketingAutomations ?? []).map((item: { key: string }) => item.key))];
      if (keys.length) {
        const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        const { data: recent, error: recentError } = await admin
          .from("message_log").select("id").eq("customer_id", initial.customer_id)
          .eq("status", "sent").in("automation_key", keys).gte("sent_at", since)
          .neq("id", initial.id).limit(1);
        if (recentError) throw new Error("Could not check marketing frequency cap.");
        if (recent?.length) {
          await finish("skipped", { skip_reason: "marketing_frequency_cap" });
          return json({ status: "skipped", reason: "marketing_frequency_cap" });
        }
      }
    }

    // Phase 8: automations pause immediately if not entitled.
    const automationGate = await assertEntitlement(admin, initial.business_id, "automations");
    if (!automationGate.allowed) {
      await finish("skipped", { skip_reason: "not_entitled" });
      return json({ status: "skipped", reason: "not_entitled" });
    }

    // Phase 8: server-side SMS credit check. Marketing stops at 0; transactional
    // (welcome, reward delivery) gets a 10% overage buffer.
    if (initial.channel === "sms") {
      const isMarketing = automation?.is_marketing === true;
      const credit = await assertEntitlement(admin, initial.business_id, "sms_credits", { marketing: isMarketing });
      if (!credit.allowed) {
        await finish("skipped", { skip_reason: "out_of_credits" });
        await notifyOwnerOnce(
          admin,
          initial.business_id,
          `out_of_credits:${credit.period_start ?? ""}`,
          "SMS credits exhausted",
          "Marketing SMS are paused. Transactional messages get a 10% buffer. Buy SMS credits or wait for your next period.",
        );
        return json({ status: "skipped", reason: "out_of_credits" });
      }
    }

    const allowlist = parseAllowlist();
    const testMode = (Deno.env.get("TEST_MODE") ?? "true").toLowerCase() !== "false";
    if (testMode && !allowlist.has(initial.to_address.toLowerCase())) {
      await finish("skipped", { skip_reason: "not_in_allowlist" });
      return json({ status: "skipped", reason: "not_in_allowlist" });
    }

    const siteUrl = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
    let rewardTitle = "";
    let rewardCode = "";
    let expiresDate = "";
    const { data: reward } = await admin.from("rewards")
      .select("code,expires_at,reward_templates(title)")
      .eq("code", initial.reference_id)
      .eq("customer_id", initial.customer_id)
      .maybeSingle();
    if (reward) {
      rewardCode = reward.code;
      const template = Array.isArray(reward.reward_templates) ? reward.reward_templates[0] : reward.reward_templates;
      rewardTitle = template?.title ?? "";
      expiresDate = new Intl.DateTimeFormat("en-US", {
        timeZone: business.timezone || "America/New_York",
        month: "short", day: "numeric",
      }).format(new Date(reward.expires_at));
    }

    // Phase 5 review requests use {{review_link}}. redeem-reward already
    // resolves it into the stored body, but resolving it here as well keeps
    // templates queued by other callers working.
    let reviewLink = "";
    if (/^[0-9a-f-]{36}$/i.test(initial.reference_id)) {
      const { data: reviewToken } = await admin
        .from("review_tokens")
        .select("token")
        .eq("reward_id", initial.reference_id)
        .maybeSingle();
      if (reviewToken?.token && siteUrl) {
        reviewLink = siteUrl + "/feedback/" + reviewToken.token;
      }
    }

    const values: Record<string, string> = {
      first_name: customer.first_name ?? "",
      business_name: business.name ?? "",
      reward_title: rewardTitle,
      reward_code: rewardCode,
      reward_link: rewardCode && siteUrl ? siteUrl + "/r/" + rewardCode : "",
      review_link: reviewLink,
      expires_date: expiresDate,
      unsubscribe_link: "",
    };
    const renderedBody = renderBody(initial.body, values, initial.channel);

    // This deployment intentionally has no Twilio or Resend adapter.
    // An allowlisted address is simulated, never contacted.
    const mockId = "mock:" + crypto.randomUUID();
    await finish("sent", {
      body: renderedBody,
      provider_message_id: mockId,
      error: "MOCK_ONLY_NOT_DELIVERED",
      sent_at: new Date().toISOString(),
      next_attempt_at: null,
    });
    // Phase 8: count usage after a successful send.
    if (initial.channel === "sms") await recordSmsUsage(admin, initial.business_id);
    else await recordEmailUsage(admin, initial.business_id);
    console.log("[messaging:mock] simulated " + initial.channel + " to " + maskedAddress(initial.to_address, initial.channel) + " message=" + initial.id);
    return json({ status: "sent", mode: "mock", delivered: false, message_id: initial.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown processing error.";
    const attempt = (initial.attempts ?? 0) + 1;
    const retryAt = attempt < 3 ? new Date(Date.now() + (attempt === 1 ? 60_000 : 5 * 60_000)).toISOString() : null;
    await finish("failed", {
      error: message.slice(0, 500),
      processing_started_at: null,
      next_attempt_at: retryAt,
    });
    return json({ status: "failed", retry_scheduled: Boolean(retryAt) }, 500);
  }
});
