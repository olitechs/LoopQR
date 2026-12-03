import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { FormEvent } from "react";

import { supabase } from "@/lib/supabase";
import { useSound } from "@/lib/sound";

type CatalogItem = {
  id: string;
  category: string | null;
  name: string;
  description: string | null;
  price_cents: number | null;
  currency: string;
  tags: string[];
  allergens: string[];
  duration_minutes: number | null;
};

type PublicCatalog = {
  business_type: string;
  business_name: string;
  enabled: boolean;
  assistant_name: string;
  greeting: string | null;
  allow_ordering: boolean;
  items: CatalogItem[];
};

type ChatMessage = { role: "user" | "assistant"; content: string; items?: string[] };

type OrderLine = { item_id: string; name: string; qty: number; price_cents: number | null };

const ALLERGY_LINE = "Please confirm with our team, as ingredients and kitchen practices can change.";

const STARTER_CHIPS: Record<string, string[]> = {
  restaurant: ["Vegetarian options", "What's popular?"],
  boutique: ["Gift ideas under $50", "What goes with this?"],
  service: ["Which service do I need?", "How long does it take?"],
};

function formatPrice(cents: number | null, currency: string): string {
  if (cents == null) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export function BrowseMenuSheet({ businessSlug }: { businessSlug: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"menu" | "ask">("menu");
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [, setLoading] = useState(false);
  const { play } = useSound();

  // chat
  const sessionIdRef = useRef(`s_${Math.random().toString(36).slice(2)}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const ariaLiveRef = useRef<HTMLDivElement | null>(null);

  // order tray
  const [order, setOrder] = useState<OrderLine[]>([]);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);

  // booking
  const [bookingOpen, setBookingOpen] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data } = await supabase.functions.invoke("public-catalog", { body: { business_slug: businessSlug } });
      setCatalog(data as PublicCatalog);
    } finally {
      setLoading(false);
    }
  }, [businessSlug]);

  useEffect(() => { void load(); }, [load]);

  const isService = catalog?.business_type === "service";
  const businessType = catalog?.business_type ?? "restaurant";
  const buttonLabel = isService ? "Browse services" : businessType === "boutique" ? "Browse products" : "Browse menu";
  const chips = STARTER_CHIPS[isService ? "service" : businessType === "boutique" ? "boutique" : "restaurant"] ?? STARTER_CHIPS.restaurant;
  const itemById = new Map((catalog?.items ?? []).map((i) => [i.id, i]));

  // focus management + scroll
  useEffect(() => {
    if (open) {
      const prev = document.activeElement as HTMLElement | null;
      const t = setTimeout(() => listRef.current?.focus(), 50);
      return () => { clearTimeout(t); prev?.focus(); };
    }
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming]);

  function addToOrder(item: CatalogItem) {
    if (isService) { setBookingOpen(true); return; }
    play("tap");
    setOrder((current) => {
      const existing = current.find((l) => l.item_id === item.id);
      if (existing) return current.map((l) => (l.item_id === item.id ? { ...l, qty: l.qty + 1 } : l));
      return [...current, { item_id: item.id, name: item.name, qty: 1, price_cents: item.price_cents }];
    });
    setSent(false);
  }

  function setQty(itemId: string, qty: number) {
    setOrder((current) => current.flatMap((l) => (l.item_id === itemId ? (qty <= 0 ? [] : [{ ...l, qty }]) : [l])));
  }

  async function sendMessage(text: string) {
    const content = text.trim().slice(0, 500);
    if (!content || sending || !supabase) return;
    setSending(true);
    setStreaming(true);
    setInput("");
    const history = [...messages, { role: "user" as const, content }];
    setMessages([...history, { role: "assistant", content: "" }]);

    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

    try {
      const response = await fetch(`${supabaseUrl}/functions/v1/assistant-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${anonKey}`, apikey: anonKey },
        body: JSON.stringify({
          business_slug: businessSlug,
          session_id: sessionIdRef.current,
          messages: history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      if (!response.ok || !response.body) {
        appendAssistant("The assistant is unavailable right now. You can still browse the menu.");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let acc = "";
      let itemIds: string[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const rawEvent = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const payload = rawEvent.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n").trim();
          if (!payload) continue;
          try {
            const evt = JSON.parse(payload) as { type?: string; text?: string; items?: string[] };
            if (evt.type === "token" && typeof evt.text === "string") {
              acc += evt.text;
              updateLastAssistant(acc);
            } else if (evt.type === "done") {
              itemIds = Array.isArray(evt.items) ? evt.items : [];
              updateLastAssistant(acc, itemIds);
            }
          } catch { /* ignore */ }
        }
      }
    } catch {
      appendAssistant("The assistant is unavailable right now. You can still browse the menu.");
    } finally {
      setSending(false);
      setStreaming(false);
    }
  }

  function appendAssistant(text: string) {
    setMessages((current) => { const next = [...current]; next[next.length - 1] = { role: "assistant", content: text }; return next; });
  }
  function updateLastAssistant(text: string, items?: string[]) {
    setMessages((current) => { const next = [...current]; next[next.length - 1] = { role: "assistant", content: text, items }; return next; });
  }

  async function sendToStaff() {
    if (!supabase || order.length === 0) return;
    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
    await fetch(`${supabaseUrl}/functions/v1/submit-order-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${anonKey}`, apikey: anonKey },
      body: JSON.stringify({ business_slug: businessSlug, session_id: sessionIdRef.current, items: order.map((l) => ({ item_id: l.item_id, qty: l.qty })), note: note || null }),
    }).catch(() => undefined);
    setSent(true);
    setOrder([]);
    setNote("");
  }

  if (!catalog || catalog.enabled !== true || catalog.items.length < 1) {
    return null; // only show when enabled and at least 1 item
  }

  const grouped = groupByCategory(catalog.items);

  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(true); play("tap"); }}
        className="inline-flex h-11 items-center gap-2 rounded-control border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-900 shadow-sm transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
      >
        {buttonLabel}
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex flex-col" role="dialog" aria-modal="true" aria-label={buttonLabel}>
          <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="absolute inset-0 z-0 bg-stone-950/40" />
          <div className="relative z-10 mt-auto flex h-[92svh] w-full flex-col rounded-t-3xl bg-white shadow-overlay" style={{ maxHeight: "100svh" }}>
            <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
              <h2 className="text-base font-semibold tracking-tight text-stone-950">{buttonLabel}</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex h-10 w-10 items-center justify-center rounded-control text-stone-500 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex gap-1 border-b border-stone-100 px-4 py-2" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "menu"} onClick={() => setTab("menu")} className={`h-9 rounded-control px-3 text-sm font-medium ${tab === "menu" ? "bg-stone-900 text-white" : "text-stone-600"}`}>{isService ? "Services" : "Menu"}</button>
              <button type="button" role="tab" aria-selected={tab === "ask"} onClick={() => setTab("ask")} className={`h-9 rounded-control px-3 text-sm font-medium ${tab === "ask" ? "bg-stone-900 text-white" : "text-stone-600"}`}>Ask</button>
            </div>

            <div ref={listRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 outline-none">
              {tab === "menu" ? (
                <div className="space-y-4">
                  {Object.entries(grouped).map(([category, items]) => (
                    <section key={category}>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-400">{category}</h3>
                      <ul className="mt-2 space-y-2">
                        {items.map((item) => <ItemCard key={item.id} item={item} ordering={catalog.allow_ordering && !isService} isService={isService} onAdd={addToOrder} />)}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="flex min-h-full flex-col">
                  <p className="mb-3 rounded-control bg-stone-50 px-3 py-2 text-[11px] leading-5 text-stone-500">
                    <strong className="font-semibold">AI assistant</strong> · Answers come from our menu. For allergies, please confirm with our team.
                  </p>
                  {messages.length === 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {chips.map((chip) => <button key={chip} type="button" onClick={() => void sendMessage(chip)} className="h-9 rounded-full border border-stone-200 bg-white px-3 text-xs font-medium text-stone-600 hover:bg-stone-50">{chip}</button>)}
                    </div>
                  ) : null}
                  <div className="mt-3 space-y-3" aria-live="polite" role="log" ref={ariaLiveRef}>
                    {messages.map((m, index) => (
                      <div key={index} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.role === "user" ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-800"}`}>
                          <p className="whitespace-pre-wrap">{m.content}</p>
                          {m.role === "assistant" && m.items?.length ? (
                            <div className="mt-2 space-y-2">
                              {m.items.filter((id) => itemById.has(id)).map((id) => { const item = itemById.get(id)!; return <ItemCard key={id} item={item} ordering={catalog.allow_ordering && !isService} isService={isService} onAdd={addToOrder} compact />; })}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    {streaming ? <p className="text-xs text-stone-400" aria-live="polite">…</p> : null}
                  </div>
                  {/* allergy note */}
                  <p className="mt-3 text-[11px] leading-5 text-stone-500">{ALLERGY_LINE}</p>
                </div>
              )}
            </div>

            {tab === "ask" ? (
              <form onSubmit={(e) => { e.preventDefault(); void sendMessage(input); }} className="flex items-center gap-2 border-t border-stone-100 px-4 py-3 safe-bottom">
                <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder="Ask about the menu…" aria-label="Message" className="h-12 flex-1 rounded-control border border-stone-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400" />
                <button type="submit" disabled={sending || !input.trim()} className="h-12 rounded-control bg-stone-900 px-4 text-sm font-semibold text-white disabled:opacity-50">Send</button>
              </form>
            ) : null}

            {/* Order tray */}
            {!isService && order.length > 0 ? (
              <div className="border-t border-stone-200 bg-stone-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Order tray</p>
                <ul className="mt-2 space-y-1 text-sm">
                  {order.map((line) => (
                    <li key={line.item_id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{line.name}</span>
                      <span className="flex items-center gap-2">
                        <button type="button" aria-label="Decrease" onClick={() => setQty(line.item_id, line.qty - 1)} className="h-8 w-8 rounded border border-stone-200">−</button>
                        <span className="w-5 text-center">{line.qty}</span>
                        <button type="button" aria-label="Increase" onClick={() => setQty(line.item_id, line.qty + 1)} className="h-8 w-8 rounded border border-stone-200">+</button>
                      </span>
                    </li>
                  ))}
                </ul>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Note for the team…" className="mt-2 w-full rounded-control border border-stone-200 bg-white px-3 py-2 text-sm" />
                <button type="button" onClick={() => void sendToStaff()} className="mt-2 h-11 w-full rounded-control bg-stone-900 text-sm font-semibold text-white">Send to staff</button>
              </div>
            ) : null}
            {sent ? <p role="status" className="border-t border-stone-100 bg-success-soft px-4 py-3 text-sm text-success">Show this to our team.</p> : null}

            {/* Booking form */}
            {isService ? (
              <div className="border-t border-stone-100 px-4 py-3 safe-bottom">
                <button type="button" onClick={() => setBookingOpen((v) => !v)} className="h-11 w-full rounded-control bg-stone-900 text-sm font-semibold text-white">Request booking</button>
                {bookingOpen ? <BookingForm businessSlug={businessSlug} sessionId={sessionIdRef.current} /> : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function ItemCard({ item, ordering, isService, onAdd, compact }: { item: CatalogItem; ordering: boolean; isService: boolean; onAdd: (item: CatalogItem) => void; compact?: boolean }) {
  return (
    <li className={`rounded-control border border-stone-200 bg-white ${compact ? "p-2" : "p-3"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-stone-900">{item.name}</p>
          {item.description ? <p className="mt-0.5 text-xs leading-5 text-stone-500">{item.description}</p> : null}
          <p className="mt-1 text-xs font-medium text-stone-700">
            {item.price_cents != null ? formatPrice(item.price_cents, item.currency) : ""}
            {item.duration_minutes ? ` · ${item.duration_minutes} min` : ""}
          </p>
          {item.tags.length ? <p className="mt-1 flex flex-wrap gap-1">{item.tags.map((t) => <span key={t} className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-500">{t}</span>)}</p> : null}
        </div>
        {ordering ? (
          <button type="button" onClick={() => onAdd(item)} className="h-9 shrink-0 rounded-control border border-stone-200 bg-white px-3 text-xs font-medium">{isService ? "Request booking" : item.price_cents != null ? "Add to order" : "Add"}</button>
        ) : null}
      </div>
    </li>
  );
}

function BookingForm({ businessSlug, sessionId }: { businessSlug: string; sessionId: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [preferred, setPreferred] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
    const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
    await fetch(`${supabaseUrl}/functions/v1/submit-booking-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${anonKey}`, apikey: anonKey },
      body: JSON.stringify({ business_slug: businessSlug, session_id: sessionId, contact_name: name.trim(), contact_phone: phone.trim() || null, preferred_time: preferred.trim() || null, note: note.trim() || null }),
    }).catch(() => undefined);
    setSent(true);
    setBusy(false);
  }

  if (sent) return <p role="status" className="mt-3 text-sm text-success">We'll contact you to confirm.</p>;

  return (
    <form onSubmit={submit} className="mt-3 space-y-2">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" required className="h-11 w-full rounded-control border border-stone-200 px-3 text-sm" />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="h-11 w-full rounded-control border border-stone-200 px-3 text-sm" />
      <input value={preferred} onChange={(e) => setPreferred(e.target.value)} placeholder="Preferred time" className="h-11 w-full rounded-control border border-stone-200 px-3 text-sm" />
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Note" className="w-full rounded-control border border-stone-200 px-3 py-2 text-sm" />
      <button type="submit" disabled={busy || !name.trim()} className="h-11 w-full rounded-control bg-stone-900 text-sm font-semibold text-white disabled:opacity-50">Send request</button>
    </form>
  );
}

function groupByCategory(items: CatalogItem[]): Record<string, CatalogItem[]> {
  const groups: Record<string, CatalogItem[]> = {};
  for (const item of items) {
    const key = item.category?.trim() || "Other";
    (groups[key] ??= []).push(item);
  }
  return groups;
}
