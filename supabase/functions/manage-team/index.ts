import { createClient, type User } from "npm:@supabase/supabase-js@2.47.10";
import { z } from "npm:zod@3.24.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Keep the service-role client structurally compatible with this helper.
// deno-lint-ignore no-explicit-any
type AdminClient = any;

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list"),
    business_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("invite"),
    business_id: z.string().uuid(),
    email: z.string().trim().email(),
    role: z.enum(["owner", "manager"]).default("manager"),
  }),
  z.object({
    action: z.literal("remove"),
    business_id: z.string().uuid(),
    member_id: z.string().uuid(),
  }),
]);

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

async function requireUser(req: Request, admin: AdminClient) {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) {
    return null;
  }
  const { data, error } = await admin.auth.getUser(token);
  if (error) {
    return null;
  }
  return data.user ?? null;
}

async function findUserByEmail(
  admin: AdminClient,
  email: string,
): Promise<User | null> {
  const target = email.trim().toLowerCase();
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) {
      throw new Error(error.message);
    }
    const match = data.users.find(
      (user: User) => user.email?.toLowerCase() === target,
    );
    if (match) {
      return match;
    }
    if (data.users.length < 1000) {
      break;
    }
  }
  return null;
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

  const user = await requireUser(req, admin);
  if (!user) {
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
  const input = parsed.data;

  const [{ data: membership }, { data: profile }] = await Promise.all([
    admin
      .from("business_members")
      .select("id, role")
      .eq("business_id", input.business_id)
      .eq("user_id", user.id)
      .maybeSingle(),
    admin
      .from("profiles")
      .select("is_platform_admin")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  const isPlatformAdmin = profile?.is_platform_admin === true;
  const isMember = Boolean(membership);
  const isOwner = membership?.role === "owner" || isPlatformAdmin;

  if (!isMember && !isPlatformAdmin) {
    return json({ error: "forbidden", message: "You do not have access." }, 403);
  }

  if (input.action === "list") {
    const { data: rows, error } = await admin
      .from("business_members")
      .select("id, user_id, role, created_at")
      .eq("business_id", input.business_id)
      .order("created_at");

    if (error) {
      return json({ error: "server_error", message: error.message }, 500);
    }

    const displayNames = new Map<string, string | null>();
    if (rows?.length) {
      const { data: profiles } = await admin
        .from("profiles")
        .select("id, display_name")
        .in(
          "id",
          rows.map((row) => row.user_id),
        );
      for (const item of profiles ?? []) {
        displayNames.set(item.id as string, item.display_name as string | null);
      }
    }

    const members = await Promise.all(
      (rows ?? []).map(async (row) => {
        const { data } = await admin.auth.admin.getUserById(
          row.user_id as string,
        );
        return {
          id: row.id as string,
          user_id: row.user_id as string,
          email: data.user?.email ?? null,
          display_name:
            displayNames.get(row.user_id as string) ??
            data.user?.user_metadata?.display_name ??
            null,
          role: row.role as "owner" | "manager",
          created_at: row.created_at as string,
        };
      }),
    );

    return json({ members });
  }

  if (!isOwner) {
    return json(
      { error: "forbidden", message: "Only owners can manage the team." },
      403,
    );
  }

  if (input.action === "invite") {
    const email = input.email.trim().toLowerCase();
    let invited: User | null = null;

    try {
      invited = await findUserByEmail(admin, email);
    } catch (error) {
      return json(
        {
          error: "server_error",
          message: error instanceof Error ? error.message : "User lookup failed.",
        },
        500,
      );
    }

    if (!invited) {
      const siteUrl =
        Deno.env.get("SITE_URL")?.replace(/\/+$/, "") ??
        req.headers.get("origin") ??
        "";
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: siteUrl ? `${siteUrl}/dashboard/settings` : undefined,
      });
      if (error) {
        return json(
          { error: "invite_failed", message: error.message },
          400,
        );
      }
      invited = data.user ?? null;
    }

    if (!invited) {
      return json(
        { error: "invite_failed", message: "Could not create the account." },
        400,
      );
    }

    const { error: upsertError } = await admin
      .from("business_members")
      .upsert(
        {
          business_id: input.business_id,
          user_id: invited.id,
          role: input.role,
        },
        { onConflict: "business_id,user_id" },
      );

    if (upsertError) {
      return json(
        { error: "server_error", message: upsertError.message },
        500,
      );
    }

    return json({
      member: {
        id: invited.id,
        user_id: invited.id,
        email: invited.email ?? email,
        display_name:
          (invited.user_metadata?.display_name as string | undefined) ?? null,
        role: input.role,
        created_at: new Date().toISOString(),
      },
      invited: !invited.last_sign_in_at,
    });
  }

  // remove
  const { data: target, error: targetError } = await admin
    .from("business_members")
    .select("id, user_id, role")
    .eq("business_id", input.business_id)
    .eq("id", input.member_id)
    .maybeSingle();

  if (targetError) {
    return json({ error: "server_error", message: targetError.message }, 500);
  }
  if (!target) {
    return json({ error: "not_found", message: "Team member not found." }, 404);
  }

  if (target.role === "owner") {
    const { count } = await admin
      .from("business_members")
      .select("id", { count: "exact", head: true })
      .eq("business_id", input.business_id)
      .eq("role", "owner");
    if ((count ?? 0) <= 1) {
      return json(
        {
          error: "last_owner",
          message: "Add another owner before removing the last one.",
        },
        400,
      );
    }
  }

  const { error: deleteError } = await admin
    .from("business_members")
    .delete()
    .eq("business_id", input.business_id)
    .eq("id", input.member_id);

  if (deleteError) {
    return json({ error: "server_error", message: deleteError.message }, 500);
  }

  return json({ removed: true });
});
