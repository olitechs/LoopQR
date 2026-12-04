import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { parsePhoneNumberFromString } from "npm:libphonenumber-js@1.11.17";
import { z } from "npm:zod@3.24.1";
import { createReferralOnSignup } from "../_shared/referrals.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";
import { generateDashboardToken } from "../_shared/dashboardToken.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// 31 characters: A-Z plus 2-9, without 0, 1, I, L, O.
const CODE_SUFFIX_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const bodySchema = z
  .object({
    business_slug: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid business slug."),
    qr_code: z.string().trim().max(120).nullable().optional(),
    first_name: z
      .string()
      .trim()
      .min(1, "Please add your first name.")
      .max(80, "That name is a little too long."),
    phone: z.string().trim().min(8, "Enter your mobile number.").max(32),
    email: z
      .string()
      .trim()
      .max(254)
      .refine(
        (value) => value === "" || z.string().email().safeParse(value).success,
        "Enter a valid email.",
      )
      .nullable()
      .optional(),
    birthday_month: z.number().int().min(1).max(12).nullable().optional(),
    birthday_day: z.number().int().min(1).max(31).nullable().optional(),
    consent: z.boolean().refine((value) => value === true, {
      message: "Please agree to continue.",
    }),
    ref: z.string().trim().max(16).optional(),
  honeypot: z.string().max(2000).optional().default(""),
    website: z.string().max(2000).optional().default(""),
  })
  .superRefine((data, ctx) => {
    const phone = parsePhoneNumberFromString(data.phone);
    if (!phone?.isValid()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["phone"],
        message: "Enter a valid mobile number.",
      });
    }

    const hasMonth = data.birthday_month != null;
    const hasDay = data.birthday_day != null;

    if (hasMonth !== hasDay) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasMonth ? "birthday_day" : "birthday_month"],
        message: "Choose both a month and day, or leave birthday blank.",
      });
    }

    if (hasMonth && hasDay) {
      const month = data.birthday_month!;
      const day = data.birthday_day!;
      const daysInMonth =
        month === 2
          ? 29
          : [4, 6, 9, 11].includes(month)
            ? 30
            : 31;

      if (day > daysInMonth) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["birthday_day"],
          message: "That day doesn't exist in the selected month.",
        });
      }
    }
  });

type CustomerRow = {
  id: string;
  first_name: string;
  phone: string;
  email: string | null;
  birthday_month: number | null;
  birthday_day: number | null;
  visit_count: number;
};

