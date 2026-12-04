import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronDown, Check, Link2, Loader2, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  copyRewardLink,
  RewardCard,
} from "@/components/rewards/RewardCard";
import {
  RegisterCustomerError,
  registerCustomer,
  type RegisterCustomerResult,
} from "@/lib/customers";
import {
  getReward,
  type RewardDetails,
} from "@/lib/rewards";
import { normalizeHexColor, withAlpha } from "@/lib/color";
import { useSound } from "@/lib/sound";
import {
  COUNTRY_OPTIONS,
  DEFAULT_COUNTRY,
  MONTHS,
  countryName,
  daysInMonth,
  formatPhoneAsYouType,
  parsePhoneToE164,
} from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { CountryCode } from "libphonenumber-js";

const claimSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(1, "Please add your first name.")
      .max(80, "That name is a little too long."),
    phoneCountry: z.string().min(2),
    phone: z
      .string()
      .trim()
      .min(1, "Enter your mobile number.")
      .max(32, "That number is a little too long."),
    email: z
      .string()
      .trim()
      .max(254, "That email is a little too long.")
      .refine(
        (value) => value === "" || z.string().email().safeParse(value).success,
        "Enter a valid email or leave it blank.",
      ),
    birthdayMonth: z.string(),
    birthdayDay: z.string(),
    consent: z.boolean().refine((value) => value === true, {
      message: "Please agree to continue.",
    }),
    website: z.string().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    const countryIsKnown = COUNTRY_OPTIONS.some(
      (country) => country.code === data.phoneCountry,
    );

    if (!countryIsKnown) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phoneCountry"],
        message: "Choose a country.",
      });
    }

    if (data.phone && countryIsKnown) {
      const phone = parsePhoneToE164(
        data.phone,
        data.phoneCountry as CountryCode,
      );
      if (!phone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["phone"],
          message: `Enter a valid mobile number for ${countryName(data.phoneCountry)}.`,
        });
      }
    }

    const month = data.birthdayMonth ? Number(data.birthdayMonth) : null;
    const day = data.birthdayDay ? Number(data.birthdayDay) : null;

    if ((month === null) !== (day === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [month === null ? "birthdayMonth" : "birthdayDay"],
        message: "Choose both a month and day, or leave birthday blank.",
      });
    }

    if (month !== null && (month < 1 || month > 12)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["birthdayMonth"],
        message: "Choose a valid month.",
      });
    }

    if (day !== null && month !== null && day > daysInMonth(month)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["birthdayDay"],
        message: "That day doesn't exist in the selected month.",
      });
    }
  });

type ClaimFormValues = z.infer<typeof claimSchema>;

const defaultValues: ClaimFormValues = {
  firstName: "",
  phoneCountry: DEFAULT_COUNTRY,
  phone: "",
  email: "",
  birthdayMonth: "",
  birthdayDay: "",
  consent: false,
  website: "",
};

interface ClaimRewardFormProps {
  businessName: string;
  businessSlug: string;
  brandColor: string;
  qrCode: string | null;
  referralRef?: string | null;
  onClose: () => void;
}

