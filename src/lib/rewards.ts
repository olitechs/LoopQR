import { supabase, supabaseConfigError } from "@/lib/supabase";

export type RewardStatus = "active" | "redeemed" | "expired";

export interface RewardBusiness {
  name: string;
  logo_url: string | null;
  brand_color: string;
}

export interface RewardSummary {
  code: string;
  title: string;
  description: string | null;
  terms: string | null;
  status: RewardStatus;
  expires_at: string;
  redeemed_at: string | null;
}

export interface RewardDetails {
  business: RewardBusiness;
  reward: RewardSummary;
  customer_first_name: string;
}

export type RewardErrorCode =
  | "not_found"
  | "rate_limited"
  | "invalid"
  | "config"
  | "unknown";

export class RewardError extends Error {
  code: RewardErrorCode;

  constructor(code: RewardErrorCode, message: string) {
    super(message);
    this.name = "RewardError";
    this.code = code;
  }
}

export async function getReward(code: string): Promise<RewardDetails> {
  if (!supabase) {
    throw new RewardError("config", supabaseConfigError);
  }

  const { data, error } = await supabase.functions.invoke<RewardDetails>(
    "get-reward",
    { body: { code } },
  );

  if (error) {
    const status = (error as { context?: Response }).context?.status;
    if (status === 404) {
      throw new RewardError("not_found", "Reward not found.");
    }
    if (status === 429) {
      throw new RewardError(
        "rate_limited",
        "Too many lookups. Please try again in a minute.",
      );
    }
    if (status === 400) {
      throw new RewardError("invalid", "That reward code doesn't look right.");
    }
    throw new RewardError(
      "unknown",
      "We couldn't load this reward. Please try again.",
    );
  }

  if (!data?.reward?.code) {
    throw new RewardError(
      "unknown",
      "We couldn't load this reward. Please try again.",
    );
  }

  return data;
}

export interface StaffReward {
  code: string;
  title: string;
  status: RewardStatus;
  expires_at: string;
  redeemed_at: string | null;
  customer_first_name: string;
}

export interface StaffRedeemResult {
  action: "lookup" | "redeem";
  business: { slug: string; name: string };
  reward: StaffReward;
}

export type RedeemErrorCode =
  | "incorrect_pin"
  | "rate_limited"
  | "not_found"
  | "already_redeemed"
  | "expired"
  | "invalid"
  | "config"
  | "unknown";

export class RedeemError extends Error {
  code: RedeemErrorCode;
  redeemedAt?: string | null;

  constructor(
    code: RedeemErrorCode,
    message: string,
    redeemedAt?: string | null,
  ) {
    super(message);
    this.name = "RedeemError";
    this.code = code;
    this.redeemedAt = redeemedAt;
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

export async function redeemReward(input: {
  businessSlug: string;
  pin: string;
  code: string;
  action: "lookup" | "redeem";
}): Promise<StaffRedeemResult> {
  if (!supabase) {
    throw new RedeemError("config", supabaseConfigError);
  }

  const { data, error } = await supabase.functions.invoke<StaffRedeemResult>(
    "redeem-reward",
    {
      body: {
        business_slug: input.businessSlug,
        pin: input.pin,
        code: input.code,
        action: input.action,
      },
    },
  );

  if (error) {
    const status = (error as { context?: Response }).context?.status;
    const body = await readErrorBody(error);

    if (status === 401) {
      throw new RedeemError(
        "incorrect_pin",
        typeof body?.message === "string"
          ? body.message
          : "Incorrect PIN.",
      );
    }
    if (status === 429) {
      throw new RedeemError(
        "rate_limited",
        typeof body?.message === "string"
          ? body.message
          : "Too many incorrect PIN attempts. Try again in 15 minutes.",
      );
    }
    if (status === 404) {
      throw new RedeemError(
        "not_found",
        typeof body?.message === "string"
          ? body.message
          : "No reward with that code at this business.",
      );
    }
    if (status === 409) {
      throw new RedeemError(
        "already_redeemed",
        typeof body?.message === "string" ? body.message : "Already redeemed.",
        typeof body?.redeemed_at === "string" ? body.redeemed_at : null,
      );
    }
    if (status === 410 || status === 422) {
      throw new RedeemError(
        "expired",
        typeof body?.message === "string"
          ? body.message
          : "This reward has expired.",
      );
    }
    if (status === 400) {
      throw new RedeemError(
        "invalid",
        typeof body?.message === "string"
          ? body.message
          : "Please check the reward code.",
      );
    }

    throw new RedeemError(
      "unknown",
      "We couldn't check this reward. Please try again.",
    );
  }

  if (!data?.reward?.code) {
    throw new RedeemError(
      "unknown",
      "We couldn't check this reward. Please try again.",
    );
  }

  return data;
}
