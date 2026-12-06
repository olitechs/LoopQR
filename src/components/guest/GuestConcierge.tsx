import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Loader2,
  Plus,
  Send,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";

import type { GuestCatalog, GuestCatalogItem } from "@/lib/guest";
import {
  formatGuestMoney,
  streamAssistantReply,
} from "@/lib/guest";
import { normalizeHexColor, readableTextColor, withAlpha } from "@/lib/color";
import { useSound } from "@/lib/sound";

type ConciergeMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  items?: string[];
  pending?: boolean;
};

type GuestConciergeProps = {
  catalog: GuestCatalog | null;
  businessSlug: string;
  businessName: string;
  customerFirstName: string;
  brandColor: string;
  sessionId: string;
  catalogError?: string | null;
  active?: boolean;
  onAdd: (item: GuestCatalogItem) => void;
  onBrowseMenu: () => void;
};

const STARTER_CHIPS: Record<string, string[]> = {
  restaurant: [
    "What's popular?",
    "Vegetarian options",
    "Any allergies?",
    "Things to do nearby",
  ],
  boutique: ["Gift ideas", "What's new?", "What goes with this?"],
  service: ["Which service do I need?", "How long does it take?", "What's available?"],
};

function makeId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function GuestConcierge({
  catalog,
  businessSlug,
  businessName,
  customerFirstName,
  brandColor,
  sessionId,
  catalogError,
  active = true,
  onAdd,
  onBrowseMenu,
}: GuestConciergeProps) {
  const color = normalizeHexColor(brandColor);
  const text = readableTextColor(color);
  const { play } = useSound();
  const [messages, setMessages] = useState<ConciergeMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const greetedRef = useRef(false);

  const assistantName = catalog?.assistant_name?.trim() || "Concierge";
  const businessType = catalog?.business_type ?? "restaurant";
  const ordering = catalog?.allow_ordering !== false;
  const chips =
    STARTER_CHIPS[businessType] ?? STARTER_CHIPS.restaurant;
  const itemById = useMemo(
    () => new Map((catalog?.items ?? []).map((item) => [item.id, item])),
    [catalog],
  );

  useEffect(() => {
    if (!catalog || greetedRef.current) return;
    greetedRef.current = true;
    const greeting =
      catalog.greeting?.trim() ||
      `Hi ${customerFirstName}! I'm the ${businessName} concierge. Ask me about the menu, ingredients, or what's popular today.`;
    setMessages([
      {
        id: makeId(),
        role: "assistant",
        content: greeting,
      },
    ]);
  }, [catalog, customerFirstName, businessName]);

  useEffect(() => {
    if (!active) return;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending, active]);

  async function sendMessage(raw: string) {
    const content = raw.trim().slice(0, 500);
    if (!content || sending || !catalog) return;

    const userMessage: ConciergeMessage = {
      id: makeId(),
      role: "user",
      content,
    };
    const pendingId = makeId();
    const pendingMessage: ConciergeMessage = {
      id: pendingId,
      role: "assistant",
      content: "",
      pending: true,
    };

    const history = [...messages, userMessage]
      .filter((message) => !message.pending)
      .map((message) => ({ role: message.role, content: message.content }));

    setMessages((current) => [...current, userMessage, pendingMessage]);
    setInput("");
    setSending(true);
    setError(null);
    play("send");

    function updatePending(update: (message: ConciergeMessage) => ConciergeMessage) {
      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId ? update(message) : message,
        ),
      );
    }

    try {
      await streamAssistantReply({
        businessSlug,
        sessionId,
        messages: history,
        onEvent: (event) => {
          if (event.type === "token") {
            updatePending((message) => ({
              ...message,
              content: `${message.content}${event.text}`,
            }));
          } else if (event.type === "done") {
            updatePending((message) => ({
              ...message,
              pending: false,
              items: event.items,
            }));
          } else if (event.type === "error") {
            updatePending((message) => ({
              ...message,
              pending: false,
              content:
                message.content ||
                "The concierge is unavailable right now. Please try again or ask our team.",
            }));
          }
        },
      });
      updatePending((message) => ({
        ...message,
        pending: false,
        content:
          message.content ||
          "I couldn't find that in the published catalog. Please ask our team to confirm.",
      }));
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "The concierge is unavailable right now.";
      setError(message);
      updatePending((current) => ({
        ...current,
        pending: false,
        content:
          current.content ||
          "I couldn't reach the concierge. Please try again or ask our team.",
      }));
    } finally {
      setSending(false);
    }
  }

  if (!catalog) {
    if (catalogError) {
      return (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-stone-950">
            The concierge isn't available right now
          </p>
          <p className="mt-1 text-xs leading-5 text-stone-500">{catalogError}</p>
          <button
            type="button"
            onClick={onBrowseMenu}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            style={{ backgroundColor: color, color: text }}
          >
            <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
            Browse menu
          </button>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <Loader2 className="mx-auto h-5 w-5 animate-spin text-stone-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-stone-600">
          Loading the concierge…
        </p>
      </div>
    );
  }

  if (!catalog.enabled) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-500">
          <Bot className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="mt-3 text-sm font-semibold text-stone-950">
          The concierge isn't available right now
        </p>
        <p className="mt-1 text-xs leading-5 text-stone-500">
          {businessName} hasn't switched on the AI concierge. You can still
          browse the menu or ask the team directly.
        </p>
        <button
          type="button"
          onClick={onBrowseMenu}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
          Browse menu
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60svh] flex-col">
      <div className="flex-1 space-y-3" role="log" aria-live="polite">
        {messages.map((message) => {
          if (message.role === "user") {
            return (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-stone-900 px-3.5 py-2.5 text-sm leading-6 text-white">
                  {message.content}
                </div>
              </div>
            );
          }

          const items = (message.items ?? [])
            .map((id) => itemById.get(id))
            .filter((item): item is GuestCatalogItem => Boolean(item));

          return (
            <div key={message.id} className="flex justify-start">
              <div className="max-w-[90%] rounded-2xl rounded-bl-md border border-stone-200 bg-white px-3.5 py-2.5 shadow-card">
                <p className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {assistantName}
                </p>
                {message.pending && !message.content ? (
                  <span className="flex items-center gap-1 py-1" aria-label="Concierge is typing">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-stone-300" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-stone-300 [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-stone-300 [animation-delay:240ms]" />
                  </span>
                ) : (
                  <p className="whitespace-pre-wrap text-sm leading-6 text-stone-700">
                    {message.content}
                  </p>
                )}

                {items.length > 0 ? (
                  <div className="mt-2.5 space-y-1.5">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-2 rounded-xl bg-stone-50 px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-stone-900">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-stone-500">
                            {formatGuestMoney(item.price_cents, item.currency)}
                          </p>
                        </div>
                        {ordering ? (
                          <button
                            type="button"
                            onClick={() => {
                              play("tap");
                              onAdd(item);
                            }}
                            aria-label={`Add ${item.name} to order`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: color, color: text }}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="shrink-0 text-[10px] font-medium text-stone-400">
                            Ask team
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {messages.length <= 1 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => void sendMessage(chip)}
              className="h-9 rounded-full border border-stone-200 bg-white px-3 text-xs font-medium text-stone-600 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              {chip}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl px-3 py-2 text-xs leading-5 text-stone-600"
          style={{ backgroundColor: withAlpha(color, 0.08) }}
        >
          {error}
        </p>
      ) : null}

      <p className="mt-3 text-[11px] leading-5 text-stone-400">
        Answers are grounded in {businessName}'s published catalog. Please
        confirm ingredients and allergies with the team before ordering.
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void sendMessage(input);
        }}
        className="mt-3 flex items-center gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-card"
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value.slice(0, 500))}
          maxLength={500}
          placeholder="Ask about the menu…"
          aria-label="Message the concierge"
          className="h-10 min-w-0 flex-1 rounded-xl border border-transparent bg-stone-50 px-3 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
          style={{ backgroundColor: color, color: text }}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </form>
    </div>
  );
}
