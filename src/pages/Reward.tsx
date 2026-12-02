import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Gift, RefreshCw } from "lucide-react";

import { PoweredByFooter } from "@/components/PoweredByFooter";
import { RewardCard } from "@/components/rewards/RewardCard";
import { Button } from "@/components/ui/button";
import {
  brandGradient,
  neutralGradient,
  normalizeHexColor,
} from "@/lib/color";
import { getReward, RewardError, type RewardDetails } from "@/lib/rewards";

const CODE_PATTERN = /^[A-Z]{2}-[A-HJ-KM-NP-Z2-9]{4}$/;

type PageState =
  | { status: "loading" }
  | { status: "ready"; reward: RewardDetails }
  | { status: "error"; code: "not_found" | "rate_limited" | "unknown" };

export default function Reward() {
  const { code: rawCode = "" } = useParams<{ code: string }>();
  const code = rawCode.trim().toUpperCase();
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);

    const previousTitle = document.title;
    document.title = "Your reward · LoopQR";

    return () => {
      meta.remove();
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!CODE_PATTERN.test(code)) {
      setState({ status: "error", code: "not_found" });
      return;
    }

    setState({ status: "loading" });

    getReward(code)
      .then((reward) => {
        if (cancelled) {
          return;
        }
        setState({ status: "ready", reward });
        document.title = `${reward.reward.title} · ${reward.business.name}`;
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        if (error instanceof RewardError) {
          if (error.code === "not_found" || error.code === "invalid") {
            setState({ status: "error", code: "not_found" });
            return;
          }
          if (error.code === "rate_limited") {
            setState({ status: "error", code: "rate_limited" });
            return;
          }
        }

        setState({ status: "error", code: "unknown" });
      });

    return () => {
      cancelled = true;
    };
  }, [code, reloadKey]);

  const brandColor =
    state.status === "ready"
      ? normalizeHexColor(state.reward.business.brand_color)
      : null;

  return (
    <div
      className="flex min-h-[100svh] flex-col"
      style={{
        backgroundImage: brandColor
          ? brandGradient(brandColor)
          : neutralGradient,
      }}
    >
      <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col justify-center px-4 py-8 sm:px-5">
        <div aria-live="polite">
          {state.status === "loading" ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div
                className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800"
                aria-label="Loading reward"
              />
              <p className="mt-4 text-sm text-stone-500">
                Loading your reward…
              </p>
            </div>
          ) : null}

          {state.status === "ready" ? (
            <RewardCard
              business={state.reward.business}
              reward={state.reward.reward}
              customerFirstName={state.reward.customer_first_name}
              notchColor="#FAF9F6"
            />
          ) : null}

          {state.status === "error" ? (
            <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                {state.code === "unknown" ? (
                  <RefreshCw className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Gift className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <h1 className="mt-4 text-xl font-semibold tracking-tight text-stone-950">
                {state.code === "not_found"
                  ? "Reward not found"
                  : state.code === "rate_limited"
                    ? "One moment"
                    : "We couldn't load this reward"}
              </h1>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-stone-500">
                {state.code === "not_found"
                  ? "This code doesn't match a reward. Check the link or ask the business where you signed up."
                  : state.code === "rate_limited"
                    ? "Too many lookups from this connection. Try again in a minute."
                    : "Check your connection and give it another try."}
              </p>

              {state.code !== "not_found" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-5 bg-white"
                  onClick={() => setReloadKey((key) => key + 1)}
                >
                  Try again
                </Button>
              ) : (
                <Link
                  to="/"
                  className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-stone-200 px-4 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Go to LoopQR
                </Link>
              )}
            </div>
          ) : null}
        </div>
      </main>

      <PoweredByFooter />
    </div>
  );
}
