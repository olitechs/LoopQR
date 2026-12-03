import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  StatusPill,
  Toggle,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  getReviewSettings,
  listFeedback,
  updateFeedbackStatus,
  updateReviewSettings,
} from "@/lib/dashboard/api";
import {
  buildReviewUrl,
  type ReviewPlatformId,
} from "@/lib/integrations/reviews";
import type { FeedbackRow } from "@/lib/dashboard/types";
import { FeedbackStatsCard } from "@/components/dashboard/FeedbackStatsCard";



const PLATFORM_ORDER: ReviewPlatformId[] = ["google", "tripadvisor", "yelp"];
const PLATFORM_LABELS: Record<ReviewPlatformId, string> = {
  google: "Google",
  tripadvisor: "TripAdvisor",
  yelp: "Yelp",
};

function StarRating({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5 text-amber-500"
      role="img"
      aria-label={`Rated ${rating} out of 5`}
    >
      {Array.from({ length: 5 }).map((_, index) => (
        <Star
          key={index}
          className={`h-3.5 w-3.5 ${
            index < Math.round(rating) ? "fill-amber-500 text-amber-500" : "text-stone-300"
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function ReviewSettingsForm({ businessId }: { businessId: string }) {
  const query = useQuery({
    queryKey: ["dashboard", "review-settings", businessId],
    queryFn: () => getReviewSettings(businessId),
    enabled: Boolean(businessId),
  });

  const [googlePlaceId, setGooglePlaceId] = useState("");
  const [tripadvisorUrl, setTripadvisorUrl] = useState("");
  const [yelpUrl, setYelpUrl] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [notifyLowRatings, setNotifyLowRatings] = useState(true);
  const [platforms, setPlatforms] = useState<ReviewPlatformId[]>(["google"]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setGooglePlaceId(query.data.google_place_id ?? "");
    setTripadvisorUrl(query.data.tripadvisor_url ?? "");
    setYelpUrl(query.data.yelp_url ?? "");
    setOwnerEmail(query.data.owner_email ?? "");
    setNotifyLowRatings(query.data.owner_notify_low_ratings ?? true);
    setPlatforms(query.data.review_platforms?.length ? query.data.review_platforms : ["google"]);
  }, [query.data]);

  const draft = {
    google_place_id: googlePlaceId.trim() || null,
    tripadvisor_url: tripadvisorUrl.trim() || null,
    yelp_url: yelpUrl.trim() || null,
    review_platforms: platforms,
    owner_email: ownerEmail.trim() || null,
    owner_notify_low_ratings: notifyLowRatings,
  };

  function movePlatform(platform: ReviewPlatformId, dir: -1 | 1) {
    setPlatforms((current) => {
      const index = current.indexOf(platform);
      const next = [...current];
      const swap = index + dir;
      if (index < 0 || swap < 0 || swap >= next.length) return current;
      [next[index], next[swap]] = [next[swap], next[index]];
      return next;
    });
  }

  function testLink(platform: ReviewPlatformId) {
    const url = buildReviewUrl(platform, draft);
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleSave() {
    if (!businessId || saving) return;
    setSaving(true);
    try {
      await updateReviewSettings(businessId, draft);
      await query.refetch();
    } finally {
      setSaving(false);
    }
  }

  const enabledPlatforms = PLATFORM_ORDER.filter((id) => platforms.includes(id));

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">Review platforms</h2>
      <p className="mt-1 text-xs text-stone-500">
        Customers see one button per enabled platform, in the saved order.
      </p>

      {query.isPending ? (
        <div className="mt-4"><LoadingBlock rows={3} /></div>
      ) : query.isError ? (
        <div className="mt-4"><ErrorState title="Couldn't load review settings" onRetry={() => void query.refetch()} /></div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Google Place ID" htmlFor="google-place-id">
              <Input id="google-place-id" value={googlePlaceId} onChange={(e) => setGooglePlaceId(e.target.value)} className="h-12" />
            </Field>
            <Field label="Owner email" htmlFor="owner-email">
              <Input id="owner-email" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} className="h-12" />
            </Field>
            <Field label="TripAdvisor URL" htmlFor="tripadvisor-url">
              <Input id="tripadvisor-url" value={tripadvisorUrl} onChange={(e) => setTripadvisorUrl(e.target.value)} className="h-12" />
            </Field>
            <Field label="Yelp URL" htmlFor="yelp-url">
              <Input id="yelp-url" value={yelpUrl} onChange={(e) => setYelpUrl(e.target.value)} className="h-12" />
            </Field>
          </div>

          <Toggle
            checked={notifyLowRatings}
            onChange={setNotifyLowRatings}
            label="Notify owner on low ratings"
            description="Email the owner email when a 1-3 star review arrives."
          />

          <div>
            <p className="text-sm font-medium text-stone-800">Platform order</p>
            <ul className="mt-2 space-y-2">
              {enabledPlatforms.map((id, index) => (
                <li key={id} className="flex items-center justify-between rounded-control border border-stone-200 bg-white px-3 py-2 text-sm">
                  <span>{PLATFORM_LABELS[id]}</span>
                  <span className="flex gap-1">
                    <button type="button" aria-label="Move up" onClick={() => movePlatform(id, -1)} disabled={index === 0} className="rounded p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-30">?</button>
                    <button type="button" aria-label="Move down" onClick={() => movePlatform(id, 1)} disabled={index === enabledPlatforms.length - 1} className="rounded p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-30">?</button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-stone-600">
              {PLATFORM_ORDER.map((id) => (
                <label key={id} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={platforms.includes(id)}
                    onChange={(e) =>
                      setPlatforms((current) =>
                        e.target.checked ? [...current, id] : current.filter((x) => x !== id),
                      )
                    }
                  />
                  {PLATFORM_LABELS[id]}
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11 bg-stone-900 text-white hover:bg-stone-800" disabled={saving} onClick={() => void handleSave()}>
              {saving ? "Saving�" : "Save review settings"}
            </Button>
            {enabledPlatforms.map((id) => (
              <Button key={id} type="button" variant="outline" className="h-11 bg-white" onClick={() => testLink(id)}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Test link � {PLATFORM_LABELS[id]}
              </Button>
            ))}
          </div>
        </div>
      )}
    </DashboardCard>
  );
}

export default function Reviews() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const feedbackQuery = useQuery<FeedbackRow[]>({
    queryKey: ["dashboard", "feedback", businessId],
    queryFn: () => listFeedback(businessId!),
    enabled: Boolean(businessId),
  });

  const [ratingFilter, setRatingFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | FeedbackRow["status"]>("new");

  const feedback = feedbackQuery.data ?? [];
  const filtered = ratingFilter === "all" ? feedback : feedback.filter((row) => row.rating === ratingFilter);
  const visible = statusFilter === "all" ? filtered : filtered.filter((row) => row.status === statusFilter);

  async function handleStatus(row: FeedbackRow, status: FeedbackRow["status"]) {
    if (!businessId) return;
    try {
      await updateFeedbackStatus(row.id, status);
    } catch {
      // Refetch on the next render will resync.
    }
  }

  if (!businessId) {
    return (
      <div className="rounded-card border border-stone-200 bg-white p-8 text-center shadow-card">
        <h1 className="text-lg font-semibold tracking-tight text-stone-950">No business selected</h1>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">Feedback & Reviews</h1>
        <p className="mt-1.5 text-sm leading-6 text-stone-500">Review platforms and the feedback inbox.</p>
      </div>

<FeedbackStatsCard businessId={businessId} />

      <ReviewSettingsForm businessId={businessId} />

      <DashboardCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold tracking-tight text-stone-950">Feedback inbox</h2>
          <div className="flex flex-wrap gap-2">
            {([1, 2, 3, 4, 5, "all"] as Array<number | "all">).map((rating) => (
              <button
                key={String(rating)}
                type="button"
                onClick={() => setRatingFilter(rating)}
                aria-pressed={ratingFilter === rating}
                className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${
                  ratingFilter === rating ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                }`}
              >
                {rating === "all" ? "All ratings" : `${rating} star${rating === 1 ? "" : "s"}`}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(["new", "in_progress", "resolved", "all"] as Array<"new" | "in_progress" | "resolved" | "all">).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              aria-pressed={statusFilter === status}
              className={`h-9 rounded-full border px-3 text-xs font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${
                statusFilter === status ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              {status === "all" ? "All" : status.replace("_", " ")}
            </button>
          ))}
        </div>

        {feedbackQuery.isPending ? (
          <div className="mt-4"><LoadingBlock rows={3} /></div>
        ) : feedbackQuery.isError ? (
          <div className="mt-4"><ErrorState title="Couldn't load feedback" onRetry={() => void feedbackQuery.refetch()} /></div>
        ) : visible.length === 0 ? (
          <EmptyState icon={Star} title="No feedback found" description="Reviews and ratings will show up here." />
        ) : (
          <ul className="mt-4 space-y-2">
            {visible.map((row) => (
              <li key={row.id} className="rounded-control border border-stone-100 bg-stone-50 px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <StarRating rating={row.rating} />
                    <p className="mt-1 text-sm font-medium text-stone-900">
                      {row.customer_first_name ? `${row.customer_first_name} � ` : ""}
                      {row.comment ?? "No comment"}
                    </p>
                  </div>
                  <StatusPill tone={row.status === "resolved" ? "neutral" : row.status === "in_progress" ? "warning" : "danger"}>
                    {row.status}
                  </StatusPill>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" className="h-9 bg-white" onClick={() => void handleStatus(row, row.status === "new" ? "in_progress" : "resolved")}>
                    {row.status === "new" ? "Start work" : "Mark resolved"}
                  </Button>
                  <Button type="button" variant="ghost" className="h-9 text-stone-500" onClick={() => void handleStatus(row, "new")}>
                    Reopen
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}