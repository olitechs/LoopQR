import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function FeatureGate({ locked, label = "Available on Growth", children }: { locked: boolean; label?: string; children: ReactNode }) {
  if (!locked) return <>{children}</>;
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-8 text-center">
      <h2 className="text-base font-semibold text-stone-950">{label}</h2>
      <p className="mt-2 text-sm leading-6 text-stone-500">Upgrade your plan to unlock this feature.</p>
      <Button asChild className="mt-5 h-10 bg-stone-900 text-white hover:bg-stone-800"><Link to="/dashboard/billing">Upgrade</Link></Button>
    </div>
  );
}
