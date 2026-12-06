import type { ReviewPlatformId } from "@/lib/integrations/reviews";
import { supabase, supabaseConfigError } from "@/lib/supabase";
import type { MemberRole } from "@/lib/auth/types";
import type {
  AutomationRow,
  CustomerRow,
  FeedbackRow,
  IssuedRewardRow,
  MessageLogRow,
  MessageTemplateRow,
  OverviewData,
  QrCodeRow,
  RangeKey,
  RewardTemplateRow,
  SpendOverview,
  TeamMember,
  TimelineEvent,
} from "@/lib/dashboard/types";

function client() {
  if (!supabase) {
    throw new Error(supabaseConfigError);
  }
  return supabase;
}

async function readFunctionError(error: unknown): Promise<string | null> {
  const response = (error as { context?: Response }).context;
  if (!response) {
    return null;
  }
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message : null;
  } catch {
    return null;
  }
}

export async function exportCustomersCsv(businessId: string): Promise<void> {
  const { data, error } = await client().functions.invoke("export-csv", { body: { business_id: businessId } });
  if (error) throw new Error((error as { message?: string }).message ?? "Could not export CSV.");
  const text = typeof data === "string" ? data : JSON.stringify(data);
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "customers.csv";
  document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
}

async function invoke<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await client().functions.invoke<T>(name, { body });
  if (error) {
    throw new Error(
      (await readFunctionError(error)) ?? "The request failed. Try again.",
    );
  }
  if (!data) {
    throw new Error("The request returned no data.");
  }
  return data;
}

