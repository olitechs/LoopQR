// Owner/admin authorization shared by the POS Edge Functions.

// deno-lint-ignore no-explicit-any
type DB = any;

export async function isOwnerOrAdmin(
  db: DB,
  userId: string,
  businessId: string,
): Promise<boolean> {
  const { data: member } = await db
    .from("business_members")
    .select("role")
    .eq("user_id", userId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (member?.role === "owner") return true;

  const { data: profile } = await db
    .from("profiles")
    .select("is_platform_admin")
    .eq("id", userId)
    .maybeSingle();
  return profile?.is_platform_admin === true;
}
