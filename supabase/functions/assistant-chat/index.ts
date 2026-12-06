// Edge Function: assistant-chat
// Guest concierge. Uses Claude when ANTHROPIC_API_KEY is configured, grounded
// in the business's live catalog; otherwise falls back to a deterministic
// catalog search so the concierge never fails closed.

import { createServiceRoleClient } from "../_shared/service-role.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const ALLERGY_NOTE =
  "Please confirm ingredients and preparation with the business team before ordering.";
const MAX_USER_TURNS = 20;

type ChatMessage = { role: "user" | "assistant"; content: string };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return sse({ type: "error", code: "method_not_allowed" }, 405);

  try {
    const body = await req.json();
    const slug = String(body?.business_slug ?? "").trim();
    const sessionId = String(body?.session_id ?? "").trim().slice(0, 100) || crypto.randomUUID();
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const messages: ChatMessage[] = rawMessages
      .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
    const last = [...messages].reverse().find((m) => m.role === "user");
    const question = String(last?.content ?? "").trim().slice(0, 500);
    if (!slug || !question) return sse({ type: "error", code: "invalid_request" }, 400);

    const db = createServiceRoleClient();
    const { data: business } = await db
      .from("businesses")
      .select("id,name,business_type,ai_system_prompt,whatsapp_number")
      .eq("slug", slug)
      .maybeSingle();
    if (!business) return sse({ type: "error", code: "business_not_found" }, 404);

    const gate = await assertEntitlement(db, business.id, "ai_assistant");
    if (!gate.allowed) {
      return eventStream("This feature is available on Growth. Upgrade to enable the assistant.", [], true);
    }

    const { data: settings } = await db
      .from("assistant_settings")
      .select("enabled,assistant_name,greeting,extra_rules,daily_message_cap")
      .eq("business_id", business.id)
      .maybeSingle();
    if (!settings?.enabled) {
      return eventStream("The business information assistant is not enabled.", [], true);
    }

    const { data: items } = await db
      .from("catalog_items")
      .select("id,name,category,description,price_cents,currency,tags,allergens,duration_minutes")
      .eq("business_id", business.id)
      .eq("available", true)
      .order("sort_order", { ascending: true })
      .limit(500);
    const available = items ?? [];

    const userTurns = messages.filter((m) => m.role === "user").length;
    if (userTurns > MAX_USER_TURNS) {
      const reply =
        "I've reached the message limit for this session. Please scan the QR code again to start a new conversation, or ask our team directly.";
      await recordTurn(db, business.id, sessionId, question, reply, []);
      return eventStream(reply, [], true);
    }

    let answer = "";
    let matchedIds: string[] = [];
    let unsure = true;

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY")?.trim();
    if (apiKey) {
      const ai = await askClaude({
        apiKey,
        business,
        settings,
        messages,
        available,
      });
      if (ai) {
        answer = ai;
        unsure = false;
        const lower = answer.toLowerCase();
        matchedIds = available
          .filter((item: any) => item.name && lower.includes(String(item.name).toLowerCase()))
          .slice(0, 3)
          .map((item: any) => item.id);
      }
    }

    if (!answer) {
      const fallback = catalogAnswer(question, available);
      answer = fallback.answer;
      matchedIds = fallback.ids;
      unsure = fallback.unsure;
    }

    await recordTurn(db, business.id, sessionId, question, answer, []);
    return eventStream(answer, matchedIds, unsure);
  } catch {
    return eventStream(
      "The business information is temporarily unavailable. Please browse the published catalog or contact the team.",
      [],
      true,
    );
  }
});

async function askClaude(input: {
  apiKey: string;
  business: any;
  settings: any;
  messages: ChatMessage[];
  available: any[];
}): Promise<string | null> {
  const { business, settings, messages, available, apiKey } = input;

  const menuContext = available
    .slice(0, 60)
    .map((item: any) => {
      const price =
        typeof item.price_cents === "number"
          ? `${item.currency ?? "USD"} ${(item.price_cents / 100).toFixed(0)}`
          : "price on request";
      return `- ${item.name} (${item.category ?? "Menu"}) — ${price}${item.description ? `: ${item.description}` : ""}`;
    })
    .join("\n");

  const basePrompt =
    business.ai_system_prompt?.trim() ||
    `You are the AI concierge for ${business.name}. Be warm, helpful and brief. Use only the live menu supplied here. Never invent prices, dishes, or availability; if unsure, say you will check with the team.`;
  const ownerRules = settings.extra_rules?.trim();
  const systemPrompt = [
    basePrompt,
    ownerRules ? `\nOwner rules:\n${ownerRules}` : "",
    menuContext ? `\nLive menu (the only dishes you may recommend):\n${menuContext}` : "",
    `\nWhen food allergies or ingredients come up, advise the guest to confirm with the team.`,
    `\nKeep replies under 120 words unless the guest asks for detail.`,
  ].join("");

  const conversation = messages
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content }));

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: Deno.env.get("ANTHROPIC_MODEL")?.trim() || "claude-sonnet-4-5",
        max_tokens: 400,
        system: systemPrompt,
        messages: conversation,
      }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const text = (data?.content ?? [])
      .filter((block: any) => block?.type === "text")
      .map((block: any) => block.text)
      .join("")
      .trim();
    return text || null;
  } catch {
    return null;
  }
}

