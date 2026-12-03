/**
 * Edge copy of the review platform registry.
 *
 * Keep in sync with `src/lib/integrations/reviews/index.ts`. Future API-based
 * review syncing (fetching ratings, importing reviews) plugs in here; the
 * feedback endpoints only need `getReviewUrl`.
 */

export type ReviewPlatformId = "google" | "tripadvisor" | "yelp";

export interface ReviewBusinessSettings {
  google_place_id?: string | null;
  tripadvisor_url?: string | null;
  yelp_url?: string | null;
  review_platforms?: string[] | null;
}

export interface ReviewProvider {
  id: ReviewPlatformId;
  label: string;
  getReviewUrl(business: ReviewBusinessSettings): string | null;
  // Future: syncReviews(business), getRating(business)
}

export interface ReviewPlatform {
  id: ReviewPlatformId;
  label: string;
  url: string;
}

export const REVIEW_PLATFORM_IDS: ReviewPlatformId[] = [
  "google",
  "tripadvisor",
  "yelp",
];

const PLATFORM_LABELS: Record<ReviewPlatformId, string> = {
  google: "Google",
  tripadvisor: "TripAdvisor",
  yelp: "Yelp",
};

const GOOGLE_PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{10,255}$/;

function parseHttpUrl(value: string | null | undefined): URL | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function isGooglePlaceId(value: string | null | undefined): boolean {
  return Boolean(value && GOOGLE_PLACE_ID_PATTERN.test(value.trim()));
}

export function isValidTripAdvisorUrl(value: string | null | undefined): boolean {
  const url = parseHttpUrl(value);
  return Boolean(url && /(^|\.)tripadvisor\.[a-z.]+$/i.test(url.hostname));
}

export function isValidYelpUrl(value: string | null | undefined): boolean {
  const url = parseHttpUrl(value);
  return Boolean(url && /(^|\.)yelp\.[a-z.]+$/i.test(url.hostname));
}

export function isReviewPlatformId(value: string): value is ReviewPlatformId {
  return (REVIEW_PLATFORM_IDS as string[]).includes(value);
}

export function normalizePlatformOrder(
  value: string[] | null | undefined,
): ReviewPlatformId[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const seen = new Set<ReviewPlatformId>();
  const ordered: ReviewPlatformId[] = [];

  for (const item of value) {
    if (!isReviewPlatformId(item) || seen.has(item)) {
      continue;
    }
    seen.add(item);
    ordered.push(item);
  }

  return ordered;
}

export const googleReviewProvider: ReviewProvider = {
  id: "google",
  label: PLATFORM_LABELS.google,
  getReviewUrl(business) {
    const placeId = business.google_place_id?.trim();
    if (!placeId || !GOOGLE_PLACE_ID_PATTERN.test(placeId)) {
      return null;
    }

    return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
  },
};

export const tripAdvisorReviewProvider: ReviewProvider = {
  id: "tripadvisor",
  label: PLATFORM_LABELS.tripadvisor,
  getReviewUrl(business) {
    const url = parseHttpUrl(business.tripadvisor_url);
    if (!url || !/(^|\.)tripadvisor\.[a-z.]+$/i.test(url.hostname)) {
      return null;
    }
    return url.toString();
  },
};

export const yelpReviewProvider: ReviewProvider = {
  id: "yelp",
  label: PLATFORM_LABELS.yelp,
  getReviewUrl(business) {
    const url = parseHttpUrl(business.yelp_url);
    if (!url || !/(^|\.)yelp\.[a-z.]+$/i.test(url.hostname)) {
      return null;
    }
    return url.toString();
  },
};

export const REVIEW_PROVIDERS: Record<ReviewPlatformId, ReviewProvider> = {
  google: googleReviewProvider,
  tripadvisor: tripAdvisorReviewProvider,
  yelp: yelpReviewProvider,
};

/** Configured, ordered platforms that actually have a usable review URL. */
export function getReviewPlatforms(
  business: ReviewBusinessSettings,
): ReviewPlatform[] {
  return normalizePlatformOrder(business.review_platforms).flatMap((id) => {
    const provider = REVIEW_PROVIDERS[id];
    const url = provider?.getReviewUrl(business);
    return url ? [{ id, label: provider.label, url }] : [];
  });
}

export function getReviewUrl(
  platform: ReviewPlatformId,
  business: ReviewBusinessSettings,
): string | null {
  return REVIEW_PROVIDERS[platform]?.getReviewUrl(business) ?? null;
}

export function getPlatformLabel(platform: ReviewPlatformId): string {
  return PLATFORM_LABELS[platform] ?? platform;
}

export function buildReviewUrl(
  platform: ReviewPlatformId,
  business: ReviewBusinessSettings,
): string | null {
  return getReviewUrl(platform, business);
}