async function selectRows<T>(
  table: string,
  columns: string,
  build?: (query: any) => any,
): Promise<T[]> {
  let query: any = client().from(table).select(columns);
  if (build) {
    query = build(query);
  }
  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as T[];
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function getOverview(
  businessId: string,
  range: RangeKey,
  currency?: string | null,
): Promise<OverviewData> {
  const end = new Date();
  const start = new Date(end.getTime() - range * 24 * 60 * 60 * 1000);
  const spendArgs = {
    p_business_id: businessId,
    p_start: start.toISOString(),
    p_end: end.toISOString(),
  };

  // Prefer the Phase 7d currency-aware RPC. Fall back to the Phase 7c function
  // when the migration has not been applied yet.
  const spendPromise = (async () => {
    const result = await client().rpc("dashboard_spend_overview_currency", {
      ...spendArgs,
      p_currency: currency ?? null,
    });
    const code = (result.error as { code?: string } | null)?.code;
    if (result.error && (code === "PGRST202" || code === "42883")) {
      return await client().rpc("dashboard_spend_overview", spendArgs);
    }
    return result;
  })().catch(() => ({ data: null, error: null }));

  const [{ data, error }, spendResult] = await Promise.all([
    client().rpc("dashboard_overview", spendArgs),
    spendPromise,
  ]);

  if (error) {
    throw new Error(error.message);
  }

  const result = data as unknown as OverviewData;
  const spend = (spendResult?.data ?? null) as SpendOverview | null;
  return {
    current: result.current,
    previous: result.previous ?? {},
    spend: {
      paid_visits: spend?.paid_visits ?? 0,
      total_spend_cents: spend?.total_spend_cents ?? 0,
      average_spend_cents: spend?.average_spend_cents ?? null,
      repeat_revenue_cents: spend?.repeat_revenue_cents ?? 0,
      repeat_visits: spend?.repeat_visits ?? 0,
      currency: spend?.currency ?? currency ?? "USD",
      has_data: spend?.has_data ?? false,
    },
    series: result.series ?? [],
    rewards_series: result.rewards_series ?? [],
    qr_scans: result.qr_scans ?? [],
    needs_attention: {
      low_ratings: result.needs_attention?.low_ratings ?? [],
      expiring_rewards: result.needs_attention?.expiring_rewards ?? [],
      failed_messages: result.needs_attention?.failed_messages ?? [],
    },
  };
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

const CUSTOMER_COLUMNS =
  "id, business_id, first_name, phone, email, birthday_month, birthday_day, consent_sms, consent_email, consent_at, consent_text, visit_count, created_at, last_seen_at, last_visit_at, sms_opted_out, email_opted_out, opted_out_at, source_qr_id";

export async function listCustomers(businessId: string): Promise<CustomerRow[]> {
  return selectRows<CustomerRow>("customers", CUSTOMER_COLUMNS, (query) =>
    query.eq("business_id", businessId).order("created_at", { ascending: false }),
  );
}

export async function deleteCustomer(
  businessId: string,
  customerId: string,
): Promise<void> {
  const { error } = await client()
    .from("customers")
    .delete()
    .eq("business_id", businessId)
    .eq("id", customerId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function getCustomerTimeline(
  businessId: string,
  customerId: string,
): Promise<TimelineEvent[]> {
  const [scans, rewards, messages, feedback] = await Promise.all([
    selectRows<{
      id: string;
      created_at: string;
      qr_codes: { label: string } | { label: string }[] | null;
    }>("scans", "id, created_at, qr_code_id, qr_codes(label)", (query) =>
      query
        .eq("business_id", businessId)
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false })
        .limit(60),
    ),
    selectRows<{
      id: string;
      code: string;
      status: string;
      issued_at: string;
      redeemed_at: string | null;
      reward_templates: { title: string } | { title: string }[] | null;
    }>("rewards", "id, code, status, issued_at, redeemed_at, reward_templates(title)", (query) =>
      query
        .eq("business_id", businessId)
        .eq("customer_id", customerId)
        .order("issued_at", { ascending: false })
        .limit(60),
    ),
    selectRows<{
      id: string;
      channel: string;
      status: string;
      skip_reason: string | null;
      created_at: string;
      sent_at: string | null;
      automation_key: string;
    }>("message_log", "id, channel, status, skip_reason, created_at, sent_at, automation_key", (query) =>
      query
        .eq("business_id", businessId)
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false })
        .limit(60),
    ),
    selectRows<{
      id: string;
      rating: number;
      comment: string | null;
      status: string;
      created_at: string;
    }>("feedback", "id, rating, comment, status, created_at", (query) =>
      query
        .eq("business_id", businessId)
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false })
        .limit(60),
    ),
  ]);

  const events: TimelineEvent[] = [];

  for (const scan of scans) {
    const relation = Array.isArray(scan.qr_codes) ? scan.qr_codes[0] : scan.qr_codes;
    events.push({
      id: `scan-${scan.id}`,
      type: "scan",
      at: scan.created_at,
      title: relation?.label ? `Scanned ${relation.label}` : "Scanned a QR code",
    });
  }

  for (const reward of rewards) {
    const relation = Array.isArray(reward.reward_templates)
      ? reward.reward_templates[0]
      : reward.reward_templates;
    events.push({
      id: `reward-${reward.id}`,
      type: "reward",
      at: reward.issued_at,
      title: `Reward issued${relation?.title ? `: ${relation.title}` : ""}`,
      detail: reward.code,
      status: reward.status,
    });
    if (reward.redeemed_at) {
      events.push({
        id: `redeem-${reward.id}`,
        type: "redemption",
        at: reward.redeemed_at,
        title: "Reward redeemed",
        detail: reward.code,
      });
    }
  }

  for (const message of messages) {
    events.push({
      id: `message-${message.id}`,
      type: "message",
      at: message.created_at,
      title: `${message.channel === "sms" ? "Text" : "Email"} ${
        message.status === "sent" ? "sent" : message.status
      }`,
      detail: message.skip_reason
        ? `Skipped: ${plainSkipReason(message.skip_reason)}`
        : message.automation_key.replace(/_/g, " "),
      status: message.status,
    });
  }

  for (const item of feedback) {
    events.push({
      id: `feedback-${item.id}`,
      type: "feedback",
      at: item.created_at,
      title: `Rated ${item.rating} out of 5`,
      detail: item.comment,
      status: item.status,
    });
  }

  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function plainSkipReason(reason: string): string {
  const reasons: Record<string, string> = {
    no_consent: "Customer did not opt in",
    opted_out: "Customer opted out",
    channel_disabled: "Channel turned off in Settings",
    quiet_hours: "Outside sending hours",
    duplicate: "Already sent for this visit",
    template_inactive: "Template is turned off",
    automation_inactive: "Automation is turned off",
  };
  return reasons[reason] ?? reason.replace(/_/g, " ");
}

