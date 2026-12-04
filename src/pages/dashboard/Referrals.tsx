import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";


import { Input } from "@/components/ui/input";
import { DashboardCard, EmptyState, ErrorState, Field, LoadingBlock, StatusPill, Toggle } from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { supabase } from "@/lib/supabase";
import type { RewardTemplateRow } from "@/lib/dashboard/types";

type ReferralSettings = {
  enabled: boolean;
  trigger: "friend_signup" | "friend_first_redemption";
  referrer_template_id: string | null;
  friend_template_id: string | null;
  max_rewards_per_referrer: number;
  message_copy: string | null;
};

type ReferralRow = {
  id: string;
  referrer_id: string;
  friend_id: string;
  status: "pending" | "qualified" | "rewarded" | "rejected";
  reject_reason: string | null;
  created_at: string;
};

const db = () => supabase!;

import { FeatureGate } from "@/components/FeatureGate";
import { useBillingFeature } from "@/lib/dashboard/useBillingFeature";

export default function Referrals() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const referralsFeature = useBillingFeature("referrals");

  const settingsQuery = useQuery<ReferralSettings | null>({
    queryKey: ["dashboard", "referral-settings", businessId],
    queryFn: async () => { const { data } = await db().from("referral_settings").select("*").eq("business_id", businessId!).maybeSingle(); return data; },
    enabled: Boolean(businessId),
  });
  const templatesQuery = useQuery<RewardTemplateRow[]>({
    queryKey: ["dashboard", "reward-templates", businessId],
    queryFn: async () => { const { data } = await db().from("reward_templates").select("*").eq("business_id", businessId!); return data ?? []; },
    enabled: Boolean(businessId),
  });
  const referralsQuery = useQuery<ReferralRow[]>({
    queryKey: ["dashboard", "referrals", businessId],
    queryFn: async () => { const { data } = await db().from("referrals").select("*").eq("business_id", businessId!).order("created_at", { ascending: false }); return data ?? []; },
    enabled: Boolean(businessId),
  });

  const [, setSaving] = useState(false);
  const settings = settingsQuery.data;
  const referrals = referralsQuery.data ?? [];
  const templates = templatesQuery.data ?? [];

  async function save(patch: Partial<ReferralSettings>) {
    if (!businessId) return;
    setSaving(true);
    try {
      await db().from("referral_settings").upsert({ business_id: businessId, ...settings, ...patch }, { onConflict: "business_id" });
      await settingsQuery.refetch();
    } finally { setSaving(false); }
  }

  async function setReferralStatus(id: string, status: ReferralRow["status"], reject_reason?: string | null) {
    await db().from("referrals").update({ status, reject_reason: reject_reason ?? null }).eq("id", id);
    await referralsQuery.refetch();
  }

  const namesQuery = useQuery<Record<string, string>>({
    queryKey: ["dashboard", "referral-names", businessId, referrals.length],
    queryFn: async () => {
      const ids = [...new Set(referrals.flatMap((r) => [r.referrer_id, r.friend_id]))];
      if (ids.length === 0) return {};
      const { data } = await db().from("customers").select("id, first_name").in("id", ids);
      const map: Record<string, string> = {};
      for (const row of data ?? []) map[row.id] = row.first_name;
      return map;
    },
    enabled: Boolean(businessId),
  });
  const names = namesQuery.data ?? {};

  if (!businessId) return <div className="rounded-card border border-stone-200 bg-white p-8 text-center shadow-card"><h1 className="text-lg font-semibold text-stone-950">No business selected</h1></div>;
  if (settingsQuery.isPending) return <LoadingBlock rows={4} />;
  if (settingsQuery.isError) return <ErrorState title="Couldn't load referrals" onRetry={() => void settingsQuery.refetch()} />;

  if (!referralsFeature) return <FeatureGate locked={true} label="Available on Growth"><span /></FeatureGate>;

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">Referrals</h1><p className="mt-1.5 text-sm leading-6 text-stone-500">Customers share a link; both get a reward. No POS.</p></div>

      <DashboardCard>
        <div className="space-y-4">
          <Toggle checked={settings?.enabled ?? false} onChange={(v) => void save({ enabled: v })} label="Enable referrals" description="Show Bring a friend on reward pages." />
          <Field label="Trigger" htmlFor="trigger">
            <select id="trigger" value={settings?.trigger ?? "friend_first_redemption"} onChange={(e) => void save({ trigger: e.target.value as ReferralSettings["trigger"] })} className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm">
              <option value="friend_signup">Friend signs up</option>
              <option value="friend_first_redemption">Friend's first redemption</option>
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Referrer reward" htmlFor="referrer-tpl">
              <select id="referrer-tpl" value={settings?.referrer_template_id ?? ""} onChange={(e) => void save({ referrer_template_id: e.target.value || null })} className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm">
                <option value="">None</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
            <Field label="Friend reward" htmlFor="friend-tpl">
              <select id="friend-tpl" value={settings?.friend_template_id ?? ""} onChange={(e) => void save({ friend_template_id: e.target.value || null })} className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm">
                <option value="">None</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Max rewards per referrer" htmlFor="cap"><Input id="cap" type="number" min={1} value={settings?.max_rewards_per_referrer ?? 10} onChange={(e) => void save({ max_rewards_per_referrer: Math.max(1, Number(e.target.value) || 1) })} className="h-12" /></Field>
            <Field label="Message copy" htmlFor="msg"><Input id="msg" value={settings?.message_copy ?? ""} onChange={(e) => void save({ message_copy: e.target.value || null })} className="h-12" /></Field>
          </div>
        </div>
      </DashboardCard>

      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Referrals</h2>
        {referrals.length === 0 ? <EmptyState icon={Check} title="No referrals yet" description="Shared links will show up here." /> : (
          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead><tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400"><th className="px-2 py-2">Referrer</th><th className="px-2 py-2">Friend</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Date</th><th className="px-2 py-2"><span className="sr-only">Actions</span></th></tr></thead><tbody>
            {referrals.map((r) => (
              <tr key={r.id} className="border-b border-stone-100 last:border-0">
                <td className="px-2 py-2">{names[r.referrer_id] ?? "—"}</td>
                <td className="px-2 py-2">{names[r.friend_id] ?? "—"}</td>
                <td className="px-2 py-2"><StatusPill tone={r.status === "rewarded" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status}{r.reject_reason ? ` · ${r.reject_reason}` : ""}</StatusPill></td>
                <td className="px-2 py-2">{new Date(r.created_at).toLocaleDateString()}</td>
                <td className="px-2 py-2"><div className="flex gap-1">
                  <button type="button" aria-label="Approve" onClick={() => void setReferralStatus(r.id, "pending")} className="rounded p-1 hover:bg-stone-100"><Check className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label="Reject" onClick={() => void setReferralStatus(r.id, "rejected", "manual_reject")} className="rounded p-1 text-danger hover:bg-danger-soft"><X className="h-4 w-4" aria-hidden="true" /></button>
                </div></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </DashboardCard>
    </div>
  );
}
