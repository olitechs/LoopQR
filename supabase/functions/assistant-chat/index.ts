import { createServiceRoleClient } from "../_shared/service-role.ts";
import { assertEntitlement } from "../_shared/entitlements.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const ALLERGY_NOTE = "Please confirm ingredients and preparation with the business team before ordering.";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return sse({ type: "error", code: "method_not_allowed" }, 405);
  try {
    const body = await req.json();
    const slug = String(body?.business_slug ?? "").trim();
    const sessionId = String(body?.session_id ?? "").trim().slice(0, 100) || crypto.randomUUID();
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    const last = [...messages].reverse().find((m: any) => m?.role === "user");
    const question = String(last?.content ?? "").trim().slice(0, 500);
    if (!slug || !question) return sse({ type: "error", code: "invalid_request" }, 400);

    const db = createServiceRoleClient();
    const { data: business } = await db.from("businesses").select("id,name,business_type").eq("slug", slug).maybeSingle();
    if (!business) return sse({ type: "error", code: "business_not_found" }, 404);
    // Phase 8: server-side feature gate.
    const gate = await assertEntitlement(db, business.id, "ai_assistant");
    if (!gate.allowed) {
      return eventStream("This feature is available on Growth. Upgrade to enable the assistant.", [], true);
    }
    const { data: settings } = await db.from("assistant_settings").select("enabled").eq("business_id", business.id).maybeSingle();
    if (!settings?.enabled) return eventStream("The business information assistant is not enabled.", [], true);

    const { data: items } = await db.from("catalog_items").select("id,name,category,description,price_cents,currency,tags,allergens,duration_minutes").eq("business_id", business.id).eq("available", true).order("sort_order", { ascending: true }).limit(500);
    const available = items ?? [];
    const terms = question.toLowerCase().split(/[^a-z0-9]+/).filter((w: string) => w.length > 2 && !["the","and","for","with","what","which","does","this","that","are","you","have","can","how","much","show","tell","about"].includes(w));
    const allergy = /allerg|peanut|nut|dairy|milk|egg|gluten|shellfish/i.test(question);
    const popular = /popular|best.?seller|favourite|favorite/i.test(question);
    const vegetarian = /vegetarian|vegan/i.test(question);
    const ranked = available.map((item: any) => {
      const hay = [item.name,item.category,item.description,...(item.tags ?? []),...(item.allergens ?? [])].join(" ").toLowerCase();
      let score = terms.reduce((n: number, term: string) => n + (hay.includes(term) ? 1 : 0), 0);
      if (popular && (item.tags ?? []).some((tag: string) => /popular|best.?seller|favourite|favorite/i.test(tag))) score += 5;
      if (vegetarian && (item.tags ?? []).some((tag: string) => /vegetarian|vegan/i.test(tag))) score += 5;
      if (allergy && (item.allergens ?? []).some((tag: string) => terms.some((term: string) => tag.toLowerCase().includes(term)))) score += 5;
      return { item, score };
    }).filter((x: any) => x.score > 0).sort((a: any,b: any) => b.score-a.score).slice(0,3);
    let answer: string;
    if (ranked.length) answer = allergy ? "These catalog entries may match your question. " + ALLERGY_NOTE : "Here are the closest matches in the current business catalog:";
    else if (allergy) answer = "The published catalog does not contain enough allergen information to answer safely. " + ALLERGY_NOTE;
    else {
      const categories = [...new Set(available.map((item: any) => item.category).filter(Boolean))];
      answer = /menu|catalog|product|service|available|options/i.test(question) && categories.length
        ? "Browse the available catalog categories: " + categories.join(", ") + "."
        : "I couldn't find that detail in this business's published information. Please contact the team directly so they can confirm.";
    }

    try {
      const { data: conversation } = await db.from("assistant_conversations").select("id").eq("business_id", business.id).eq("session_id", sessionId).maybeSingle();
      let conversationId = conversation?.id;
      if (!conversationId) {
        const { data: created } = await db.from("assistant_conversations").insert({ business_id: business.id, session_id: sessionId, started_at: new Date().toISOString(), message_count: 0 }).select("id").single();
        conversationId = created?.id;
      }
      if (conversationId) {
        await db.from("assistant_messages").insert([{ conversation_id: conversationId, role: "user", content: question }, { conversation_id: conversationId, role: "assistant", content: answer }]);
        await db.rpc("increment_assistant_message_count", { p_conversation_id: conversationId });
      }
    } catch { /* conversation history is optional */ }
    return eventStream(answer, ranked.map((x: any) => x.item.id), !ranked.length);
  } catch {
    return eventStream("The business information is temporarily unavailable. Please browse the published catalog or contact the team.", [], true);
  }
});

function eventStream(text: string, items: string[], unsure: boolean): Response {
  const body = [{ type: "token", text }, { type: "done", items, unsure }].map((value) => "data: " + JSON.stringify(value) + "\n\n").join("");
  return new Response(body, { headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}
function sse(value: unknown, status = 200): Response {
  return new Response("data: " + JSON.stringify(value) + "\n\n", { status, headers: { ...CORS, "Content-Type": "text/event-stream" } });
}
