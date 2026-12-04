import { getAuthUserId, isBusinessMember } from "./member-auth.ts";
import { createServiceRoleClient, supabaseAnonKey, supabaseUrl } from "./service-role.ts";

export type DB = ReturnType<typeof createServiceRoleClient>;

export async function requireBillingUser(req: Request): Promise<{ db: DB; userId: string; businessId: string } | Response> {
  const userId = await getAuthUserId(req.headers.get("authorization"), supabaseUrl(), supabaseAnonKey());
  if (!userId) return jsonError("unauthorized", 401);
  return { db: createServiceRoleClient(), userId, businessId: "" };
}

export async function requireOwner(
  req: Request,
  businessId: string,
): Promise<{ db: DB; userId: string } | Response> {
  const userId = await getAuthUserId(req.headers.get("authorization"), supabaseUrl(), supabaseAnonKey());
  if (!userId) return jsonError("unauthorized", 401);
  const db = createServiceRoleClient();
  if (!(await isBusinessMember(db, userId, businessId))) return jsonError("forbidden", 403);
  const { data: member } = await db
    .from("business_members")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle<{ role: string }>();
  if (member?.role !== "owner") return jsonError("forbidden_owner_only", 403);
  return { db, userId };
}

export async function requirePlatformAdmin(req: Request): Promise<{ db: DB; userId: string } | Response> {
  const userId = await getAuthUserId(req.headers.get("authorization"), supabaseUrl(), supabaseAnonKey());
  if (!userId) return jsonError("unauthorized", 401);
  const db = createServiceRoleClient();
  const { data: profile } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle<{ is_platform_admin: boolean }>();
  if (!profile?.is_platform_admin) return jsonError("forbidden", 403);
  return { db, userId };
}

export function jsonError(error: string, status: number, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}