export function ClaimRewardForm({
  businessName,
  businessSlug,
  brandColor,
  qrCode,
  referralRef,
  onClose,
}: ClaimRewardFormProps) {
  const color = normalizeHexColor(brandColor);
  const [result, setResult] = useState<RegisterCustomerResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);

  const {
    control,
    formState: { errors, isSubmitting, isValid, touchedFields, submitCount },
    getValues,
    handleSubmit,
    register,
    setValue,
    trigger,
    watch,
  } = useForm<ClaimFormValues>({
    resolver: zodResolver(claimSchema),
    mode: "onChange",
    defaultValues,
  });

  const country =
    (useWatch({ control, name: "phoneCountry" }) as CountryCode) ||
    DEFAULT_COUNTRY;
  const birthdayMonth = useWatch({ control, name: "birthdayMonth" });
  const monthNumber = birthdayMonth ? Number(birthdayMonth) : null;
  const availableDays = monthNumber ? daysInMonth(monthNumber) : 31;
  const { play } = useSound();

  const values = watch();

  const showError = (
    error: { message?: string } | undefined,
    field: keyof ClaimFormValues,
  ) =>
    Boolean(error) && Boolean(touchedFields[field] || submitCount > 0);

  useEffect(() => {
    if (result) {
      successHeadingRef.current?.focus();
    }
  }, [result]);

  async function onSubmit(formValues: ClaimFormValues) {
    setSubmitError(null);

    const phone = parsePhoneToE164(
      formValues.phone,
      formValues.phoneCountry as CountryCode,
    );

    if (!phone) {
      setSubmitError("Enter a valid mobile number.");
      return;
    }

    try {
      const registration = await registerCustomer({
        business_slug: businessSlug,
        qr_code: qrCode,
        ref: referralRef ?? null,
        first_name: formValues.firstName.trim(),
        phone,
        email: formValues.email.trim() || null,
        birthday_month: formValues.birthdayMonth
          ? Number(formValues.birthdayMonth)
          : null,
        birthday_day: formValues.birthdayDay
          ? Number(formValues.birthdayDay)
          : null,
        consent: true,
        honeypot: formValues.website ?? "",
      });
      setResult(registration);
      if (registration.dashboardToken) {
        sessionStorage.setItem("lq_dashboard_token", registration.dashboardToken);
      }
      play("success");
    } catch (error) {
      if (error instanceof RegisterCustomerError) {
        if (error.code === "rate_limited") {
          setSubmitError(
            "Too many attempts from this connection. Please try again in a little while.",
          );
        } else if (error.code === "config") {
          setSubmitError(
            "This form isn't connected yet. Please try again later.",
          );
        } else if (error.code === "invalid") {
          setSubmitError("Please check your details and try again.");
        } else {
          setSubmitError(
            "We couldn't submit your details. Please try again in a moment.",
          );
        }
      } else {
        setSubmitError(
          "We couldn't submit your details. Please try again in a moment.",
        );
      }
    }
  }

  if (result) {
    return (
      <SuccessState
        result={result}
        firstName={values.firstName.trim()}
        businessName={businessName}
        brandColor={color}
        headingRef={successHeadingRef}
        onClose={onClose}
      />
    );
  }

  const consentText = `I agree to receive text messages and emails with offers from ${businessName}. Msg & data rates may apply. Reply STOP to opt out.`;
  const firstNameError = errors.firstName;
  const phoneError = errors.phone;
  const emailError = errors.email;
  const monthError = errors.birthdayMonth;
  const dayError = errors.birthdayDay;
  const consentError = errors.consent;

  return (
    <div
      style={
        {
          "--tw-ring-color": color,
          "--brand-color": color,
        } as CSSProperties
      }
    >
      <div className="pr-10">
        <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-stone-950">
          Claim your reward
        </h2>
        <p className="mt-1 text-sm leading-6 text-stone-500">
          Tell us a little about you.
        </p>
      </div>

      <form
        className="mt-6 space-y-5"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        <div>
          <label
            htmlFor="first-name"
            className="mb-1.5 block text-sm font-medium text-stone-800"
          >
            First name <span className="text-stone-400">*</span>
          </label>
          <Input
            id="first-name"
            autoComplete="given-name"
            autoCapitalize="words"
            autoFocus
            enterKeyHint="next"
            placeholder="Jamie"
            aria-invalid={Boolean(firstNameError)}
            aria-describedby={firstNameError ? "first-name-error" : undefined}
            className="focus-visible:ring-[color:var(--brand-color)]"
            {...register("firstName")}
          />
          {showError(firstNameError, "firstName") ? (
            <p
              id="first-name-error"
              role="alert"
              className="mt-1.5 text-xs text-red-600"
            >
              {firstNameError?.message}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="phone"
            className="mb-1.5 block text-sm font-medium text-stone-800"
          >
            Mobile phone <span className="text-stone-400">*</span>
          </label>
          <div
            className={cn(
              "flex overflow-hidden rounded-xl border bg-white shadow-sm transition focus-within:ring-2 focus-within:ring-[color:var(--brand-color)] focus-within:ring-offset-2",
              phoneError && (touchedFields.phone || submitCount > 0)
                ? "border-red-300"
                : "border-stone-200",
            )}
          >
            <div className="relative flex items-center border-r border-stone-200 bg-stone-50/70">
              <select
                aria-label="Country"
                className="h-12 w-[104px] appearance-none bg-transparent pl-3 pr-8 text-sm font-medium text-stone-700 outline-none"
                {...register("phoneCountry", {
                  onChange: (event) => {
                    const nextCountry = event.target.value as CountryCode;
                    const currentPhone = getValues("phone");
                    if (currentPhone) {
                      setValue(
                        "phone",
                        formatPhoneAsYouType(currentPhone, nextCountry),
                        { shouldDirty: true, shouldValidate: true },
                      );
                    } else {
                      void trigger("phone");
                    }
                  },
                })}
              >
                {COUNTRY_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.code} +{option.callingCode}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 h-4 w-4 text-stone-400"
                aria-hidden="true"
              />
            </div>

            <Controller
              control={control}
              name="phone"
              render={({ field }) => (
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  enterKeyHint="next"
                  value={field.value}
                  onChange={(event) =>
                    field.onChange(
                      formatPhoneAsYouType(event.target.value, country),
                    )
                  }
                  onBlur={field.onBlur}
                  placeholder={country === "US" ? "(555) 014-2290" : "Mobile number"}
                  aria-invalid={Boolean(phoneError)}
                  aria-describedby={phoneError ? "phone-error" : undefined}
                  className="h-12 min-w-0 flex-1 bg-transparent px-3.5 text-base text-stone-900 outline-none placeholder:text-stone-400"
                />
              )}
            />
          </div>
          {showError(phoneError, "phone") ? (
            <p
              id="phone-error"
              role="alert"
              className="mt-1.5 text-xs text-red-600"
            >
              {phoneError?.message}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-sm font-medium text-stone-800"
          >
            Email <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            enterKeyHint="next"
            placeholder="you@example.com"
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? "email-error" : undefined}
            className="focus-visible:ring-[color:var(--brand-color)]"
            {...register("email")}
          />
          {showError(emailError, "email") ? (
            <p
              id="email-error"
              role="alert"
              className="mt-1.5 text-xs text-red-600"
            >
              {emailError?.message}
            </p>
          ) : null}
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-stone-800">
            Birthday{" "}
            <span className="font-normal text-stone-400">(optional)</span>
          </legend>
          <div className="grid grid-cols-[1fr_104px] gap-2">
            <div className="relative">
              <label htmlFor="birthday-month" className="sr-only">
                Birthday month
              </label>
              <select
                id="birthday-month"
                aria-invalid={Boolean(monthError)}
                aria-describedby="birthday-helper"
                className="h-12 w-full appearance-none rounded-xl border border-stone-200 bg-white pl-3.5 pr-9 text-base text-stone-900 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-color)] focus-visible:ring-offset-2"
                {...register("birthdayMonth", {
                  onChange: (event) => {
                    const nextMonth = Number(event.target.value);
                    const currentDay = Number(getValues("birthdayDay"));

                    if (!nextMonth) {
                      setValue("birthdayDay", "", {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    } else if (
                      currentDay &&
                      currentDay > daysInMonth(nextMonth)
                    ) {
                      setValue("birthdayDay", "", {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }
                  },
                })}
              >
                <option value="">Month</option>
                {MONTHS.map((month) => (
                  <option key={month.value} value={month.value}>
                    {month.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
            </div>

            <div className="relative">
              <label htmlFor="birthday-day" className="sr-only">
                Birthday day
              </label>
              <select
                id="birthday-day"
                autoComplete="bday-day"
                disabled={!monthNumber}
                aria-invalid={Boolean(dayError)}
                aria-describedby="birthday-helper"
                className="h-12 w-full appearance-none rounded-xl border border-stone-200 bg-white pl-3.5 pr-9 text-base text-stone-900 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-color)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-400"
                {...register("birthdayDay")}
              >
                <option value="">Day</option>
                {Array.from({ length: availableDays }, (_, index) => index + 1).map(
                  (day) => (
                    <option key={day} value={day}>
                      {day}
                    </option>
                  ),
                )}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
            </div>
          </div>
          <p id="birthday-helper" className="mt-1.5 text-xs text-stone-400">
            For a birthday gift.
          </p>
          {showError(monthError, "birthdayMonth") ? (
            <p role="alert" className="mt-1 text-xs text-red-600">
              {monthError?.message}
            </p>
          ) : null}
          {showError(dayError, "birthdayDay") ? (
            <p role="alert" className="mt-1 text-xs text-red-600">
              {dayError?.message}
            </p>
          ) : null}
        </fieldset>

        <div>
          <div className="flex items-start gap-3">
            <Controller
              control={control}
              name="consent"
              render={({ field }) => (
                <Checkbox
                  id="consent"
                  ref={field.ref}
                  checked={field.value}
                  onCheckedChange={(checked) =>
                    field.onChange(checked === true)
                  }
                  onBlur={field.onBlur}
                  aria-invalid={Boolean(consentError)}
                  aria-describedby="consent-helper"
                  className="mt-0.5 focus-visible:ring-[color:var(--brand-color)]"
                  style={
                    field.value
                      ? {
                          backgroundColor: color,
                          borderColor: color,
                        }
                      : undefined
                  }
                />
              )}
            />
            <div className="min-w-0">
              <label
                htmlFor="consent"
                className="block cursor-pointer text-[13px] leading-5 text-stone-600"
              >
                {consentText}
              </label>
              <div className="mt-0.5 flex items-center gap-4">
                <Link
                  to="/terms"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center text-xs font-medium underline underline-offset-4"
                  style={{ color }}
                >
                  Terms
                </Link>
                <Link
                  to="/privacy"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center text-xs font-medium underline underline-offset-4"
                  style={{ color }}
                >
                  Privacy
                </Link>
              </div>
            </div>
          </div>
          {showError(consentError, "consent") ? (
            <p
              id="consent-helper"
              role="alert"
              className="mt-1 text-xs text-red-600"
            >
              {consentError?.message}
            </p>
          ) : (
            <p id="consent-helper" className="mt-1 text-xs text-stone-400">
              Required to claim your reward.
            </p>
          )}
        </div>

        <div className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden">
          <label htmlFor="website">Website</label>
          <input
            id="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            {...register("website")}
          />
        </div>

        {submitError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm leading-5 text-red-700"
          >
            {submitError}
          </div>
        ) : null}

        <Button
          type="submit"
          size="lg"
          disabled={!isValid || isSubmitting}
          className="h-14 w-full rounded-2xl text-base font-semibold text-white transition-[transform,opacity] hover:opacity-90 focus-visible:ring-[color:var(--brand-color)] active:scale-[0.985] disabled:hover:opacity-100"
          style={{
            backgroundColor: color,
            boxShadow: `0 16px 30px -18px ${withAlpha(color, 0.85)}`,
          }}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 " aria-hidden="true" />
              Getting your reward
            </>
          ) : (
            "Get my reward"
          )}
        </Button>
      </form>
    </div>
  );
}

function SuccessState({
  result,
  firstName,
  businessName,
  brandColor,
  headingRef,
  onClose,
}: {
  result: RegisterCustomerResult;
  firstName: string;
  businessName: string;
  brandColor: string;
  headingRef: RefObject<HTMLHeadingElement>;
  onClose: () => void;
}) {
  const { play } = useSound();
  const [reward, setReward] = useState<RewardDetails | null>(null);
  const [rewardFailed, setRewardFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const rewardCode = result.rewardCode;

  useEffect(() => {
    let cancelled = false;

    if (!rewardCode) {
      return;
    }

    getReward(rewardCode)
      .then((details) => {
        if (!cancelled) {
          setReward(details);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRewardFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [rewardCode]);

  async function handleSaveLink() {
    if (!rewardCode) {
      return;
    }

    try {
      await copyRewardLink(`${window.location.origin}/r/${rewardCode}`);
      play("copy");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="py-2"
      role="status"
      aria-live="polite"
      style={{ "--brand-color": brandColor } as CSSProperties}
    >
      <div className="text-center">
        <div
          className="mx-auto flex h-20 w-20 items-center justify-center rounded-full motion-safe:animate-check-pop"
          style={{ backgroundColor: withAlpha(brandColor, 0.13) }}
        >
          <div
            className="flex h-14 w-14 items-center justify-center rounded-full"
            style={{ backgroundColor: brandColor }}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-7 w-7"
              fill="none"
              stroke="white"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                pathLength={100}
                strokeDasharray={100}
                className="motion-safe:animate-check-draw"
              />
            </svg>
          </div>
        </div>

        <h2
          ref={headingRef}
          tabIndex={-1}
          className="mt-6 text-[24px] font-semibold tracking-[-0.03em] text-stone-950 outline-none"
        >
          {result.status === "returning"
            ? `Welcome back, ${firstName}!`
            : `You're in, ${firstName}!`}
        </h2>

        {!rewardCode ? (
          <p className="mx-auto mt-2 max-w-[19rem] text-sm leading-6 text-stone-500">
            Your welcome reward has already been claimed. Ask our team about
            your next visit.
          </p>
        ) : null}
      </div>

      {rewardCode ? (
        <div className="mt-6 text-left">
          {reward ? (
            <RewardCard
              business={reward.business}
              reward={reward.reward}
              customerFirstName={reward.customer_first_name}
              compact
              notchColor="#FFFFFF"
            />
          ) : rewardFailed ? (
            <div className="rounded-2xl border border-stone-200 bg-stone-50 p-5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                Your reward code
              </p>
              <p className="mt-1 font-mono text-3xl font-semibold tracking-[0.16em] text-stone-950">
                {rewardCode}
              </p>
              <p className="mt-2 text-xs leading-5 text-stone-500">
                Show this code to our team at {businessName}.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2
                className="h-5 w-5 text-stone-400"
                aria-hidden="true"
              />
              <p className="mt-3 text-xs text-stone-500">
                Preparing your gift card…
              </p>
            </div>
          )}
        </div>
      ) : null}

      {rewardCode ? (
        <Button
          type="button"
          variant="outline"
          onClick={handleSaveLink}
          className="mt-5 h-12 w-full rounded-2xl bg-white text-sm font-semibold"
        >
          {copied ? (
            <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          ) : (
            <Link2 className="h-4 w-4" aria-hidden="true" />
          )}
          {copied ? "Link copied" : "Save this link"}
        </Button>
      ) : null}

      {result.dashboardToken ? (
        <a
          href={`/me/${result.dashboardToken}`}
          className="mt-3 flex items-center gap-1.5 text-sm font-medium"
          style={{ color: brandColor }}
        >
          <span>View your loyalty card</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      ) : null}

      <Button
        type="button"
        size="lg"
        onClick={onClose}
        className="mt-3 h-14 w-full rounded-2xl text-base font-semibold text-white hover:opacity-90 focus-visible:ring-[color:var(--brand-color)]"
        style={{
          backgroundColor: brandColor,
          boxShadow: `0 16px 30px -18px ${withAlpha(brandColor, 0.85)}`,
        }}
      >
        Done
      </Button>
    </div>
  );
}
