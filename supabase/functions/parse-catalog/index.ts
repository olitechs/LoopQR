// Edge Function: parse-catalog
// Extracts catalog items from pasted text, CSV, PDF, or an image into the
// table schema and returns a PREVIEW. Nothing is saved; the owner reviews,
// edits, and confirms before anything is persisted. Never invents prices;
// leaves price empty if unclear.

import { anthropicMessage } from "../_shared/anthropic.ts";
import { createServiceRoleClient, supabaseAnonKey, supabaseUrl } from "../_shared/service-role.ts";
import { getAuthUserId, isBusinessMember } from "../_shared/member-auth.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 8 * 1024 * 1024; // 8MB input cap
const MAX_ITEMS = 500;

interface CatalogItemDraft {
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
}

const SCHEMA_PROMPT = `You extract restaurant/product/service menu items from user-provided text or images.
Return ONLY a JSON object: { "items": [ ... ] }.
Each item:
{
  "category": string|null,
  "name": string (required, non-empty),
  "description": string|null,
  "price_cents": integer|null,   // null if unclear/unknown; never invent a price
  "currency": string,            // default "USD"
  "tags": string[],              // e.g. ["vegetarian","gluten_free","popular"]
  "allergens": string[],         // only if explicitly stated; else []
  "duration_minutes": integer|null, // for services; null if unknown
  "available": true,
  "sort_order": integer
}
Rules: do not invent items, prices, ingredients, allergens, or availability. If a price is unclear, use null. Keep names short. Skip non-item text (headers, hours, footers). Max ${MAX_ITEMS} items.`;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  try {
    // Auth: must be a signed-in member of the target business.
    const authHeader = req.headers.get("Authorization");
    const userId = await getAuthUserId(authHeader, supabaseUrl(), supabaseAnonKey());
    if (!userId) {
      return jsonResponse({ error: "unauthorized", message: "Sign in to import a menu." }, 401);
    }

    const raw = await req.text();
    if (raw.length > MAX_BYTES * 1.5) {
      return jsonResponse({ error: "too_large", message: "That file is too large." }, 413);
    }

    let input: {
      business_id?: string;
      text?: string;
      // base64 image / pdf
      file?: { kind: "image" | "pdf" | "csv"; media_type: string; data: string; filename?: string };
    };
    try {
      input = JSON.parse(raw);
    } catch {
      return jsonResponse({ error: "invalid_json" }, 400);
    }

    const businessId = (input.business_id ?? "").trim();
    if (!businessId) {
      return jsonResponse({ error: "missing_business" }, 400);
    }

    const db = createServiceRoleClient();
    if (!(await isBusinessMember(db, userId, businessId))) {
      return jsonResponse({ error: "forbidden" }, 403);
    }

    const text = (input.text ?? "").slice(0, 200_000);
    const file = input.file;

    if (!text.trim() && !file) {
      return jsonResponse({ error: "empty", message: "Paste menu text or upload a CSV/PDF/image." }, 400);
    }

    // Build Anthropic content blocks.
    const content: Array<Record<string, unknown>> = [];
    if (text.trim()) {
      content.push({ type: "text", text: `Extract items from this content:\n\n${text}` });
    }
    if (file?.kind === "csv") {
      // CSV is plain text; decode base64.
      let csvText = file.data;
      try {
        csvText = new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)));
      } catch { /* treat as raw */ }
      content.push({ type: "text", text: `Extract items from this CSV:\n\n${csvText}` });
    } else if (file?.kind === "image" && file.data) {
      content.push({
        type: "image",
        source: { type: "base64", media_type: file.media_type || "image/png", data: file.data },
      });
    } else if (file?.kind === "pdf" && file.data) {
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: file.data },
      });
    }

    // Use a one-off system; reuse anthropicMessage but it takes string content.
    // Anthropic accepts array content; cast through any.
    const response = await anthropicMessage({
      system: SCHEMA_PROMPT,
      // deno-lint-ignore no-explicit-any
      messages: [{ role: "user", content: content as any }],
      maxTokens: 4000,
      temperature: 0,
    });

    // Extract JSON from the response (strip code fences).
    const jsonText = extractJson(response);
    const parsed = safeParse(jsonText) as { items?: unknown[] } | null;
    const rawItems = Array.isArray(parsed?.items) ? parsed!.items : [];

    const items: CatalogItemDraft[] = rawItems
      .map((it, index) => normalizeItem(it, index))
      .filter((it): it is CatalogItemDraft => it !== null)
      .slice(0, MAX_ITEMS);

    // Return a PREVIEW only. Nothing saved.
    return jsonResponse({ preview: items, count: items.length, saved: false });
  } catch (error) {
    return jsonResponse(
      { error: "parse_failed", message: error instanceof Error ? error.message : "Couldn't read that menu." },
      502,
    );
  }
});

function extractJson(text: string): string {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    t = fence[1].trim();
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return t.slice(start, end + 1);
  }
  return t;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeItem(value: unknown, index: number): CatalogItemDraft | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const v = value as Record<string, unknown>;
  const name = typeof v.name === "string" ? v.name.trim() : "";
  if (!name) {
    return null;
  }
  return {
    category: typeof v.category === "string" && v.category.trim() ? v.category.trim() : null,
    name: name.slice(0, 200),
    description: typeof v.description === "string" && v.description.trim() ? v.description.trim() : null,
    price_cents: typeof v.price_cents === "number" && Number.isFinite(v.price_cents) ? Math.round(v.price_cents) : null,
    currency: typeof v.currency === "string" && v.currency.trim() ? v.currency.trim().toUpperCase() : "USD",
    tags: stringArray(v.tags),
    allergens: stringArray(v.allergens),
    duration_minutes: typeof v.duration_minutes === "number" && Number.isFinite(v.duration_minutes) ? Math.round(v.duration_minutes) : null,
    available: true,
    sort_order: typeof v.sort_order === "number" ? Math.round(v.sort_order) : index,
  };
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean);
}
