import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Ban, CheckCircle2, Plus, RotateCcw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  addSuperInvoice,
  dateTime,
  getSuperBusiness,
  money,
  shortDate,
  statusLabel,
  updateSuperBusiness,
} from "@/lib/superadmin";
import { Badge, ErrorNote, LoadingRows, PageHeader, Panel, PlanBadge, StatCard, Td, Th } from "@/pages/super/SuperUi";

type Tab = "overview" | "subscription" | "customers" | "invoices";
const TABS: Array<{ key: Tab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "subscription", label: "Subscription" },
  { key: "customers", label: "Customers" },
  { key: "invoices", label: "Invoices" },
];

function toDateInput(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : "";
}
function fromDateInput(value: string): string | null {
  return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : null;
}

export default function SuperBusinessDetail() {
  const { businessId } = useParams<{ businessId: string }>();
  const query = useQuery({
    queryKey: ["super", "business", businessId],
    queryFn: () => getSuperBusiness(businessId!),
    enabled: Boolean(businessId),
  });
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const data = query.data;
  const business = data?.business;
  const sub = data?.subscription ?? null;

  const [form, setForm] = useState({
    planKey: "",
    status: "active",
    billingCycle: "monthly",
    trialEnds: "",
    periodStart: "",
    periodEnd: "",
    cancelAtPeriodEnd: false,
    notes: "",
  });

  useEffect(() => {
    if (!sub) return;
    setForm({
      planKey: sub.plan_key ?? "",
      status: sub.status ?? "active",
      billingCycle: sub.billing_cycle ?? "monthly",
      trialEnds: toDateInput(sub.trial_ends_at),
      periodStart: toDateInput(sub.current_period_start),
      periodEnd: toDateInput(sub.current_period_end),
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
      notes: sub.notes ?? "",
    });
  }, [sub]);

  async function refresh() {
    await query.refetch();
  }

  async function run(key: string, action: () => Promise<unknown>, success: string) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await refresh();
      toast.success(success);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Request failed";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  async function toggleSuspension() {
    if (!business) return;
    if (!business.suspended && !window.confirm(`Suspend ${business.name}? Customer pages keep their 14-day grace.`)) return;
    await run(
      "suspension",
      () =>
        updateSuperBusiness({
          business_id: business.id,
          action: business.suspended ? "unsuspend" : "suspend",
        }),
      business.suspended ? "Business unsuspended" : "Business suspended",
    );
  }

  async function saveSubscription() {
    if (!business) return;
    await run(
      "save-subscription",
      () =>
        updateSuperBusiness({
          business_id: business.id,
          action: "update_subscription",
          plan_key: form.planKey || undefined,
          status: form.status,
          billing_cycle: form.billingCycle,
          trial_ends_at: fromDateInput(form.trialEnds),
          current_period_start: fromDateInput(form.periodStart),
          current_period_end: fromDateInput(form.periodEnd),
          cancel_at_period_end: form.cancelAtPeriodEnd,
          notes: form.notes.trim() ? form.notes.trim() : null,
        }),
      "Subscription saved",
    );
  }

  if (query.isPending) return <LoadingRows rows={6} />;
  if (query.isError || !data || !business) {
    return (
      <div>
        <ErrorNote>Could not load this business. {String((query.error as Error)?.message ?? "")}</ErrorNote>
        <Link to="/super/businesses" className="mt-4 inline-block text-sm font-semibold text-stone-900 underline">
          Back to businesses
        </Link>
      </div>
    );
  }

  return (
    <div>
      <Link to="/super/businesses" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Businesses
      </Link>

      <PageHeader
        title={business.name}
        description={`${business.slug} · ${business.business_type} · created ${shortDate(business.created_at)}`}
        actions={
          <>
            <PlanBadge planKey={sub?.plan_key ?? null} name={data.plan?.name ?? null} />
            <Badge tone={sub?.status ?? undefined}>{statusLabel(sub?.status)}</Badge>
            {business.suspended ? <Badge tone="past_due">Suspended</Badge> : null}
            <Button
              type="button"
              variant={business.suspended ? "default" : "outline"}
              className="h-9"
              disabled={busy !== null}
              onClick={() => void toggleSuspension()}
            >
              {business.suspended ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
              {business.suspended ? "Unsuspend" : "Suspend"}
            </Button>
          </>
        }
      />

      {error ? <div className="mb-4"><ErrorNote>{error}</ErrorNote></div> : null}

      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={
              "h-8 rounded-lg px-3 text-xs font-semibold transition-colors " +
              (tab === item.key ? "bg-stone-950 text-white" : "text-stone-500 hover:bg-stone-100 hover:text-stone-900")
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Customers" value={data.counts.customers} tone="blue" />
            <StatCard label="QR locations" value={data.counts.qr_codes} tone="stone" />
            <StatCard label="Scans" value={data.counts.scans} tone="amber" />
            <StatCard label="Rewards redeemed" value={`${data.counts.rewards_redeemed} / ${data.counts.rewards_issued}`} tone="emerald" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel className="p-4">
              <p className="mb-3 text-sm font-semibold text-stone-950">Business details</p>
              <dl className="space-y-2 text-xs">
                <Row label="Brand color">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-4 w-4 rounded border border-stone-200" style={{ backgroundColor: String(business.brand_color ?? "#1C1917") }} />
                    <span className="font-mono text-stone-600">{String(business.brand_color ?? "—")}</span>
                  </span>
                </Row>
                <Row label="Timezone">{business.timezone ?? "—"}</Row>
                <Row label="SMS enabled">{business.sms_enabled ? "Yes" : "No"}</Row>
                <Row label="Email enabled">{business.email_enabled ? "Yes" : "No"}</Row>
                <Row label="Owner email">{business.owner_email ?? "—"}</Row>
                <Row label="Suspended at">{business.suspended_at ? dateTime(business.suspended_at) : "—"}</Row>
              </dl>
            </Panel>

            <Panel className="p-4">
              <p className="mb-3 text-sm font-semibold text-stone-950">Usage this period</p>
              {data.usage[0] ? (
                <dl className="space-y-2 text-xs">
                  <Row label="Period">{shortDate(data.usage[0].period_start)} – {shortDate(data.usage[0].period_end)}</Row>
                  <Row label="SMS sent">{data.usage[0].sms_sent}</Row>
                  <Row label="Email sent">{data.usage[0].email_sent}</Row>
                  <Row label="SMS credits granted">{data.usage[0].sms_credits_granted}</Row>
                  <Row label="SMS top-up credits">{data.usage[0].sms_credits_topup}</Row>
                </dl>
              ) : (
                <p className="text-xs text-stone-500">No usage row for this business yet.</p>
              )}
            </Panel>
          </div>
        </div>
      ) : null}

      {tab === "subscription" ? (
        <Panel className="p-4">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-stone-950">Subscription</p>
              <p className="text-xs text-stone-500">
                Plan entitlements come from the plan&apos;s limits. Stripe remains the source of truth for real payments.
              </p>
            </div>
            <Button type="button" className="h-9" disabled={busy !== null} onClick={() => void saveSubscription()}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {busy === "save-subscription" ? "Saving…" : "Save"}
            </Button>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Field label="Plan">
              <select
                value={form.planKey}
                onChange={(event) => setForm({ ...form, planKey: event.target.value })}
                className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm"
              >
                {data.plans.map((plan) => (
                  <option key={plan.key} value={plan.key}>
                    {plan.name} ({plan.key}){plan.active ? "" : " — inactive"}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Status">
              <select
                value={form.status}
                onChange={(event) => setForm({ ...form, status: event.target.value })}
                className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm"
              >
                {["trialing", "active", "past_due", "canceled", "paused"].map((status) => (
                  <option key={status} value={status}>{statusLabel(status)}</option>
                ))}
              </select>
            </Field>

            <Field label="Billing cycle">
              <select
                value={form.billingCycle}
                onChange={(event) => setForm({ ...form, billingCycle: event.target.value })}
                className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm"
              >
                {["monthly", "yearly", "manual"].map((cycle) => (
                  <option key={cycle} value={cycle}>{cycle}</option>
                ))}
              </select>
            </Field>

            <Field label="Trial ends">
              <Input type="date" value={form.trialEnds} onChange={(event) => setForm({ ...form, trialEnds: event.target.value })} className="h-10" />
            </Field>
            <Field label="Period start">
              <Input type="date" value={form.periodStart} onChange={(event) => setForm({ ...form, periodStart: event.target.value })} className="h-10" />
            </Field>
            <Field label="Period end">
              <Input type="date" value={form.periodEnd} onChange={(event) => setForm({ ...form, periodEnd: event.target.value })} className="h-10" />
            </Field>
          </div>

          <label className="mt-4 inline-flex items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={form.cancelAtPeriodEnd}
              onChange={(event) => setForm({ ...form, cancelAtPeriodEnd: event.target.checked })}
              className="h-4 w-4 rounded border-stone-300"
            />
            Cancel at period end
          </label>

          <Field label="Internal notes" className="mt-4">
            <textarea
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              rows={3}
              className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
              placeholder="Support context, manual agreement, etc."
            />
          </Field>

          <div className="mt-4 rounded-lg bg-stone-50 p-3 text-xs text-stone-500">
            <p>Stripe customer: <span className="font-mono">{sub?.stripe_customer_id ?? "—"}</span></p>
            <p>Grace period ends: {sub?.grace_period_ends_at ? dateTime(sub.grace_period_ends_at) : "—"}</p>
            <p>Customer-facing grace until: {sub?.customer_grace_until ? dateTime(sub.customer_grace_until) : "—"}</p>
          </div>
        </Panel>
      ) : null}

      {tab === "customers" ? (
        <Panel className="overflow-hidden">
          <div className="border-b border-stone-100 px-4 py-3">
            <p className="text-sm font-semibold text-stone-950">Customers</p>
            <p className="text-xs text-stone-500">Last 100. Phone and email are not returned in this view.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="border-b border-stone-100 bg-stone-50/60">
                <tr><Th>First name</Th><Th>Visits</Th><Th>Last seen</Th><Th>Joined</Th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data.customers.map((customer) => (
                  <tr key={customer.id}>
                    <Td>{customer.first_name}</Td>
                    <Td className="tabular-nums">{customer.visit_count}</Td>
                    <Td className="text-stone-500">{customer.last_visit_at ? shortDate(customer.last_visit_at) : customer.last_seen_at ? shortDate(customer.last_seen_at) : "—"}</Td>
                    <Td className="text-stone-500">{shortDate(customer.created_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.customers.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No customers yet.</p> : null}
        </Panel>
      ) : null}

      {tab === "invoices" ? (
        <InvoicesPanel
          businessId={business.id}
          invoices={data.invoices}
          busy={busy}
          onMarkPaid={(invoiceId) => run(`paid-${invoiceId}`, () => addSuperInvoice({ action: "mark_paid", invoice_id: invoiceId }), "Invoice marked paid")}
          onVoid={(invoiceId) => run(`void-${invoiceId}`, () => addSuperInvoice({ action: "void", invoice_id: invoiceId }), "Invoice voided")}
          onCreated={(input) => run("create-invoice", () => addSuperInvoice(input), "Invoice created")}
        />
      ) : null}
    </div>
  );
}

function InvoicesPanel({
  businessId,
  invoices,
  busy,
  onMarkPaid,
  onVoid,
  onCreated,
}: {
  businessId: string;
  invoices: Array<{ id: string; amount_cents: number; currency: string; status: string; due_at: string | null; paid_at: string | null; invoice_number: string | null; notes: string | null; created_at: string }>;
  busy: string | null;
  onMarkPaid: (invoiceId: string) => Promise<void>;
  onVoid: (invoiceId: string) => Promise<void>;
  onCreated: (input: Record<string, unknown>) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [markPaid, setMarkPaid] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit() {
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents < 0) {
      setLocalError("Enter a valid amount.");
      return;
    }
    setLocalError(null);
    await onCreated({
      action: "create",
      business_id: businessId,
      amount_cents: cents,
      currency: "USD",
      due_at: fromDateInput(dueDate),
      notes: notes.trim() || null,
      mark_paid: markPaid,
    });
    setOpen(false);
    setAmount("");
    setDueDate("");
    setNotes("");
    setMarkPaid(false);
  }

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-stone-950">Invoices</p>
          <p className="text-xs text-stone-500">Manual/platform ledger. Stripe invoices stay in Stripe.</p>
        </div>
        <Button type="button" className="h-9" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add invoice
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-stone-100 bg-stone-50/60">
            <tr><Th>Number</Th><Th>Amount</Th><Th>Status</Th><Th>Due</Th><Th>Paid</Th><Th>Notes</Th><Th /></tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {invoices.map((invoice) => (
              <tr key={invoice.id}>
                <Td className="font-mono text-[11px]">{invoice.invoice_number ?? invoice.id.slice(0, 8)}</Td>
                <Td className="tabular-nums">{money(invoice.amount_cents)}</Td>
                <Td><Badge tone={invoice.status}>{invoice.status}</Badge></Td>
                <Td className="text-stone-500">{shortDate(invoice.due_at)}</Td>
                <Td className="text-stone-500">{shortDate(invoice.paid_at)}</Td>
                <Td className="max-w-[220px] truncate text-stone-500">{invoice.notes ?? "—"}</Td>
                <Td>
                  <div className="flex gap-1">
                    {invoice.status !== "paid" && invoice.status !== "void" ? (
                      <button type="button" disabled={busy !== null} onClick={() => void onMarkPaid(invoice.id)} className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold hover:bg-stone-50 disabled:opacity-50">
                        Mark paid
                      </button>
                    ) : null}
                    {invoice.status !== "paid" && invoice.status !== "void" ? (
                      <button type="button" disabled={busy !== null} onClick={() => void onVoid(invoice.id)} className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-stone-50 disabled:opacity-50">
                        Void
                      </button>
                    ) : null}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {invoices.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No invoices yet.</p> : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add invoice</DialogTitle>
            <DialogDescription>Create a manual invoice for this business.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="Amount (USD)">
              <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="49.00" />
            </Field>
            <Field label="Due date">
              <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </Field>
            <Field label="Notes">
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm" placeholder="Optional context" />
            </Field>
            <label className="inline-flex items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" checked={markPaid} onChange={(event) => setMarkPaid(event.target.checked)} className="h-4 w-4 rounded border-stone-300" />
              Mark paid immediately
            </label>
            {localError ? <ErrorNote>{localError}</ErrorNote> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" className="h-10" disabled={busy !== null} onClick={() => void submit()}>Create invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-stone-500">{label}</dt>
      <dd className="text-right font-medium text-stone-900">{children}</dd>
    </div>
  );
}

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={"block " + className}>
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">{label}</span>
      {children}
    </label>
  );
}
