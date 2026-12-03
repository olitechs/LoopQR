// Verify that the requester is a member of the target business.
// Uses a service-role client against the caller's JWT.

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export async function getAuthUserId(
  authHeader: string | null,
  supabaseUrl: string,
  anonKey: string,
): Promise<string | null> {
  if (!authHeader) {
    return null;
  }
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return null;
  }
  // Ask Supabase Auth to resolve the JWT.
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
  });
  if (!response.ok) {
    return null;
  }
  const user = (await response.json().catch(() => null)) as { id?: string } | null;
  return user?.id ?? null;
}

export async function isBusinessMember(
  db: SupabaseClient,
  userId: string,
  businessId: string,
): Promise<boolean> {
  const { data } = await db
    .from("business_members")
    .select("id")
    .eq("user_id", userId)
    .eq("business_id", businessId)
    .limit(1)
    .maybeSingle();
  if (data) {
    return true;
  }
  // Platform admins see everything.
  const { data: profile } = await db
    .from("profiles")
    .select("is_platform_admin")
    .eq("id", userId)
    .limit(1)
    .maybeSingle();
  return profile?.is_platform_admin === true;
}
