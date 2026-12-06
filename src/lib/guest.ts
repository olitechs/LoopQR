import type { RewardStatus } from "@/lib/rewards";

export type GuestTab =
  | "home"
  | "menu"
  | "order"
  | "ai"
  | "card"
  | "book"
  | "offers"
  | "profile"
  | "notifications";

export type GuestOrderType = "takeaway" | "dine-in";

export type GuestBusiness = {
  name: string;
  logo_url: string | null;
  brand_color: string;
  slug: string;
};

export type GuestDashboardData = {
  customer: {
    firstName: string;
    visitCount: number;
    memberSince: string;
    lastVisit: string | null;
  };
  business: GuestBusiness;
  stampCard: null | {
    visitsRequired: number;
    stampsEarned: number;
    stampsUntilNext: number;
    nextRewardTitle: string;
    nextRewardDescription: string;
  };
  activeReward: null | {
    code: string;
    status: RewardStatus;
    issuedAt: string;
    expiresAt: string;
    title: string;
    description: string | null;
    terms: string | null;
  };
  visitHistory: Array<{
    visitNumber: number;
    date: string | null;
    rewardCode: string;
    rewardTitle: string;
  }>;
  allRewards?: Array<{
    code: string;
    status: RewardStatus;
    issuedAt: string;
    expiresAt: string;
    redeemedAt: string | null;
  }>;
};

export type GuestCatalogItem = {
  id: string;
  category: string | null;
  name: string;
  description: string | null;
  price_cents: number | null;
  currency: string;
  tags: string[];
  allergens: string[];
  duration_minutes: number | null;
  image_url: string | null;
  featured: boolean;
  stock_quantity: number | null;
  variants: Array<{ name?: string; options?: string[] }>;
};

export type GuestCatalog = {
  business_slug: string;
  business_type: "restaurant" | "boutique" | "service" | string;
  business_name: string;
  whatsapp_number: string | null;
  enabled: boolean;
  assistant_name: string;
  greeting: string | null;
  allow_ordering: boolean;
  items: GuestCatalogItem[];
};

export type GuestOrderLine = {
  item_id: string;
  name: string;
  qty: number;
  price_cents: number | null;
  currency: string;
};

export type GuestOrderSubmission = {
  ok: true;
  id: string;
  total_cents: number;
  currency: string;
  items: Array<{
    item_id: string;
    name: string;
    qty: number;
    price_cents: number | null;
  }>;
  whatsapp_url?: string | null;
  points_awarded?: number;
  confirmation?: string;
};

export type GuestOrderReceipt = {
  businessName: string;
  orderType: GuestOrderType;
  name: string;
  lines: GuestOrderLine[];
  totalCents: number;
  currency: string;
  note: string;
  whatsappUrl?: string | null;
  pointsAwarded?: number;
};

export type AssistantEvent =
  | { type: "token"; text: string }
  | { type: "done"; items: string[]; unsure: boolean }
  | { type: "error"; code?: string };

export class GuestApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "GuestApiError";
    this.status = status;
    this.code = code;
  }
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

function functionUrl(name: string): string {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new GuestApiError(
      "This page isn't connected yet. Check back soon.",
      0,
      "not_configured",
    );
  }
  return `${SUPABASE_URL}/functions/v1/${name}`;
}

function functionHeaders(): HeadersInit {
  return {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
}

async function readError(
  response: Response,
  fallback: string,
): Promise<GuestApiError> {
  let message = fallback;
  let code: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: string;
      message?: string;
      code?: string;
    };
    message = body.message ?? body.error ?? fallback;
    code = body.code ?? body.error;
  } catch {
    // Keep the fallback message.
  }
  return new GuestApiError(message, response.status, code);
}

export async function fetchGuestDashboard(
  token: string,
  signal?: AbortSignal,
): Promise<GuestDashboardData> {
  if (!token) {
    throw new GuestApiError("Missing card token.", 400, "missing_token");
  }

  const response = await fetch(
    `${functionUrl("get-customer-dashboard")}?token=${encodeURIComponent(token)}`,
    {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      signal,
    },
  );

  if (!response.ok) {
    throw await readError(response, "Could not load your loyalty card.");
  }

  return (await response.json()) as GuestDashboardData;
}

