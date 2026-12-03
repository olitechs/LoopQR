import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const bodySchema = z.object({
  business_id: z.string().uuid(),
  template_id: z.string().uuid(),
  channel: z.enum(["sms", "email"]),
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function first<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function render(template: string): string {
  const values: Record<string, string> = {
    first_name: "Jamie",
    business_name: "your business",
    reward_title: "your reward",
    reward_link: "https://example.com/r/AB-CDEF",
    expires_date: "in 14 days",
    unsubscribe_link: "https://example.com/privacy",
  };
  return template.replace(/\{\{([a-z_]+)\}\}/gi, (_match, key: string) => {
    return values[key] ?? "";
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "server_config" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!token) {
    return json({ error: "unauthorized", message: "Sign in first." }, 401);
  }
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) {
    return json({ error: "unauthorized", message: "Sign in first." }, 401);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: "invalid_input", message: "Invalid request." }, 400);
  }

  const [{ data: membership }, { data: profile }] = await Promise.all([
    admin
      .from("business_members")
      .select("id")
      .eq("business_id", parsed.data.business_id)
      .eq("user_id", authData.user.id)
      .maybeSingle(),
    admin
      .from("profiles")
      .select("is_platform_admin")
      .eq("id", authData.user.id)
      .maybeSingle(),
  ]);

  if (!membership && profile?.is_platform_admin !== true) {
    return json({ error: "forbidden", message: "You do not have access." }, 403);
  }

  const [{ data: template }, { data: business }, { data: recentCustomer }] =
    await Promise.all([
      admin
        .from("message_templates")
        .select("id, key, channel, subject, body")
        .eq("id", parsed.data.template_id)
        .eq("business_id", parsed.data.business_id)
        .maybeSingle(),
      admin
        .from("businesses")
        .select("id, name")
        .eq("id", parsed.data.business_id)
        .maybeSingle(),
      admin
        .from("customers")
        .select("id")
        .eq("business_id", parsed.data.business_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  if (!template || !business) {
    return json(
      { error: "not_found", message: "Template not found for this business." },
      404,
    );
  }
  if (template.channel !== parsed.data.channel) {
    return json(
      { error: "invalid_input", message: "That template uses a different channel." },
      400,
    );
  }

  const user = authData.user;
  if (parsed.data.channel === "sms" && !user.phone) {
    return json(
      {
        error: "missing_phone",
        message:
          "Add a phone number to your account before sending a test text.",
      },
      400,
    );
  }
  if (parsed.data.channel === "email" && !user.email) {
    return json(
      { error: "missing_email", message: "Your account has no email address." },
      400,
    );
  }
  if (!recentCustomer) {
    return json(
      {
        error: "no_customer",
        message: "Add at least one customer before sending a test.",
      },
      400,
    );
  }

  const toAddress =
    parsed.data.channel === "sms" ? (user.phone as string) : (user.email as string);
  const body = render(template.body).replace(
    /business_name/g,
    business.name as string,
  );
  const now = new Date().toISOString();

  const { error: insertError } = await admin.from("message_log").insert({
    business_id: parsed.data.business_id,
    customer_id: recentCustomer.id,
    automation_key: `test_${template.key}`,
    channel: parsed.data.channel,
    to_address: toAddress,
    body,
    status: "sent",
    provider_message_id: `test-${crypto.randomUUID()}`,
    reference_id: `test-${crypto.randomUUID()}`,
    attempts: 1,
    sent_at: now,
    created_at: now,
  });

  if (insertError) {
    return json(
      { error: "server_error", message: insertError.message },
      500,
    );
  }

  console.log(
    `[send-test-message] ${parsed.data.channel} to ${toAddress}: ${body}`,
  );

  return json({
    sent_to: toAddress,
    preview: body,
    subject: template.subject ? render(template.subject) : null,
  });
});
