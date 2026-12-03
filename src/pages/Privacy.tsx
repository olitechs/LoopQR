import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function Privacy() {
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
            Privacy
          </h1>

          <div className="mt-6 space-y-6 text-sm leading-6 text-stone-600">
            <p>
              LoopQR helps local businesses turn QR code visits into repeat
              customers. This page explains the small amount of information
              collected when you open a business page.
            </p>

            <section>
              <h2 className="text-sm font-semibold text-stone-900">
                What we collect
              </h2>
              <p className="mt-1.5">
                When you scan a LoopQR code, we save an anonymous scan record.
                It includes the business, the QR code that was used, your
                browser&apos;s user-agent string, and the time of the visit. We
                do not collect your name, phone number, or email address at this
                stage.
              </p>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-stone-900">AI assistant</h2>
              <p className="mt-1.5">If a business enables the menu assistant, your chat messages are processed by an AI provider to answer questions about that business&apos;s menu or services and are stored so the owner can improve service. We do not store payment details. The business owner can delete conversations from the dashboard. The assistant only answers from the business&apos;s own catalog; for allergies, please confirm with the team.</p>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-stone-900">
                How it is used
              </h2>
              <p className="mt-1.5">
                Scan information helps a business understand which codes are
                being used. It is not sold or used for third-party advertising.
              </p>
            </section>

            <section>
              <h2 className="text-sm font-semibold text-stone-900">
                Where it is stored
              </h2>
              <p className="mt-1.5">
                Data is stored securely in Supabase and protected with
                row-level security rules.
              </p>
            </section>
          </div>

          <p className="mt-8 border-t border-stone-100 pt-5 text-xs text-stone-400">
            Last updated: December 2026
          </p>
        </main>
      </div>
    </div>
  );
}