export async function fetchGuestCatalog(
  businessSlug: string,
  signal?: AbortSignal,
): Promise<GuestCatalog> {
  const response = await fetch(functionUrl("public-catalog"), {
    method: "POST",
    headers: functionHeaders(),
    body: JSON.stringify({ business_slug: businessSlug }),
    signal,
  });

  if (!response.ok) {
    throw await readError(response, "Could not load the menu.");
  }

  const data = (await response.json()) as Partial<GuestCatalog>;
  return {
    business_slug: data.business_slug ?? businessSlug,
    business_type: data.business_type ?? "restaurant",
    business_name: data.business_name ?? "",
    whatsapp_number: data.whatsapp_number ?? null,
    enabled: data.enabled === true,
    assistant_name: data.assistant_name ?? "Concierge",
    greeting: data.greeting ?? null,
    allow_ordering: data.allow_ordering !== false,
    items: Array.isArray(data.items)
      ? data.items.map((item) => normalizeCatalogItem(item))
      : [],
  };
}

function normalizeCatalogItem(
  item: Partial<GuestCatalogItem>,
): GuestCatalogItem {
  return {
    id: String(item.id ?? ""),
    category: item.category ?? null,
    name: String(item.name ?? ""),
    description: item.description ?? null,
    price_cents:
      typeof item.price_cents === "number" ? item.price_cents : null,
    currency: item.currency ?? "USD",
    tags: Array.isArray(item.tags) ? item.tags : [],
    allergens: Array.isArray(item.allergens) ? item.allergens : [],
    duration_minutes:
      typeof item.duration_minutes === "number" ? item.duration_minutes : null,
    image_url: item.image_url ?? null,
    featured: item.featured === true,
    stock_quantity:
      typeof item.stock_quantity === "number" ? item.stock_quantity : null,
    variants: Array.isArray(item.variants)
      ? (item.variants as GuestCatalogItem["variants"])
      : [],
  };
}

export async function submitGuestOrder(input: {
  businessSlug: string;
  sessionId: string;
  lines: GuestOrderLine[];
  note: string;
  customerName?: string;
  orderType?: GuestOrderType;
  customerToken?: string;
}): Promise<GuestOrderSubmission> {
  const response = await fetch(functionUrl("submit-order-request"), {
    method: "POST",
    headers: functionHeaders(),
    body: JSON.stringify({
      business_slug: input.businessSlug,
      session_id: input.sessionId,
      customer_token: input.customerToken || undefined,
      customer_name: input.customerName?.trim() || null,
      order_type:
        input.orderType === "dine-in"
          ? "dine_in"
          : input.orderType === "takeaway"
            ? "takeaway"
            : null,
      items: input.lines.map((line) => ({
        item_id: line.item_id,
        qty: line.qty,
      })),
      note: input.note || null,
      honeypot: "",
    }),
  });

  if (!response.ok) {
    throw await readError(response, "Couldn't send your order. Please try again.");
  }

  return (await response.json()) as GuestOrderSubmission;
}

