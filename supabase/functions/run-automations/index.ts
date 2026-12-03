import { createClient } from "npm:@supabase/supabase-js@2.47.10";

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

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const runnerSecret = Deno.env.get("AUTOMATION_RUNNER_SECRET") ?? "";
  if (!runnerSecret || !safeEqual(runnerSecret, req.headers.get("x-runner-secret") ?? "")) {
    return json({ error: "unauthorized" }, 401);
  }

  const mode = (Deno.env.get("MESSAGING_MODE") ?? "mock").toLowerCase();
  if (mode !== "mock") {
    return json({ error: "live_sending_disabled" }, 503);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const messageSecret = Deno.env.get("MESSAGE_INTERNAL_SECRET") ?? "";
  if (!url || !serviceKey || !messageSecret) {
    return json({ error: "server_config", message: "Internal test-mode secrets are not configured." }, 503);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = new Date().toISOString();
  const { data: batch, error } = await admin.from("message_log")
    .select("id")
    .in("status", ["queued", "failed"])
    .lt("attempts", 3)
    .or("next_attempt_at.is.null,next_attempt_at.lte." + now)
    .order("created_at", { ascending: true })
    .limit(100);

  if (error) return json({ error: "queue_read_failed" }, 500);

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
    selected: batch?.length ?? 0,
    processed: counts,
    note: "This runner only simulates messages. No SMS or email provider is configured.",
  });
});
