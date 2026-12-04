import { supabase, supabaseConfigError } from "@/lib/supabase";

export interface RegisterCustomerInput {
  business_slug: string;
  qr_code: string | null;
  ref?: string | null;
  first_name: string;
  phone: string;
  email: string | null;
  birthday_month: number | null;
  birthday_day: number | null;
  consent: boolean;
  honeypot: string;
}

export type RegisterCustomerStatus = "new" | "returning";

export interface RegisterCustomerResult {
  status: RegisterCustomerStatus;
  rewardCode: string | null;
  dashboardToken: string | null;
}

export type RegisterCustomerErrorCode =
  | "rate_limited"
  | "invalid"
  | "config"
  | "unknown";

export class RegisterCustomerError extends Error {
  code: RegisterCustomerErrorCode;

  constructor(code: RegisterCustomerErrorCode, message: string) {
    super(message);
    this.name = "RegisterCustomerError";
    this.code = code;
  }
}

export async function registerCustomer(
  input: RegisterCustomerInput,
): Promise<RegisterCustomerResult> {
  if (!supabase) {
    throw new RegisterCustomerError("config", supabaseConfigError);
  }

  const { data, error } = await supabase.functions.invoke<{
    status?: RegisterCustomerStatus;
    reward_code?: string | null;
    dashboardToken?: string | null;
    dashboard_token?: string | null;
  }>("register-customer", {
    body: input,
  });

  if (error) {
    const status = (error as { context?: Response }).context?.status;
    if (status === 429) {
      throw new RegisterCustomerError(
        "rate_limited",
        "Too many attempts. Please try again in a little while.",
      );
    }
    if (status === 400) {
      throw new RegisterCustomerError(
        "invalid",
        "Please check your details and try again.",
      );
    }
    throw new RegisterCustomerError(
      "unknown",
      "We couldn't submit your details. Please try again.",
    );
  }

  if (data?.status !== "new" && data?.status !== "returning") {
    throw new RegisterCustomerError(
      "unknown",
      "We couldn't submit your details. Please try again.",
    );
  }

  return {
    status: data.status,
    rewardCode:
      typeof data.reward_code === "string" ? data.reward_code : null,
    dashboardToken:
      typeof data.dashboardToken === "string"
        ? data.dashboardToken
        : typeof data.dashboard_token === "string"
          ? data.dashboard_token
          : null,
  };
}