export async function streamAssistantReply(input: {
  businessSlug: string;
  sessionId: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  onEvent: (event: AssistantEvent) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const response = await fetch(functionUrl("assistant-chat"), {
    method: "POST",
    headers: functionHeaders(),
    body: JSON.stringify({
      business_slug: input.businessSlug,
      session_id: input.sessionId,
      messages: input.messages,
    }),
    signal: input.signal,
  });

  if (!response.ok) {
    throw await readError(response, "The concierge is unavailable right now.");
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    // Some deployments return a plain JSON error.
    const data = (await response.json().catch(() => null)) as
      | { error?: string; message?: string }
      | null;
    throw new GuestApiError(
      data?.message ?? data?.error ?? "The concierge is unavailable right now.",
      response.status,
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    consumeSseText(text, input.onEvent);
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = buffer.replace(/\r\n/g, "\n");

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      consumeSseChunk(chunk, input.onEvent);
      boundary = buffer.indexOf("\n\n");
    }
  }

  buffer += decoder.decode();
  buffer = buffer.replace(/\r\n/g, "\n");
  if (buffer.trim()) {
    consumeSseChunk(buffer, input.onEvent);
  }
}

function consumeSseText(
  text: string,
  onEvent: (event: AssistantEvent) => void,
): void {
  for (const chunk of text.split("\n\n")) {
    if (chunk.trim()) consumeSseChunk(chunk, onEvent);
  }
}

function consumeSseChunk(
  chunk: string,
  onEvent: (event: AssistantEvent) => void,
): void {
  for (const line of chunk.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const event = JSON.parse(payload) as AssistantEvent;
      if (
        event &&
        (event.type === "token" ||
          event.type === "done" ||
          event.type === "error")
      ) {
        onEvent(event);
      }
    } catch {
      // Ignore malformed frames rather than breaking the stream.
    }
  }
}

export function formatGuestMoney(
  cents: number | null | undefined,
  currency = "USD",
): string {
  if (cents == null || !Number.isFinite(cents)) {
    return "Price on request";
  }
  const code = (currency || "USD").toUpperCase();
  const amount = cents / 100;
  const fractionDigits = Number.isInteger(amount) ? 0 : 2;
  return `${code} ${new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(amount)}`;
}

export function formatGuestDate(
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" },
): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", options);
}

export function formatMemberSince(value: string | null | undefined): string {
  return formatGuestDate(value, { month: "long", year: "numeric" });
}

export function buildOrderNote(input: {
  name: string;
  orderType: GuestOrderType;
  note: string;
}): string {
  const parts: string[] = [];
  const name = input.name.trim();
  if (name) parts.push(`Name: ${name}`);
  parts.push(`Order type: ${input.orderType === "dine-in" ? "Dine in" : "Takeaway"}`);
  const note = input.note.trim();
  if (note) parts.push(`Notes: ${note}`);
  return parts.join("\n").slice(0, 1000);
}

export function buildWhatsAppOrderText(receipt: GuestOrderReceipt): string {
  const lines = receipt.lines.map(
    (line) =>
      `${line.qty}x ${line.name} — ${formatGuestMoney(
        line.price_cents == null ? null : line.price_cents * line.qty,
        line.currency || receipt.currency,
      )}`,
  );
  return [
    `Order for ${receipt.businessName}`,
    `${receipt.orderType === "dine-in" ? "Dine in" : "Takeaway"}${receipt.name ? ` · ${receipt.name}` : ""}`,
    "",
    ...lines,
    "",
    `Total: ${formatGuestMoney(receipt.totalCents, receipt.currency)}`,
    receipt.note ? `Note: ${receipt.note}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function createGuestSessionId(): string {
  return `guest_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`.slice(0, 100);
}

export function orderTotal(
  lines: GuestOrderLine[],
): { totalCents: number; currency: string; hasUnpriced: boolean } {
  let totalCents = 0;
  let hasUnpriced = false;
  let currency = "USD";
  for (const line of lines) {
    if (line.price_cents == null) {
      hasUnpriced = true;
      continue;
    }
    currency = line.currency || currency;
    totalCents += line.price_cents * line.qty;
  }
  return { totalCents, currency, hasUnpriced };
}

export function guestTabPath(token: string, tab: GuestTab): string {
  const base = `/me/${encodeURIComponent(token)}`;
  switch (tab) {
    case "menu":
      return `${base}/menu`;
    case "order":
      return `${base}/order`;
    case "ai":
      return `${base}/concierge`;
    case "card":
      return `${base}/card`;
    case "book":
      return `${base}/book`;
    case "offers":
      return `${base}/offers`;
    case "profile":
      return `${base}/profile`;
    case "notifications":
      return `${base}/notifications`;
    case "home":
    default:
      return base;
  }
}

export function buildWhatsAppHref(number: string | null | undefined, text: string): string {
  const digits = (number ?? "").replace(/\D/g, "");
  const base = digits ? `https://wa.me/${digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(text)}`;
}
