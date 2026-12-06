
import { supabase } from "@/lib/supabase";

export type CatalogItem = {
  id: string;
  business_id: string;
  category: string | null;
  name: string;
  description: string | null;
  price_cents: number | null;
  currency: string;
  tags: string[];
  allergens: string[];
  duration_minutes: number | null;
  available: boolean;
  sort_order: number;
  image_url: string | null;
  featured: boolean;
  created_at: string;
  updated_at: string;
};

export type CatalogItemDraft = {
  id?: string;
  category: string | null;
  name: string;
  description: string | null;
  price_cents: number | null;
  currency: string;
  tags: string[];
  allergens: string[];
  duration_minutes: number | null;
  available: boolean;
  sort_order: number;
  image_url?: string | null;
  featured?: boolean;
};

export type AssistantSettings = {
  business_id: string;
  enabled: boolean;
  assistant_name: string;
  greeting: string | null;
  extra_rules: string | null;
  allow_ordering: boolean;
  daily_message_cap: number;
};

export type AssistantConversation = {
  id: string;
  business_id: string;
  session_id: string;
  customer_id: string | null;
  started_at: string;
  message_count: number;
};

export type AssistantMessage = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
};

export type OrderStatus =
  | "new"
  | "acknowledged"
  | "done"
  | "pending"
  | "confirmed"
  | "ready"
  | "collected"
  | "cancelled";

export type OrderRequest = {
  id: string;
  business_id: string;
  session_id: string | null;
  customer_name: string | null;
  order_type: string | null;
  items: Array<{ item_id: string; name: string; qty: number; price_cents: number | null }>;
  note: string | null;
  subtotal_cents: number | null;
  currency: string | null;
  whatsapp_sent: boolean;
  status: OrderStatus;
  created_at: string;
};

export type BookingRequest = {
  id: string;
  business_id: string;
  item_id: string | null;
  preferred_time: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  note: string | null;
  status: "new" | "contacted" | "confirmed" | "declined";
  created_at: string;
};

// `client()` isn't exported from ./api; use supabase directly.
const db = () => supabase!;

export async function listCatalog(businessId: string): Promise<CatalogItem[]> {
  const { data, error } = await db().from("catalog_items").select("*").eq("business_id", businessId).order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function createCatalogItem(businessId: string, input: CatalogItemDraft): Promise<CatalogItem> {
  const { data, error } = await db().from("catalog_items").insert({ business_id: businessId, ...strip(input) }).select("*").single();
  if (error) throw new Error(error.message);
  return data as CatalogItem;
}

export async function updateCatalogItem(id: string, patch: Partial<CatalogItemDraft>): Promise<void> {
  const { error } = await db().from("catalog_items").update(strip(patch)).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteCatalogItem(id: string): Promise<void> {
  const { error } = await db().from("catalog_items").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function reorderCatalog(items: Array<{ id: string; sort_order: number }>): Promise<void> {
  for (const item of items) {
    const { error } = await db().from("catalog_items").update({ sort_order: item.sort_order }).eq("id", item.id);
    if (error) throw new Error(error.message);
  }
}

/** Confirm a reviewed preview. Only called after explicit owner confirmation. */
export async function confirmImportedCatalog(businessId: string, items: CatalogItemDraft[]): Promise<void> {
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const { error } = await db().from("catalog_items").insert({ business_id: businessId, ...strip({ ...item, sort_order: item.sort_order ?? index }) });
    if (error) throw new Error(error.message);
  }
}

export async function parseCatalog(input: {
  businessId: string;
  text?: string;
  file?: { kind: "csv"; media_type: string; data: string; filename?: string };
}): Promise<{ preview: CatalogItemDraft[]; count: number; saved: boolean }> {
  const source = input.file
    ? decodeBase64Text(input.file.data)
    : (input.text ?? "");
  const rows = input.file ? parseCsvRows(source) : parseTextRows(source);
  const preview = rows
    .map((row, index) => normalizeCatalogDraft(row, index))
    .filter((row): row is CatalogItemDraft => row !== null)
    .slice(0, 500);
  if (!preview.length) {
    throw new Error("No catalog items found. Use one item per line, or upload a CSV with a name column.");
  }
  return { preview, count: preview.length, saved: false };
}

function decodeBase64Text(value: string): string {
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return value;
  }
}

function parseTextRows(value: string): Array<Record<string, string>> {
  return value.split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split("|").map((part) => part.trim());
    return {
      name: parts[0] ?? "",
      description: parts[1] ?? "",
      price: parts[2] ?? "",
      category: parts[3] ?? "",
    };
  });
}

function parseCsvRows(value: string): Array<Record<string, string>> {
  const lines = value.split(/\\r?\\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && line[i + 1] === '"' && quoted) { cell += '"'; i++; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { cells.push(cell.trim()); cell = ""; }
      else cell += char;
    }
    cells.push(cell.trim());
    return cells;
  };
  const headers = parseLine(lines[0]).map((header) => header.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  return lines.slice(1).map((line) => {
    const values = parseLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
  });
}