function catalogAnswer(
  question: string,
  available: any[],
): { answer: string; ids: string[]; unsure: boolean } {
  const terms = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (w) =>
        w.length > 2 &&
        ![
          "the", "and", "for", "with", "what", "which", "does", "this", "that",
          "are", "you", "have", "can", "how", "much", "show", "tell", "about",
        ].includes(w),
    );
  const allergy = /allerg|peanut|nut|dairy|milk|egg|gluten|shellfish/i.test(question);
  const popular = /popular|best.?seller|favourite|favorite/i.test(question);
  const vegetarian = /vegetarian|vegan/i.test(question);

  const ranked = available
    .map((item: any) => {
      const hay = [
        item.name,
        item.category,
        item.description,
        ...(item.tags ?? []),
        ...(item.allergens ?? []),
      ]
        .join(" ")
        .toLowerCase();
      let score = terms.reduce((n: number, term: string) => n + (hay.includes(term) ? 1 : 0), 0);
      if (popular && (item.tags ?? []).some((tag: string) => /popular|best.?seller|favourite|favorite/i.test(tag))) score += 5;
      if (vegetarian && (item.tags ?? []).some((tag: string) => /vegetarian|vegan/i.test(tag))) score += 5;
      if (allergy && (item.allergens ?? []).some((tag: string) => terms.some((term: string) => tag.toLowerCase().includes(term)))) score += 5;
      return { item, score };
    })
    .filter((x: any) => x.score > 0)
    .sort((a: any, b: any) => b.score - a.score)
    .slice(0, 3);

  if (ranked.length) {
    return {
      answer: allergy
        ? `These catalog entries may match your question. ${ALLERGY_NOTE}`
        : "Here are the closest matches in the current menu:",
      ids: ranked.map((x: any) => x.item.id),
      unsure: false,
    };
  }
  if (allergy) {
    return {
      answer: `The published menu does not contain enough allergen information to answer safely. ${ALLERGY_NOTE}`,
      ids: [],
      unsure: true,
    };
  }
  const categories = [...new Set(available.map((item: any) => item.category).filter(Boolean))];
  if (/menu|catalog|product|service|available|options/i.test(question) && categories.length) {
    return {
      answer: `Browse the available menu categories: ${categories.join(", ")}.`,
      ids: [],
      unsure: false,
    };
  }
  return {
    answer:
      "I couldn't find that detail in this business's published information. Please contact the team directly so they can confirm.",
    ids: [],
    unsure: true,
  };
}

async function recordTurn(
  // deno-lint-ignore no-explicit-any
  db: any,
  businessId: string,
  sessionId: string,
  question: string,
  answer: string,
  _items: string[],
): Promise<void> {
  try {
    const { data: conversation } = await db
      .from("assistant_conversations")
      .select("id")
      .eq("business_id", businessId)
      .eq("session_id", sessionId)
      .maybeSingle();
    let conversationId = conversation?.id;
    if (!conversationId) {
      const { data: created } = await db
        .from("assistant_conversations")
        .insert({
          business_id: businessId,
          session_id: sessionId,
          started_at: new Date().toISOString(),
          message_count: 0,
        })
        .select("id")
        .single();
      conversationId = created?.id;
    }
    if (conversationId) {
      await db.from("assistant_messages").insert([
        { conversation_id: conversationId, role: "user", content: question },
        { conversation_id: conversationId, role: "assistant", content: answer },
      ]);
      await db.rpc("increment_assistant_message_count", { p_conversation_id: conversationId });
    }
  } catch {
    /* conversation history is optional */
  }
}

function eventStream(text: string, items: string[], unsure: boolean): Response {
  const body = [
    { type: "token", text },
    { type: "done", items, unsure },
  ]
    .map((value) => "data: " + JSON.stringify(value) + "\n\n")
    .join("");
  return new Response(body, {
    headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
  });
}

function sse(value: unknown, status = 200): Response {
  return new Response("data: " + JSON.stringify(value) + "\n\n", {
    status,
    headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
  });
}