type TemplateRow = {
  id: string;
  title: string;
  valid_days: number;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  return (
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

async function hashIp(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Same rule as the UI: "Mary Jane" → MJ, "Jamie" → JA, fallback LQ. */
function rewardInitials(firstName: string): string {
  const words = firstName.trim().split(/\s+/).filter(Boolean);
  let raw = "";

  if (words.length >= 2) {
    raw = `${words[0][0]}${words[1][0]}`;
  } else if (words.length === 1) {
    raw = words[0].slice(0, 2);
  }

  const letters = raw.toUpperCase().replace(/[^A-Z]/g, "");
  return letters.length === 2 ? letters : "LQ";
}

/**
 * Random 4-character suffix. Bytes above 247 are rejected so every character
 * is equally likely (31 * 8 = 248), then selected with crypto randomness.
 */
function randomSuffix(length = 4): string {
  const chars: string[] = [];
  const alphabetLength = CODE_SUFFIX_ALPHABET.length;
  const limit = Math.floor(256 / alphabetLength) * alphabetLength;
  const buffer = new Uint8Array(length * 2);

  while (chars.length < length) {
    crypto.getRandomValues(buffer);
    for (const byte of buffer) {
      if (byte >= limit) continue;
      chars.push(CODE_SUFFIX_ALPHABET[byte % alphabetLength]);
      if (chars.length === length) break;
    }
  }

  return chars.join("");
}

function generateRewardCode(firstName: string): string {
  return `${rewardInitials(firstName)}-${randomSuffix()}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "invalid_json", message: "Invalid request." }, 400);
  }

  if (
    typeof rawBody === "object" &&
    rawBody !== null &&
    (Boolean((rawBody as Record<string, unknown>).honeypot) ||
      Boolean((rawBody as Record<string, unknown>).website))
  ) {
    // Honeypot hit: pretend success, but do not write anything.
    return json({ status: "new", reward_code: null });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return json(
      {
        error: "invalid_input",
        message:
          parsed.error.issues[0]?.message ?? "Please check your details.",
      },
      400,
    );
  }

  const input = parsed.data;
  const phone = parsePhoneNumberFromString(input.phone);
  if (!phone?.isValid()) {
    return json(
      { error: "invalid_input", message: "Enter a valid mobile number." },
      400,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
    return json({ error: "server_config" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const ipHash = await hashIp(getClientIp(req));
  const oneHourAgo = new Date(Date.now() - RATE_WINDOW_MS).toISOString();

  const { count, error: countError } = await admin
    .from("customer_submission_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", oneHourAgo);

  if (countError) {
    console.error("Rate limit count failed:", countError.message);
    return json({ error: "server_error" }, 500);
  }

  if ((count ?? 0) >= RATE_LIMIT) {
    return json(
      {
        error: "rate_limited",
        message: "Too many attempts. Please try again in a little while.",
      },
      429,
    );
  }

  const { error: attemptError } = await admin
    .from("customer_submission_attempts")
    .insert({ ip_hash: ipHash });

  if (attemptError) {
    console.error("Rate limit insert failed:", attemptError.message);
    return json({ error: "server_error" }, 500);
  }

  const { data: business, error: businessError } = await admin
    .from("businesses")
    .select("id, name, slug")
    .eq("slug", input.business_slug)
    .maybeSingle();

  if (businessError) {
    console.error("Business lookup failed:", businessError.message);
    return json({ error: "server_error" }, 500);
  }

  if (!business) {
    return json(
      { error: "business_not_found", message: "Business not found." },
      404,
    );
  }

  // Capture narrowed primitive fields for use in nested async helpers.
  const businessId = business.id;
  const businessSlug = business.slug;
  let sourceQrId: string | null = null;
  if (input.qr_code) {
    const { data: qrCode, error: qrError } = await admin
      .from("qr_codes")
      .select("id")
      .eq("business_id", business.id)
      .eq("code", input.qr_code)
      .maybeSingle();

    if (qrError) {
      console.error("QR lookup failed:", qrError.message);
    } else {
      sourceQrId = qrCode?.id ?? null;
    }
  }

  const { data: template, error: templateError } = await admin
    .from("reward_templates")
    .select("id, title, valid_days")
    .eq("business_id", business.id)
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<TemplateRow>();

  if (templateError) {
    console.error("Reward template lookup failed:", templateError.message);
  }

  const now = new Date().toISOString();
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  const birthdayMonth = input.birthday_month ?? null;
  const birthdayDay = input.birthday_day ?? null;
  const consentText = `I agree to receive text messages and emails with offers from ${business.name}. Msg & data rates may apply. Reply STOP to opt out.`;

  async function findActiveRewardCode(customerId: string): Promise<string | null> {
    const { data, error } = await admin
      .from("rewards")
      .select("code")
      .eq("customer_id", customerId)
      .eq("status", "active")
      .gt("expires_at", now)
      .order("issued_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ code: string }>();

    if (error) {
      throw new Error(error.message);
    }

    return data?.code ?? null;
  }

  async function issueReward(
    customerId: string,
    firstName: string,
    activeTemplate: TemplateRow,
  ): Promise<string | null> {
    const expiresAt = new Date(
      Date.now() + activeTemplate.valid_days * DAY_MS,
    ).toISOString();

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { data, error } = await admin
        .from("rewards")
        .insert({
          business_id: businessId,
          customer_id: customerId,
          template_id: activeTemplate.id,
          code: generateRewardCode(firstName),
          status: "active",
          issued_at: now,
          expires_at: expiresAt,
        })
        .select("code")
        .maybeSingle<{ code: string }>();

      if (!error && data) {
        return data.code;
      }

      if (error?.code === "23505") {
        // Either the code collided or this customer already has a reward from
        // this template (concurrent first submission). Reuse the existing one.
        const { data: existing } = await admin
          .from("rewards")
          .select("code")
          .eq("customer_id", customerId)
          .eq("template_id", activeTemplate.id)
          .maybeSingle<{ code: string }>();

        if (existing?.code) {
          return existing.code;
        }

        continue;
      }

      console.error("Reward insert failed:", error?.message ?? "unknown");
      return null;
    }

    console.error("Reward code generation exhausted its retries.");
    return null;
  }

  /**
   * Returning customers never receive another welcome reward. Only show their
   * most recent active code; if they have none, return null.
   */
  async function findReturningRewardCode(customerId: string): Promise<string | null> {
    return await findActiveRewardCode(customerId);
  }

  async function updateReturningCustomer(customer: CustomerRow) {
    const hasBirthday =
      customer.birthday_month !== null || customer.birthday_day !== null;

    const { error: updateError } = await admin
      .from("customers")
      .update({
        last_seen_at: now,
        last_visit_at: now,
        visit_count: (customer.visit_count ?? 1) + 1,
        email: customer.email?.trim() ? customer.email : email,
        birthday_month: hasBirthday
          ? customer.birthday_month
          : birthdayMonth,
        birthday_day: hasBirthday ? customer.birthday_day : birthdayDay,
        consent_sms: true,
        consent_email: true,
        consent_at: now,
        consent_text: consentText,
      })
      .eq("id", customer.id);

    if (updateError) {
      throw new Error(updateError.message);
    }
  }

  async function linkRecentScans(customerId: string): Promise<void> {
    if (!sourceQrId) {
      return;
    }

    const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { error } = await admin
      .from("scans")
      .update({ customer_id: customerId })
      .eq("business_id", businessId)
      .eq("qr_code_id", sourceQrId)
      .is("customer_id", null)
      .gte("created_at", since);

    if (error) {
      // Analytics linking is best effort and must never block sign-up.
      console.error("Recent scan link failed:", error.message);
    }
  }

  async function persistDashboardToken(customerId: string): Promise<string> {
    const { token, expiresAt } = generateDashboardToken(customerId);
    const { error } = await admin
      .from("customers")
      .update({
        dashboard_token: token,
        dashboard_token_expires_at: expiresAt.toISOString(),
      })
      .eq("id", customerId);
    if (error) throw new Error(error.message);
    return token;
  }

  async function handleReturningCustomer(
    customer: CustomerRow,
  ): Promise<Response> {
    try {
      await updateReturningCustomer(customer);
      await linkRecentScans(customer.id);
      const dashboardToken = await persistDashboardToken(customer.id);
      const rewardCode = await findReturningRewardCode(customer.id);
      return json({
        status: "returning",
        reward_code: rewardCode,
        dashboardToken,
        dashboard_token: dashboardToken,
      });
    } catch (error) {
      console.error("Returning customer update failed:", error);
      return json({ error: "server_error" }, 500);
    }
  }

  const { data: existing, error: existingError } = await admin
    .from("customers")
    .select(
      "id, first_name, phone, email, birthday_month, birthday_day, visit_count",
    )
    .eq("business_id", business.id)
    .eq("phone", phone.number)
    .maybeSingle<CustomerRow>();

  if (existingError) {
    console.error("Customer lookup failed:", existingError.message);
    return json({ error: "server_error" }, 500);
  }

  if (existing) {
    return await handleReturningCustomer(existing);
  }

  // Phase 8: server-side customers_max plan limit.
  const custGate = await assertEntitlement(admin, business.id, "customers_max");
  if (!custGate.allowed) {
    return json({ error: "customers_max_reached", message: "This business has reached its customer limit.", ...custGate }, 403);
  }

  const { data: insertedCustomer, error: insertError } = await admin
    .from("customers")
    .insert({
      business_id: business.id,
      first_name: input.first_name,
      phone: phone.number,
      email,
      birthday_month: birthdayMonth,
      birthday_day: birthdayDay,
      source_qr_id: sourceQrId,
      consent_sms: true,
      consent_email: true,
      consent_at: now,
      consent_text: consentText,
      visit_count: 1,
      created_at: now,
      last_seen_at: now,
      last_visit_at: now,
    })
    .select(
      "id, first_name, phone, email, birthday_month, birthday_day, visit_count",
    )
    .maybeSingle<CustomerRow>();

  if (!insertError && insertedCustomer) {
    await linkRecentScans(insertedCustomer.id);
    const dashboardToken = await persistDashboardToken(insertedCustomer.id);

    let rewardCode: string | null = null;
    if (template) {
      try {
        rewardCode = await issueReward(
          insertedCustomer.id,
          insertedCustomer.first_name,
          template,
        );
      } catch (error) {
        console.error("Welcome reward issuance failed:", error);
      }
    } else {
      console.error("No active reward template for business", businessSlug);
    }

    // Queue welcome messages for the internal test-mode sender. No provider
    // call is made during registration, and duplicate queue inserts are safe.
    if (rewardCode) {
      const { data: rewardRow, error: rewardReadError } = await admin
        .from("rewards")
        .select("id")
        .eq("code", rewardCode)
        .eq("customer_id", insertedCustomer.id)
        .maybeSingle<{ id: string }>();

      const { data: welcomeTemplates, error: welcomeTemplateError } = await admin
        .from("message_templates")
        .select("channel, body")
        .eq("business_id", business.id)
        .eq("key", "welcome")
        .eq("active", true);

      if (rewardReadError || welcomeTemplateError) {
        console.error("Welcome message queue lookup failed.");
      } else if (rewardRow && welcomeTemplates?.length) {
        const queueRows = welcomeTemplates
          .filter((item: { channel: string; body: string }) =>
            item.channel === "sms" || (item.channel === "email" && email),
          )
          .map((item: { channel: string; body: string }) => ({
            business_id: business.id,
            customer_id: insertedCustomer.id,
            automation_key: "welcome",
            channel: item.channel,
            to_address: item.channel === "sms" ? phone.number : email!,
            body: item.body,
            status: "queued",
            reference_id: rewardCode!,
          }));

        if (queueRows.length) {
          const { error: queueError } = await admin
            .from("message_log")
            .upsert(queueRows, {
              onConflict: "customer_id,automation_key,channel,reference_id",
              ignoreDuplicates: true,
            });
          if (queueError) {
            console.error("Welcome message queue insert failed:", queueError.message);
          }
        }
      }
    }
    // --- referral attribution (genuinely new customer only) ---
    try {
      await createReferralOnSignup({
        db: admin,
        businessId: business.id,
        ref: input.ref ?? null,
        newCustomerId: insertedCustomer.id,
        newCustomerPhone: phone.number,
        newCustomerEmail: email,
        ipHash,
        deviceKey: null,
      });
    } catch (refError) {
      // referral must never block reward registration
      console.error("Referral creation failed:", refError instanceof Error ? refError.message : refError);
    }

    return json({
      status: "new",
      reward_code: rewardCode,
      dashboardToken,
      dashboard_token: dashboardToken,
    });
  }

  // Two simultaneous first-time submissions can race past the lookup.
  // The unique (business_id, phone) constraint catches that; treat it as a
  // returning customer instead of creating a duplicate.
  if (insertError?.code === "23505") {
    const { data: racedCustomer, error: raceLookupError } = await admin
      .from("customers")
      .select(
        "id, first_name, phone, email, birthday_month, birthday_day, visit_count",
      )
      .eq("business_id", business.id)
      .eq("phone", phone.number)
      .maybeSingle<CustomerRow>();

    if (!raceLookupError && racedCustomer) {
      return await handleReturningCustomer(racedCustomer);
    }
  }

  console.error("Customer insert failed:", insertError?.message ?? "unknown");
  return json({ error: "server_error" }, 500);
});