function normalizeCatalogDraft(row: Record<string, string>, index: number): CatalogItemDraft | null {
  const name = (row.name ?? row.item ?? row.product ?? row.service ?? "").trim();
  if (!name) return null;
  const rawPrice = (row.price ?? row.price_cents ?? row.amount ?? "").replace(/[^0-9.]/g, "");
  const parsedPrice = rawPrice ? Number(rawPrice) : NaN;
  const priceCents = Number.isFinite(parsedPrice)
    ? Math.round(row.price_cents ? parsedPrice : parsedPrice * 100)
    : null;
  const list = (value: string | undefined) => (value ?? "").split(/[;,]/).map((part) => part.trim()).filter(Boolean);
  return {
    category: row.category?.trim() || null,
    name: name.slice(0, 200),
    description: row.description?.trim() || null,
    price_cents: priceCents,
    currency: (row.currency?.trim() || "USD").toUpperCase(),
    tags: list(row.tags),
    allergens: list(row.allergens),
    duration_minutes: row.duration_minutes ? Math.max(0, Math.round(Number(row.duration_minutes) || 0)) : null,
    available: !["false", "no", "0", "unavailable"].includes((row.available ?? "").trim().toLowerCase()),
    sort_order: index,
  };
}

export async function getAssistantSettings(businessId: string): Promise<AssistantSettings | null> {
  const { data, error } = await db().from("assistant_settings").select("*").eq("business_id", businessId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as AssistantSettings) ?? null;
}

export async function upsertAssistantSettings(businessId: string, patch: Partial<AssistantSettings>): Promise<void> {
  const { error } = await db().from("assistant_settings").upsert({ business_id: businessId, ...patch }, { onConflict: "business_id" });
  if (error) throw new Error(error.message);
}

export async function listConversations(businessId: string, limit = 50): Promise<AssistantConversation[]> {
  const { data, error } = await db().from("assistant_conversations").select("*").eq("business_id", businessId).order("started_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function listConversationMessages(conversationId: string): Promise<AssistantMessage[]> {
  const { data, error } = await db().from("assistant_messages").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function deleteConversation(conversationId: string): Promise<void> {
  const { error } = await db().from("assistant_conversations").delete().eq("id", conversationId);
  if (error) throw new Error(error.message);
}

/** Most-asked + unanswered heuristics over recent assistant messages. */
export async function conversationInsights(businessId: string): Promise<{ mostAsked: Array<{ text: string; count: number }>; unanswered: Array<{ text: string }> }> {
  const convs = await listConversations(businessId, 100);
  const userCounts = new Map<string, number>();
  const unanswered: Array<{ text: string }> = [];
  for (const conv of convs) {
    const messages = await listConversationMessages(conv.id).catch(() => []);
    for (const message of messages) {
      if (message.role !== "user") continue;
      const key = message.content.trim().toLowerCase().replace(/\s+/g, " ");
      userCounts.set(key, (userCounts.get(key) ?? 0) + 1);
    }
    // unanswered: assistant reply containing a "don't know" signal
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.role !== "user") continue;
      const next = messages[i + 1];
      const answer = (next?.content ?? "").toLowerCase();
      if (next?.role === "assistant" && (answer.includes("don't know") || answer.includes("i don't know") || answer.includes("not sure") || answer.includes("check with our team") || answer.includes("suggest asking the staff"))) {
        unanswered.push({ text: m.content });
      }
    }
  }
  const mostAsked = [...userCounts.entries()].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count).slice(0, 10);
  return { mostAsked, unanswered: unanswered.slice(0, 20) };
}

export async function listOrderRequests(businessId: string): Promise<OrderRequest[]> {
  const { data, error } = await db().from("order_requests").select("*").eq("business_id", businessId).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function updateOrderStatus(id: string, status: OrderRequest["status"]): Promise<void> {
  const { error } = await db().from("order_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function uploadMenuImage(businessId: string, file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Choose a PNG, JPEG, or WebP image.");
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error("Menu photos must be 2 MB or smaller.");
  }
  const extension =
    file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${businessId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await db()
    .storage.from("menu-images")
    .upload(path, file, { contentType: file.type, cacheControl: "3600" });
  if (error) throw new Error(error.message);
  const { data } = db().storage.from("menu-images").getPublicUrl(path);
  return data.publicUrl;
}

export async function listBookingRequests(businessId: string): Promise<BookingRequest[]> {
  const { data, error } = await db().from("booking_requests").select("*").eq("business_id", businessId).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function updateBookingStatus(id: string, status: BookingRequest["status"]): Promise<void> {
  const { error } = await db().from("booking_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

function strip(input: Partial<CatalogItemDraft> & Record<string, unknown>): Record<string, unknown> {
  const { id: _id, ...rest } = input as Record<string, unknown> & { id?: string };
  return rest;
}


