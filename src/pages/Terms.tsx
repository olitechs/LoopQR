import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function Terms() {
  const navigate = useNavigate();

  return (
    <div className="min-h-[100svh] bg-stone-50">
      <div className="mx-auto w-full max-w-2xl px-5 pb-16 pt-6 sm:px-8 sm:pt-10">
        <Button
          type="button"
          variant="ghost"
          className="-ml-3 h-11 gap-2 px-3 text-stone-500 hover:text-stone-900"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </Button>

        <main className="mt-8 rounded-2xl border border-stone-200/80 bg-white p-6 shadow-sm sm:p-9">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-400">
            LoopQR
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
            Terms of Service
          </h1>

          <div className="mt-6 space-y-5 text-sm leading-6 text-stone-600">
            <p>
              These terms are currently a placeholder while LoopQR finishes its
              launch materials.
            </p>
            <p>
              By submitting the reward form, you agree to receive text messages
              and emails from the business you visited, as described on the
              form. Message and data rates may apply. Reply STOP to opt out.
            </p>
            <p>
              Reward availability, eligibility, and redemption details will be
              provided by the business.
            </p>
          </div>

          <p className="mt-8 border-t border-stone-100 pt-5 text-xs text-stone-400">
            Last updated: December 2026
          </p>
        </main>
      </div>
    </div>
  );
}
