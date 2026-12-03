import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Sparkles, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ConfirmDialog,
  DashboardCard,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  StatusPill,
  Toggle,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useSound } from "@/lib/sound";
import {
  confirmImportedCatalog,
  conversationInsights,
  createCatalogItem,
  deleteCatalogItem,
  deleteConversation,
  getAssistantSettings,
  listBookingRequests,
  listCatalog,
  listConversationMessages,
  listConversations,
  listOrderRequests,
  parseCatalog,
  reorderCatalog,
  updateBookingStatus,
  updateCatalogItem,
  updateOrderStatus,
  upsertAssistantSettings,
  type AssistantSettings,
  type BookingRequest,
  type CatalogItem,
  type CatalogItemDraft,
  type OrderRequest,
} from "@/lib/dashboard/assistantApi";

type Tab = "catalog" | "import" | "settings" | "conversations" | "requests";

const TABS: Array<{ value: Tab; label: string }> = [
  { value: "catalog", label: "Catalog" },
  { value: "import", label: "Import" },
  { value: "settings", label: "Settings" },
  { value: "conversations", label: "Conversations" },
  { value: "requests", label: "Requests" },
];

function formatPrice(cents: number | null, currency: string): string {
  if (cents == null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

export default function Assistant() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const businessType = activeMembership?.business?.business_type ?? "restaurant";
  const [tab, setTab] = useState<Tab>("catalog");

  if (!businessId) {
    return (
      <div className="rounded-card border border-stone-200 bg-white p-8 text-center shadow-card">
        <h1 className="text-lg font-semibold tracking-tight text-stone-950">No business selected</h1>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">Assistant</h1>
        <p className="mt-1.5 text-sm leading-6 text-stone-500">
          Grounded AI menu assistant. Answers come only from your catalog.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-control border border-stone-200 bg-white p-1" role="tablist" aria-label="Assistant sections">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={`h-9 rounded-control px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${tab === t.value ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "catalog" ? <CatalogEditor businessId={businessId} /> : null}
      {tab === "import" ? <ImportPanel businessId={businessId} businessType={businessType} /> : null}
      {tab === "settings" ? <AssistantSettingsPanel businessId={businessId} /> : null}
      {tab === "conversations" ? <ConversationsPanel businessId={businessId} /> : null}
      {tab === "requests" ? <RequestsInbox businessId={businessId} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catalog editor
// ---------------------------------------------------------------------------

function emptyDraft(index: number): CatalogItemDraft {
  return { category: null, name: "", description: null, price_cents: null, currency: "USD", tags: [], allergens: [], duration_minutes: null, available: true, sort_order: index };
}

function CatalogEditor({ businessId }: { businessId: string }) {
  const query = useQuery<CatalogItem[]>({ queryKey: ["dashboard", "catalog", businessId], queryFn: () => listCatalog(businessId) });
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const items = query.data ?? [];

  async function patch(id: string, change: Partial<CatalogItemDraft>) {
    await updateCatalogItem(id, change);
    await query.refetch();
  }

  async function handleAdd() {
    await createCatalogItem(businessId, emptyDraft(items.length));
    await query.refetch();
  }

  async function handleDelete(id: string) {
    await deleteCatalogItem(id);
    setConfirmDelete(null);
    await query.refetch();
  }

  async function move(index: number, dir: -1 | 1) {
    const next = [...items];
    const swap = index + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[index], next[swap]] = [next[swap], next[index]];
    await reorderCatalog(next.map((it, i) => ({ id: it.id, sort_order: i })));
    await query.refetch();
  }

  async function bulkAvailable(available: boolean) {
    const ids = Object.entries(selected).filter(([, v]) => v).map(([k]) => k);
    for (const id of ids) {
      await updateCatalogItem(id, { available });
    }
    setSelected({});
    await query.refetch();
  }

  if (query.isPending) return <LoadingBlock rows={4} />;
  if (query.isError) return <ErrorState title="Couldn't load catalog" onRetry={() => void query.refetch()} />;

  return (
    <DashboardCard>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Catalog</h2>
        <Button type="button" className="h-11 gap-2 bg-stone-900 text-white hover:bg-stone-800" onClick={() => void handleAdd()}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add item
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 bg-white" onClick={() => void bulkAvailable(true)}>Mark selected available</Button>
        <Button type="button" variant="outline" className="h-9 bg-white" onClick={() => void bulkAvailable(false)}>Mark selected unavailable</Button>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={Sparkles} title="No catalog items yet" description="Add items or import a menu so the assistant can answer." />
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400">
                <th className="px-2 py-2"><span className="sr-only">Select</span></th>
                <th className="px-2 py-2">Name</th>
                <th className="px-2 py-2">Category</th>
                <th className="px-2 py-2">Price</th>
                <th className="px-2 py-2">Tags / allergens</th>
                <th className="px-2 py-2">Available</th>
                <th className="px-2 py-2">Order</th>
                <th className="px-2 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={item.id} className="border-b border-stone-100 last:border-0">
                  <td className="px-2 py-2">
                    <input type="checkbox" aria-label={`Select ${item.name}`} checked={!!selected[item.id]} onChange={(e) => setSelected((s) => ({ ...s, [item.id]: e.target.checked }))} />
                  </td>
                  <td className="px-2 py-2">
                    <Input defaultValue={item.name} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== item.name) void patch(item.id, { name: e.target.value.trim() }); }} aria-label="Name" className="h-10" />
                  </td>
                  <td className="px-2 py-2">
                    <Input defaultValue={item.category ?? ""} onBlur={(e) => void patch(item.id, { category: e.target.value.trim() || null })} aria-label="Category" className="h-10" />
                  </td>
                  <td className="px-2 py-2">
                    <Input type="number" defaultValue={item.price_cents ?? ""} onBlur={(e) => void patch(item.id, { price_cents: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} aria-label="Price in cents" className="h-10 w-24" />
                    <span className="ml-1 text-xs text-stone-400">{formatPrice(item.price_cents, item.currency)}</span>
                  </td>
                  <td className="px-2 py-2 text-xs text-stone-500">
                    <Input defaultValue={item.tags.join(", ")} onBlur={(e) => void patch(item.id, { tags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} aria-label="Tags" className="h-10" />
                  </td>
                  <td className="px-2 py-2">
                    <input type="checkbox" aria-label="Available" checked={item.available} onChange={(e) => void patch(item.id, { available: e.target.checked })} />
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex gap-1">
                      <button type="button" aria-label="Move up" onClick={() => void move(index, -1)} disabled={index === 0} className="rounded p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-30">↑</button>
                      <button type="button" aria-label="Move down" onClick={() => void move(index, 1)} disabled={index === items.length - 1} className="rounded p-1 text-stone-500 hover:bg-stone-100 disabled:opacity-30">↓</button>
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <button type="button" aria-label={`Delete ${item.name}`} onClick={() => setConfirmDelete(item.id)} className="rounded p-1 text-danger hover:bg-danger-soft">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)} title="Delete this item?" description="This removes it from your catalog and the assistant can no longer recommend it." confirmLabel="Delete" onConfirm={() => confirmDelete && void handleDelete(confirmDelete)} busy={false} />
    </DashboardCard>
  );
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function ImportPanel({ businessId }: { businessId: string; businessType: string }) {
  const [mode, setMode] = useState<"text" | "csv" | "pdf" | "image">("text");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<CatalogItemDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = useQuery<CatalogItem[]>({ queryKey: ["dashboard", "catalog", businessId], queryFn: () => listCatalog(businessId), enabled: false });

  async function handleParse() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await parseCatalog({ businessId, text });
      setPreview(result.preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that menu.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await fileToBase64(file);
      const kind = file.type.startsWith("image/") ? "image" : file.type === "application/pdf" ? "pdf" : "csv";
      const result = await parseCatalog({ businessId, file: { kind, media_type: file.type || (kind === "csv" ? "text/csv" : ""), data, filename: file.name } });
      setPreview(result.preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  function updateRow(index: number, patch: Partial<CatalogItemDraft>) {
    setPreview((current) => current ? current.map((row, i) => (i === index ? { ...row, ...patch } : row)) : current);
  }

  async function handleConfirm() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      await confirmImportedCatalog(businessId, preview);
      setPreview(null);
      setText("");
      await query.refetch();
      alert("Imported. Review your catalog.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">Import a menu</h2>
      <p className="mt-1 text-xs text-stone-500">Paste text or upload CSV/PDF/image. We extract items into a reviewable preview; nothing is saved until you confirm.</p>

      <div className="mt-3 flex flex-wrap gap-1">
        {(["text", "csv", "pdf", "image"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`h-9 rounded-control border px-3 text-xs font-medium capitalize ${mode === m ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600"}`}>{m}</button>
        ))}
      </div>

      {mode === "text" ? (
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste your menu here…" className="mt-3 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400" />
      ) : mode === "csv" ? (
        <div className="mt-3"><input type="file" accept=".csv,text/csv" onChange={(e) => void handleFile(e)} className="text-sm" /></div>
      ) : mode === "pdf" ? (
        <div className="mt-3"><input type="file" accept="application/pdf" onChange={(e) => void handleFile(e)} className="text-sm" /></div>
      ) : (
        <div className="mt-3"><input type="file" accept="image/*" onChange={(e) => void handleFile(e)} className="text-sm" /></div>
      )}

      {mode === "text" ? (
        <Button type="button" className="mt-3 h-11 bg-stone-900 text-white hover:bg-stone-800" disabled={busy || !text.trim()} onClick={() => void handleParse()}>{busy ? "Reading…" : "Generate preview"}</Button>
      ) : null}

      {error ? <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p> : null}

      {preview ? (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-stone-950">Review & edit before saving</h3>
          <p className="mt-1 text-xs text-stone-500">Prices left empty where unclear — nothing is invented.</p>
          <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
            {preview.map((row, index) => (
              <div key={index} className="rounded-card border border-stone-200 p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input value={row.name} onChange={(e) => updateRow(index, { name: e.target.value })} placeholder="Name" className="h-10" />
                  <Input value={row.category ?? ""} onChange={(e) => updateRow(index, { category: e.target.value || null })} placeholder="Category" className="h-10" />
                  <Input value={row.description ?? ""} onChange={(e) => updateRow(index, { description: e.target.value || null })} placeholder="Description" className="h-10" />
                  <Input type="number" value={row.price_cents ?? ""} onChange={(e) => updateRow(index, { price_cents: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} placeholder="Price (cents)" className="h-10" />
                </div>
                <button type="button" onClick={() => setPreview((c) => c ? c.filter((_, i) => i !== index) : c)} className="mt-2 text-xs text-danger">Remove row</button>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <Button type="button" className="h-11 bg-stone-900 text-white hover:bg-stone-800" disabled={busy || preview.length === 0} onClick={() => void handleConfirm()}>Confirm & save</Button>
            <Button type="button" variant="outline" className="h-11 bg-white" onClick={() => setPreview(null)}>Discard</Button>
          </div>
        </div>
      ) : null}
    </DashboardCard>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const comma = result.indexOf(",");
      resolve(comma !== -1 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Couldn't read the file."));
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function AssistantSettingsPanel({ businessId }: { businessId: string }) {
  const query = useQuery<AssistantSettings | null>({ queryKey: ["dashboard", "assistant-settings", businessId], queryFn: () => getAssistantSettings(businessId) });
  const { muted } = useSound();
  const [saving, setSaving] = useState(false);
  const current = query.data;
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("Menu assistant");
  const [greeting, setGreeting] = useState("");
  const [extraRules, setExtraRules] = useState("");
  const [allowOrdering, setAllowOrdering] = useState(true);
  const [cap, setCap] = useState("2000");

  // hydrate once from server data
  useEffect(() => {
    if (!current || saving) return;
    setEnabled(current.enabled);
    setName(current.assistant_name ?? "Menu assistant");
    setGreeting(current.greeting ?? "");
    setExtraRules(current.extra_rules ?? "");
    setAllowOrdering(current.allow_ordering !== false);
    setCap(String(current.daily_message_cap ?? 2000));
  }, [current, saving]);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      await upsertAssistantSettings(businessId, {
        enabled,
        assistant_name: name.trim() || "Menu assistant",
        greeting: greeting.trim() || null,
        extra_rules: extraRules.trim() || null,
        allow_ordering: allowOrdering,
        daily_message_cap: Math.max(1, Number(cap) || 2000),
      });
      await query.refetch();
    } finally {
      setSaving(false);
    }
  }

  if (query.isPending) return <LoadingBlock rows={3} />;
  if (query.isError) return <ErrorState title="Couldn't load settings" onRetry={() => void query.refetch()} />;

  return (
    <DashboardCard>
      <div className="space-y-4">
        <Toggle checked={enabled} onChange={setEnabled} label="Enable assistant" description="Show the menu assistant on customer pages." />
        <Field label="Assistant name" htmlFor="assistant-name"><Input id="assistant-name" value={name} onChange={(e) => setName(e.target.value)} className="h-12" /></Field>
        <Field label="Greeting" htmlFor="assistant-greeting"><Input id="assistant-greeting" value={greeting} onChange={(e) => setGreeting(e.target.value)} className="h-12" /></Field>
        <Field label="Extra rules (owner notes)" htmlFor="assistant-rules">
          <textarea id="assistant-rules" value={extraRules} onChange={(e) => setExtraRules(e.target.value)} rows={3} placeholder="e.g. Kitchen closes at 10pm" className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400" />
        </Field>
        <Toggle checked={allowOrdering} onChange={setAllowOrdering} label="Allow ordering" description="Let customers send order requests to staff. No payment." />
        <Field label="Daily message cap" htmlFor="assistant-cap"><Input id="assistant-cap" type="number" min={1} value={cap} onChange={(e) => setCap(e.target.value)} className="h-12" /></Field>
        <p className="text-xs text-stone-400">Sound toggle follows your mute setting ({muted ? "muted" : "on"}).</p>
        <Button type="button" className="h-11 bg-stone-900 text-white hover:bg-stone-800" disabled={saving} onClick={() => void handleSave()}>{saving ? "Saving…" : "Save settings"}</Button>
      </div>
    </DashboardCard>
  );
}

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

function ConversationsPanel({ businessId }: { businessId: string }) {
  const convQuery = useQuery({ queryKey: ["dashboard", "assistant-conversations", businessId], queryFn: () => listConversations(businessId) });
  const insightsQuery = useQuery({ queryKey: ["dashboard", "assistant-insights", businessId], queryFn: () => conversationInsights(businessId) });
  const [openId, setOpenId] = useState<string | null>(null);
  const messagesQuery = useQuery({ queryKey: ["dashboard", "assistant-messages", openId], queryFn: () => listConversationMessages(openId!), enabled: Boolean(openId) });

  if (convQuery.isPending) return <LoadingBlock rows={3} />;
  if (convQuery.isError) return <ErrorState title="Couldn't load conversations" onRetry={() => void convQuery.refetch()} />;

  const convs = convQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <DashboardCard>
          <h2 className="text-base font-semibold tracking-tight text-stone-950">Most asked</h2>
          {(insightsQuery.data?.mostAsked ?? []).length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">No questions yet.</p>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {insightsQuery.data!.mostAsked.map((q, i) => (<li key={i} className="flex justify-between gap-2"><span className="truncate">{q.text}</span><span className="text-stone-400">{q.count}</span></li>))}
            </ul>
          )}
        </DashboardCard>
        <DashboardCard>
          <h2 className="text-base font-semibold tracking-tight text-stone-950">Unanswered</h2>
          {(insightsQuery.data?.unanswered ?? []).length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">Nothing unanswered.</p>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {insightsQuery.data!.unanswered.map((q, i) => (<li key={i} className="truncate text-stone-700">{q.text}</li>))}
            </ul>
          )}
        </DashboardCard>
      </div>

      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Recent chats</h2>
        {convs.length === 0 ? (
          <EmptyState icon={Sparkles} title="No conversations yet" description="When customers ask the assistant, chats appear here." />
        ) : (
          <ul className="mt-3 space-y-2">
            {convs.map((conv) => (
              <li key={conv.id} className="rounded-control border border-stone-100 bg-stone-50 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="text-sm font-medium text-stone-900 hover:underline" onClick={() => setOpenId(openId === conv.id ? null : conv.id)}>{conv.message_count} messages · {new Date(conv.started_at).toLocaleString()}</button>
                  <button type="button" aria-label="Delete conversation" onClick={() => { void deleteConversation(conv.id).then(() => convQuery.refetch()); }} className="rounded p-1 text-danger hover:bg-danger-soft"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                </div>
                {openId === conv.id ? (
                  <div className="mt-2 space-y-1 border-t border-stone-200 pt-2 text-xs">
                    {(messagesQuery.data ?? []).map((m) => (<p key={m.id} className={m.role === "user" ? "text-stone-900" : "text-stone-500"}><span className="font-semibold">{m.role === "user" ? "Customer" : "Assistant"}:</span> {m.content}</p>))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requests inbox
// ---------------------------------------------------------------------------

function RequestsInbox({ businessId }: { businessId: string }) {
  const ordersQuery = useQuery<OrderRequest[]>({ queryKey: ["dashboard", "order-requests", businessId], queryFn: () => listOrderRequests(businessId) });
  const bookingsQuery = useQuery<BookingRequest[]>({ queryKey: ["dashboard", "booking-requests", businessId], queryFn: () => listBookingRequests(businessId) });
  const { play } = useSound();
  const orders = ordersQuery.data ?? [];
  const bookings = bookingsQuery.data ?? [];

  return (
    <div className="space-y-4">
      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Order requests</h2>
        <p className="mt-1 text-xs text-stone-500">No payment. Confirm with staff.</p>
        {ordersQuery.isPending ? <LoadingBlock rows={2} /> : orders.length === 0 ? <EmptyState icon={Sparkles} title="No order requests" description="Orders sent to staff will show up here." /> : (
          <ul className="mt-3 space-y-2">
            {orders.map((order) => (
              <li key={order.id} className="rounded-control border border-stone-100 bg-stone-50 px-3 py-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-stone-900">{order.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</p>
                    {order.note ? <p className="mt-0.5 text-xs text-stone-500">{order.note}</p> : null}
                    <p className="mt-0.5 text-xs text-stone-400">{new Date(order.created_at).toLocaleString()}</p>
                  </div>
                  <StatusPill tone={order.status === "new" ? "warning" : order.status === "done" ? "neutral" : "info"}>{order.status}</StatusPill>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {order.status === "new" ? <button type="button" onClick={() => { play("tap"); void updateOrderStatus(order.id, "acknowledged").then(() => ordersQuery.refetch()); }} className="h-9 rounded-control border border-stone-200 bg-white px-3 text-xs font-medium">Acknowledge</button> : null}
                  {order.status !== "done" ? <button type="button" onClick={() => void updateOrderStatus(order.id, "done").then(() => ordersQuery.refetch())} className="h-9 rounded-control border border-stone-200 bg-white px-3 text-xs font-medium">Done</button> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>

      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Booking requests</h2>
        {bookingsQuery.isPending ? <LoadingBlock rows={2} /> : bookings.length === 0 ? <EmptyState icon={Sparkles} title="No booking requests" description="Service requests will show up here." /> : (
          <ul className="mt-3 space-y-2">
            {bookings.map((b) => (
              <li key={b.id} className="rounded-control border border-stone-100 bg-stone-50 px-3 py-3 text-sm">
                <p className="font-medium text-stone-900">{b.contact_name ?? "Customer"}</p>
                <p className="mt-0.5 text-xs text-stone-500">{b.contact_phone ?? ""}{b.preferred_time ? ` · ${b.preferred_time}` : ""}{b.note ? ` · ${b.note}` : ""}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["contacted", "confirmed", "declined"] as const).map((s) => (
                    <button key={s} type="button" onClick={() => void updateBookingStatus(b.id, s).then(() => bookingsQuery.refetch())} className="h-9 rounded-control border border-stone-200 bg-white px-3 text-xs font-medium capitalize">{s}</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}
