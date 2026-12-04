import { supabase } from "@/lib/supabase";

export async function customerFacingAllowed(slug: string): Promise<boolean> {
  try {
    if (!supabase) return true;
    const { data } = await supabase.functions.invoke("customer-facing-status", { body: { business_slug: slug } });
    return (data as { allowed?: boolean } | null)?.allowed !== false;
  } catch {
    return true; // don't break printed QR codes on transient errors
  }
}

export function CustomerUnavailable() {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-stone-50 px-4">
      <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-8 text-center">
        <h1 className="text-lg font-semibold text-stone-950">This offer is temporarily unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-stone-500">Please check back later.</p>
      </div>
    </div>
  );
}
