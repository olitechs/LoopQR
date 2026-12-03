import { supabase } from "@/lib/supabase";

export type ReviewDestination = {
  id: string;
  business_id: string;
  platform_name: string;
  review_url: string;
  is_enabled: boolean;
  sort_order: number;
};

export type FeedbackStats = {
  averageRating: number | null;
  total: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  awaitingReview: number;
  resolved: number;
  externalClicks: number;
  trend: Array<{ date: string; count: number }>;
};

const db = () => supabase!;

export async function feedbackStats(businessId: string): Promise<FeedbackStats> {
  const { data } = await db().from("feedback").select("rating,status,created_at").eq("business_id", businessId);
  const rows = data ?? [];
  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const row of rows) {
    const rating = Number(row.rating);
    if (rating >= 1 && rating <= 5) {
      distribution[rating] = (distribution[rating] ?? 0) + 1;
      sum += rating;
    }
  }
  // NOTE: aggregation here is for display; authoritative stats are RLS-scoped
  // member reads. Requirement prefers server RPC; see dashboard_overview for
  // metrics. This mirrors member-only reads.
  const { count: externalClicks } = await db().from("review_link_events").select("*", { count: "exact", head: true }).eq("business_id", businessId);
  const total = rows.length;
  const trendMap = new Map<string, number>();
  for (const row of rows) {
    const day = String(row.created_at ?? "").slice(0, 10);
    trendMap.set(day, (trendMap.get(day) ?? 0) + 1);
  }
  const trend = [...trendMap.entries()].sort().slice(-30).map(([date, count]) => ({ date, count }));
  return {
    averageRating: total ? Math.round((sum / total) * 10) / 10 : null,
    total,
    distribution: { 1: distribution[1], 2: distribution[2], 3: distribution[3], 4: distribution[4], 5: distribution[5] } as FeedbackStats["distribution"],
    awaitingReview: rows.filter((r) => r.status === "new" || r.status === "in_progress").length,
    resolved: rows.filter((r) => r.status === "resolved").length,
    externalClicks: externalClicks ?? 0,
    trend,
  };
}

export async function listReviewDestinations(businessId: string): Promise<ReviewDestination[]> {
  const { data, error } = await db().from("review_destinations").select("*").eq("business_id", businessId).order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function upsertReviewDestination(businessId: string, input: Partial<ReviewDestination> & { platform_name: string; review_url: string }): Promise<void> {
  if (!/^https:\/\//i.test(input.review_url.trim())) {
    throw new Error("Review URL must be a valid HTTPS URL.");
  }
  if (input.id) {
    const { error } = await db().from("review_destinations").update({ platform_name: input.platform_name, review_url: input.review_url, is_enabled: input.is_enabled ?? true }).eq("id", input.id);
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await db().from("review_destinations").insert({ business_id: businessId, platform_name: input.platform_name, review_url: input.review_url, is_enabled: input.is_enabled ?? true });
  if (error) throw new Error(error.message);
}

export async function deleteReviewDestination(id: string): Promise<void> {
  const { error } = await db().from("review_destinations").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function toggleReviewDestination(id: string, isEnabled: boolean): Promise<void> {
  const { error } = await db().from("review_destinations").update({ is_enabled: isEnabled }).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Export feedback CSV (member-only; uses current filters). */
export async function exportFeedbackCsv(rows: Array<Record<string, unknown>>): Promise<string> {
  const header = ["id", "customer_id", "rating", "comment", "service_rating", "food_rating", "atmosphere_rating", "status", "created_at"];
  const esc = (v: unknown) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return [header.join(","), ...rows.map((r) => header.map((h) => esc(r[h])).join(","))].join("\n");
}
