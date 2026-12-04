import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth/AuthProvider";

export default function PlatformImpersonate() {
  const { businessId } = useParams<{ businessId: string }>();
  const { isPlatformAdmin, session } = useAuth();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !session || !businessId) return;
    void supabase.functions.invoke("platform-admin", { body: { action: "readonly", business_id: businessId } })
      .then(({ data, error }) => { if (error) setError("Failed"); else setData(data as Record<string, unknown>); });
  }, [session, businessId, isPlatformAdmin]);

  if (!isPlatformAdmin) return <div className="p-8 text-sm text-stone-500">Platform admins only.</div>;
  const business = data?.business as { name?: string; slug?: string } | null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Read-only support view</p>
      <h1 className="text-2xl font-semibold text-stone-950">{business?.name ?? "Business"}</h1>
      <p className="text-sm text-stone-500">No changes can be made from this view. <Link to="/platform" className="underline">Back</Link></p>
      {error ? <p className="text-sm text-rose-700">{error}</p> : null}
      <pre className="overflow-auto rounded-xl border border-stone-200 bg-white p-4 text-xs text-stone-700">{JSON.stringify(data, null, 2)}</pre>
    </div>
  );
}
