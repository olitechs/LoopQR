import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth/AuthProvider";

type Row = {
  id: string; slug: string; name: string; business_type: string; created_at: string;
  plan_key: string | null; plan_name: string | null; status: string | null;
  stripe_customer_id: string | null; stripe_subscription_id: string | null;
  trial_ends_at: string | null; current_period_end: string | null; cancel_at_period_end: boolean;
  mrr_cents: number; sms_sent: number; trial_converted: boolean; readonly_url: string;
};

export default function Platform() {
  const { isPlatformAdmin, session } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [totals, setTotals] = useState({ total_mrr_cents: 0, trial_conversions: 0, total_sms_sent: 0 });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!supabase || !session) return;
    setLoading(true); setError(null);
    const { data, error } = await supabase.functions.invoke("platform-admin", { body: { action: "list", search } });
    if (error) setError((error as { message?: string }).message ?? "Failed");
    else { const d = data as { rows: Row[]; total_mrr_cents: number; trial_conversions: number; total_sms_sent: number }; setRows(d.rows); setTotals({ total_mrr_cents: d.total_mrr_cents, trial_conversions: d.trial_conversions, total_sms_sent: d.total_sms_sent }); }
    setLoading(false);
  }
  useEffect(() => { void load(); }, [session, isPlatformAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isPlatformAdmin) return <div className="mx-auto max-w-3xl p-8"><h1 className="text-lg font-semibold">Platform admin</h1><p className="mt-2 text-sm text-stone-500">Platform admins only.</p></div>;

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 p-6">
      <h1 className="text-2xl font-semibold tracking-tight text-stone-950">Platform admin</h1>
      <div className="flex flex-wrap items-center gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search businesses" className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm" />
        <button type="button" onClick={() => void load()} className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm font-semibold">Search</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card label="MRR" value={money(totals.total_mrr_cents)} />
        <Card label="Trial conversions" value={String(totals.trial_conversions)} />
        <Card label="SMS sent" value={String(totals.total_sms_sent)} />
      </div>
      {error ? <p className="text-sm text-rose-700">{error}</p> : null}
      {loading ? <p className="text-sm text-stone-500">Loading…</p> : null}
      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-400">
            <tr><th className="px-3 py-2">Business</th><th className="px-3 py-2">Plan</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">MRR</th><th className="px-3 py-2">SMS</th><th className="px-3 py-2">Trial</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => <tr key={r.id} className="text-stone-700">
              <td className="px-3 py-2"><p className="font-medium text-stone-950">{r.name}</p><p className="text-stone-400">{r.slug}</p></td>
              <td className="px-3 py-2">{r.plan_name ?? r.plan_key ?? "—"}</td>
              <td className="px-3 py-2">{r.status ?? "—"}{r.cancel_at_period_end ? " · cancel@end" : ""}</td>
              <td className="px-3 py-2">{money(r.mrr_cents)}</td>
              <td className="px-3 py-2">{r.sms_sent}</td>
              <td className="px-3 py-2">{r.trial_converted ? "converted" : (r.trial_ends_at ? new Date(r.trial_ends_at).toLocaleDateString() : "—")}</td>
              <td className="px-3 py-2"><Link to={r.readonly_url} className="font-semibold text-stone-950 underline">Read-only</Link></td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border border-stone-200 bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wide text-stone-400">{label}</p><p className="mt-1 text-lg font-semibold text-stone-950">{value}</p></div>; }
function money(c: number): string { return (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }); }
