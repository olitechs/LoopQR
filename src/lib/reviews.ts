import {
  isReviewPlatformId,
  type ReviewPlatformId,
} from "@/lib/integrations/reviews";
import { supabase, supabaseConfigError } from "@/lib/supabase";

export interface ReviewBusinessDisplay {
  name: string;
  logo_url: string | null;
  brand_color: string;
}

export interface ReviewPlatformOption {
  id: ReviewPlatformId;
  label: string;
  url: string;
}

export interface ValidReviewContext {
  valid: true;
  state: "valid";
  business: ReviewBusinessDisplay;
  customer_first_name: string;
  platforms: ReviewPlatformOption[];
  expires_at: string;
}

export interface InvalidReviewContext {
  valid: false;
  state: "expired" | "used" | "invalid";
  business?: ReviewBusinessDisplay;
  message: string;
}

export type ReviewContext = ValidReviewContext | InvalidReviewContext;

export type ReviewErrorCode =
  | "invalid"
  | "expired"
  | "used"
  | "rate_limited"
  | "already_submitted"
  | "rating_locked"
  | "config"
  | "unknown";

export class ReviewError extends Error {
  code: ReviewErrorCode;
  state?: string;

  constructor(code: ReviewErrorCode, message: string, state?: string) {
    super(message);
    this.name = "ReviewError";
    this.code = code;
    this.state = state;
  }
}

async function readErrorBody(
  error: unknown,
): Promise<Record<string, unknown> | null> {
  const response = (error as { context?: Response }).context;
  if (!response) {
    return null;
  }

  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizePlatform(value: unknown): ReviewPlatformOption | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    !isReviewPlatformId(item.id) ||
    typeof item.label !== "string" ||
    typeof item.url !== "string"
  ) {
    return null;
  }

  return { id: item.id, label: item.label, url: item.url };
}

export async function getReviewContext(token: string): Promise<ReviewContext> {
  if (!supabase) {
    throw new ReviewError("config", supabaseConfigError);
  }

  const { data, error } = await supabase.functions.invoke<ReviewContext>(
    "get-review-context",
    { body: { token } },
  );

  if (error) {
    const status = (error as { context?: Response }).context?.status;
    if (status === 429) {
      throw new ReviewError(
        "rate_limited",
        "Too many requests from this connection. Try again in a minute.",
      );
    }

    const body = await readErrorBody(error);
    const message =
      typeof body?.message === "string"
        ? body.message
        : "We couldn't load this review link.";

    if (status === 404) {
      throw new ReviewError("invalid", message, "invalid");
    }

    throw new ReviewError("unknown", message);
  }

  if (!data) {
    throw new ReviewError("unknown", "We couldn't load this review link.");
  }

  if (data.valid) {
    return {
      ...data,
      platforms: (data.platforms ?? [])
        .map(normalizePlatform)
        .filter((item): item is ReviewPlatformOption => item !== null),
    };
  }

  if (data.state === "invalid") {
    throw new ReviewError("invalid", data.message, data.state);
  }

  return data;
}

export interface SubmitFeedbackInput {
  token: string;
  rating: number;
  comment?: string | null;
  contactOk?: boolean;
  serviceRating?: number | null;
  foodRating?: number | null;
  atmosphereRating?: number | null;
  platformClicked?: ReviewPlatformId | null;
  honeypot?: string;
}

export interface SubmitFeedbackResult {
  ok: boolean;
  updated?: boolean;
  rating?: number;
  low_rating?: boolean;
  owner_notified?: boolean;
}

export async function submitFeedback(
  input: SubmitFeedbackInput,
): Promise<SubmitFeedbackResult> {
  if (!supabase) {
    throw new ReviewError("config", supabaseConfigError);
  }

  const payload: Record<string, unknown> = {
    token: input.token,
    rating: input.rating,
    comment: input.comment,
    contact_ok: input.contactOk,
    honeypot: input.honeypot ?? "",
  };
  if (input.platformClicked !== undefined) {
    payload.platform_clicked = input.platformClicked;
  }
  if (input.serviceRating != null) payload.service_rating = input.serviceRating;
  if (input.foodRating != null) payload.food_rating = input.foodRating;
  if (input.atmosphereRating != null) payload.atmosphere_rating = input.atmosphereRating;
  if (input.contactOk != null) payload.contact_ok = input.contactOk;

  const { data, error } = await supabase.functions.invoke<SubmitFeedbackResult>(
    "submit-feedback",
    { body: payload },
  );

  if (error) {
    const status = (error as { context?: Response }).context?.status;
    const body = await readErrorBody(error);
    const message =
      typeof body?.message === "string"
        ? body.message
        : "We couldn't save your feedback.";

    if (status === 429) {
      throw new ReviewError("rate_limited", message);
    }
    if (status === 410) {
      throw new ReviewError("expired", message, "expired");
    }
    if (status === 409) {
      const code =
        body?.error === "rating_locked" ? "rating_locked" : "already_submitted";
      throw new ReviewError(code, message, "used");
    }
    if (status === 400) {
      throw new ReviewError("invalid", message);
    }
    if (status === 404) {
      throw new ReviewError("invalid", message, "invalid");
    }

    throw new ReviewError("unknown", message);
  }

  return data ?? { ok: true };
}

export function recordPlatformClick(
  token: string,
  rating: number,
  platform: ReviewPlatformId,
): void {
  // Best effort: the review tab opens immediately, so we never block it on
  // this request. A failure is silent by design.
  void submitFeedback({
    token,
    rating,
    platformClicked: platform,
  }).catch(() => undefined);
}