// ---------------------------------------------------------------------------
// Rewards
// ---------------------------------------------------------------------------

export async function listRewardTemplates(
  businessId: string,
): Promise<RewardTemplateRow[]> {
  return selectRows<RewardTemplateRow>(
    "reward_templates",
    "id, business_id, title, description, type, value, valid_days, terms, active, created_at",
    (query) => query.eq("business_id", businessId).order("created_at"),
  );
}

export async function updateRewardTemplate(
  templateId: string,
  input: Pick<
    RewardTemplateRow,
    "title" | "description" | "type" | "value" | "valid_days" | "terms" | "active"
  >,
): Promise<void> {
  const { error } = await client()
    .from("reward_templates")
    .update(input)
    .eq("id", templateId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function listIssuedRewards(
  businessId: string,
): Promise<IssuedRewardRow[]> {
  const rows = await selectRows<{
    id: string;
    code: string;
    status: IssuedRewardRow["status"];
    issued_at: string;
    expires_at: string;
    redeemed_at: string | null;
    customers: { first_name: string; phone: string } | { first_name: string; phone: string }[] | null;
    reward_templates: { title: string } | { title: string }[] | null;
  }>(
    "rewards",
    "id, code, status, issued_at, expires_at, redeemed_at, customers(first_name, phone), reward_templates(title)",
    (query) =>
      query
        .eq("business_id", businessId)
        .order("issued_at", { ascending: false })
        .limit(500),
  );

  return rows.map((row) => {
    const customer = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    const template = Array.isArray(row.reward_templates)
      ? row.reward_templates[0]
      : row.reward_templates;
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      issued_at: row.issued_at,
      expires_at: row.expires_at,
      redeemed_at: row.redeemed_at,
      customer_first_name: customer?.first_name ?? null,
      customer_phone: customer?.phone ?? null,
      template_title: template?.title ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export async function listAutomations(businessId: string): Promise<AutomationRow[]> {
  return selectRows<AutomationRow>(
    "automations",
    "id, business_id, key, name, trigger_type, delay_value, delay_unit, channel, template_key, is_marketing, active",
    (query) => query.eq("business_id", businessId).order("name"),
  );
}

export async function listMessageTemplates(
  businessId: string,
): Promise<MessageTemplateRow[]> {
  return selectRows<MessageTemplateRow>(
    "message_templates",
    "id, business_id, key, channel, subject, body, active",
    (query) => query.eq("business_id", businessId).order("key"),
  );
}

export async function listMessageLog(
  businessId: string,
): Promise<MessageLogRow[]> {
  const rows = await selectRows<{
    id: string;
    channel: "sms" | "email";
    to_address: string;
    automation_key: string;
    status: MessageLogRow["status"];
    skip_reason: string | null;
    error: string | null;
    created_at: string;
    sent_at: string | null;
    customers: { first_name: string } | { first_name: string }[] | null;
  }>(
    "message_log",
    "id, channel, to_address, automation_key, status, skip_reason, error, created_at, sent_at, customers(first_name)",
    (query) =>
      query
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(300),
  );

  return rows.map((row) => {
    const customer = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    return {
      id: row.id,
      channel: row.channel,
      to_address: row.to_address,
      automation_key: row.automation_key,
      status: row.status,
      skip_reason: row.skip_reason,
      error: row.error,
      created_at: row.created_at,
      sent_at: row.sent_at,
      customer_first_name: customer?.first_name ?? null,
    };
  });
}

export async function updateAutomation(
  id: string,
  input: Pick<
    AutomationRow,
    "active" | "delay_value" | "delay_unit" | "channel"
  >,
): Promise<void> {
  const { error } = await client().from("automations").update(input).eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateMessageTemplate(
  id: string,
  input: Pick<MessageTemplateRow, "subject" | "body" | "active">,
): Promise<void> {
  const { error } = await client()
    .from("message_templates")
    .update(input)
    .eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function sendTestMessage(input: {
  businessId: string;
  templateId: string;
  channel: "sms" | "email";
}): Promise<{ sent_to: string; preview: string; subject: string | null }> {
  return invoke<{ sent_to: string; preview: string; subject: string | null }>("send-test-message", {
    business_id: input.businessId,
    template_id: input.templateId,
    channel: input.channel,
  });
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export interface ReviewSettings {
  id: string;
  google_place_id: string | null;
  tripadvisor_url: string | null;
  yelp_url: string | null;
  review_platforms: ReviewPlatformId[];
  owner_email: string | null;
  owner_notify_low_ratings: boolean;
}

const REVIEW_COLUMNS =
  "id, google_place_id, tripadvisor_url, yelp_url, review_platforms, owner_email, owner_notify_low_ratings";

export async function getReviewSettings(
  businessId: string,
): Promise<ReviewSettings> {
  const { data, error } = await client()
    .from("businesses")
    .select(REVIEW_COLUMNS)
    .eq("id", businessId)
    .maybeSingle<ReviewSettings>();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Business not found.");
  }
  return data;
}

export async function updateReviewSettings(
  businessId: string,
  input: Omit<ReviewSettings, "id">,
): Promise<void> {
  const { error } = await client()
    .from("businesses")
    .update(input)
    .eq("id", businessId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function listFeedback(businessId: string): Promise<FeedbackRow[]> {
  const rows = await selectRows<{
    id: string;
    rating: number;
    comment: string | null;
    status: FeedbackRow["status"];
    contact_ok: boolean;
    platform_clicked: string | null;
    created_at: string;
    resolved_at: string | null;
    customers: { first_name: string } | { first_name: string }[] | null;
  }>(
    "feedback",
    "id, rating, comment, status, contact_ok, platform_clicked, created_at, resolved_at, customers(first_name)",
    (query) =>
      query
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(300),
  );

  return rows.map((row) => {
    const customer = Array.isArray(row.customers) ? row.customers[0] : row.customers;
    return { ...row, customer_first_name: customer?.first_name ?? null };
  });
}

export async function updateFeedbackStatus(
  id: string,
  status: FeedbackRow["status"],
): Promise<void> {
  const { error } = await client()
    .from("feedback")
    .update({
      status,
      resolved_at: status === "resolved" ? new Date().toISOString() : null,
    })
    .eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

// ---------------------------------------------------------------------------
// QR codes
// ---------------------------------------------------------------------------

export async function listQrCodes(businessId: string): Promise<QrCodeRow[]> {
  return selectRows<QrCodeRow>(
    "qr_codes",
    "id, business_id, label, code, active, created_at",
    (query) => query.eq("business_id", businessId).order("created_at"),
  );
}

function randomSuffix(length = 6): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((byte) => alphabet[byte % alphabet.length])
    .join("");
}

export async function createQrCode(input: {
  businessId: string;
  slug: string;
  label: string;
}): Promise<QrCodeRow> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const code = `${input.slug}-${randomSuffix()}`;
    const { data, error } = await client()
      .from("qr_codes")
      .insert({
        business_id: input.businessId,
        label: input.label.trim(),
        code,
        active: true,
      })
      .select("id, business_id, label, code, active, created_at")
      .maybeSingle<QrCodeRow>();

    if (!error && data) {
      return data;
    }
    if (error?.code !== "23505") {
      throw new Error(error?.message ?? "Could not create the QR code.");
    }
  }

  throw new Error("Could not create a unique QR code. Try again.");
}

export async function updateQrCode(
  id: string,
  input: Partial<Pick<QrCodeRow, "label" | "active">>,
): Promise<void> {
  const { error } = await client().from("qr_codes").update(input).eq("id", id);
  if (error) {
    throw new Error(error.message);
  }
}

// ---------------------------------------------------------------------------
// Settings / team
// ---------------------------------------------------------------------------

export interface BusinessSettingsInput {
  name: string;
  brand_color: string;
  timezone: string;
  sms_enabled: boolean;
  email_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  logo_url?: string | null;
}

export async function updateBusinessSettings(
  businessId: string,
  input: BusinessSettingsInput,
): Promise<void> {
  const { error } = await client()
    .from("businesses")
    .update(input)
    .eq("id", businessId);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Read the guest-facing WhatsApp number. Kept separate from the shared auth
 * business query so an older database without the column still boots normally.
 */
export async function getBusinessWhatsApp(
  businessId: string,
): Promise<string | null> {
  const { data, error } = await client()
    .from("businesses")
    .select("whatsapp_number")
    .eq("id", businessId)
    .maybeSingle();
  if (error) {
    return null;
  }
  return (
    (data as { whatsapp_number?: string | null } | null)?.whatsapp_number ??
    null
  );
}

export async function updateBusinessWhatsApp(
  businessId: string,
  value: string | null,
): Promise<void> {
  const { error } = await client()
    .from("businesses")
    .update({ whatsapp_number: value })
    .eq("id", businessId);
  if (error) {
    throw new Error(error.message);
  }
}

async function resizeImage(file: File, maxSize = 512): Promise<Blob> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  if (file.size > 1024 * 1024) {
    throw new Error("Logo must be 1MB or smaller.");
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not prepare the image.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.9),
  );
  if (!blob) {
    throw new Error("Could not resize the image.");
  }
  if (blob.size > 1024 * 1024) {
    throw new Error("Logo is still larger than 1MB after resizing.");
  }
  return blob;
}

export async function uploadBusinessLogo(
  businessId: string,
  file: File,
): Promise<string> {
  if (file.size > 1024 * 1024) { throw new Error("Logo must be 1 MB or smaller."); }
  const blob = await resizeImage(file);
  const path = `${businessId}/logo.webp`;
  const { error } = await client()
    .storage.from("business-logos")
    .upload(path, blob, {
      upsert: true,
      contentType: "image/webp",
      cacheControl: "3600",
    });
  if (error) {
    throw new Error(error.message);
  }

  const { data } = client().storage.from("business-logos").getPublicUrl(path);
  const logoUrl = `${data.publicUrl}?v=${Date.now()}`;
  const { error: updateError } = await client()
    .from("businesses")
    .update({ logo_url: logoUrl })
    .eq("id", businessId);
  if (updateError) {
    throw new Error(updateError.message);
  }
  return logoUrl;
}

export async function updateProfileName(
  userId: string,
  displayName: string,
): Promise<void> {
  const { error } = await client()
    .from("profiles")
    .update({ display_name: displayName })
    .eq("id", userId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function listTeam(businessId: string): Promise<TeamMember[]> {
  const result = await invoke<{ members: TeamMember[] }>("manage-team", {
    action: "list",
    business_id: businessId,
  });
  return result.members ?? [];
}

export async function inviteManager(
  businessId: string,
  email: string,
  role: MemberRole,
): Promise<void> {
  await invoke("manage-team", {
    action: "invite",
    business_id: businessId,
    email,
    role,
  });
}

export async function removeTeamMember(
  businessId: string,
  memberId: string,
): Promise<void> {
  await invoke("manage-team", {
    action: "remove",
    business_id: businessId,
    member_id: memberId,
  });
}

export async function updateStaffPin(
  businessId: string,
  pin: string,
): Promise<string> {
  const result = await invoke<{ changed_at: string }>("update-staff-pin", {
    business_id: businessId,
    pin,
  });
  return result.changed_at;
}
