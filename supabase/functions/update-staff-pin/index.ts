import bcrypt from "npm:bcryptjs@2.4.3";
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
  pin: z.string().trim().regex(/^\d{4,8}$/, "Use 4 to 8 digits."),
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
    return json(
      {
        error: "invalid_input",
        message: parsed.error.issues[0]?.message ?? "Invalid request.",
      },
      400,
    );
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

  const hash = await bcrypt.hash(parsed.data.pin, 10);
  const changedAt = new Date().toISOString();
  const { error } = await admin
    .from("businesses")
    .update({
      staff_pin_hash: hash,
      staff_pin_changed_at: changedAt,
    })
    .eq("id", parsed.data.business_id);

  if (error) {
    return json({ error: "server_error", message: error.message }, 500);
  }

  return json({ changed_at: changedAt });
});
