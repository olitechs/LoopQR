import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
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
import { addSuperInvoice, getSuperInvoices, money, shortDate } from "@/lib/superadmin";
import { Badge, ErrorNote, LoadingRows, PageHeader, Panel, Td, Th } from "@/pages/super/SuperUi";

function fromDateInput(value: string): string | null {
  return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : null;
}

export default function SuperInvoices() {
  const query = useQuery({ queryKey: ["super", "invoices"], queryFn: getSuperInvoices });
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const invoices = useMemo(() => {
    const rows = query.data?.invoices ?? [];
    return status === "all" ? rows : rows.filter((invoice) => invoice.status === status);
  }, [query.data?.invoices, status]);

  async function act(key: string, input: Record<string, unknown>, success: string) {
    setBusy(key);
    try {
      await addSuperInvoice(input);
      await query.refetch();
      toast.success(success);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Request failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Manual/platform invoice ledger. Stripe invoices stay in Stripe."
        actions={
          <Button type="button" className="h-9" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add invoice
          </Button>
        }
      />

      <div className="mb-4 flex items-center gap-2">
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-sm"
        >
          {["all", "open", "paid", "draft", "void", "uncollectable"].map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <span className="text-xs text-stone-500">{invoices.length} invoices</span>
      </div>

      {query.isPending ? <LoadingRows rows={5} /> : null}
      {query.isError ? <ErrorNote>Could not load invoices. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {query.data ? (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-stone-100 bg-stone-50/60">
                <tr>
                  <Th>Number</Th>
                  <Th>Business</Th>
                  <Th>Amount</Th>
                  <Th>Status</Th>
                  <Th>Due</Th>
                  <Th>Paid</Th>
                  <Th>Notes</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-stone-50">
                    <Td className="font-mono text-[11px]">{invoice.invoice_number ?? invoice.id.slice(0, 8)}</Td>
                    <Td>
                      <span className="block font-medium text-stone-900">{invoice.business?.name ?? "—"}</span>
                      <span className="block text-[11px] text-stone-400">{invoice.business?.slug ?? ""}</span>
                    </Td>
                    <Td className="tabular-nums">{money(invoice.amount_cents)}</Td>
                    <Td><Badge tone={invoice.status}>{invoice.status}</Badge></Td>
                    <Td className="text-stone-500">{shortDate(invoice.due_at)}</Td>
                    <Td className="text-stone-500">{shortDate(invoice.paid_at)}</Td>
                    <Td className="max-w-[240px] truncate text-stone-500">{invoice.notes ?? "—"}</Td>
                    <Td>
                      <div className="flex gap-1">
                        {invoice.status !== "paid" && invoice.status !== "void" ? (
                          <>
                            <button type="button" disabled={busy !== null} onClick={() => void act(`paid-${invoice.id}`, { action: "mark_paid", invoice_id: invoice.id }, "Invoice marked paid")} className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold hover:bg-stone-50 disabled:opacity-50">
                              Mark paid
                            </button>
                            <button type="button" disabled={busy !== null} onClick={() => void act(`void-${invoice.id}`, { action: "void", invoice_id: invoice.id }, "Invoice voided")} className="rounded-md border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-stone-50 disabled:opacity-50">
                              Void
                            </button>
                          </>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invoices.length === 0 ? <p className="px-4 py-8 text-center text-sm text-stone-500">No invoices match that filter.</p> : null}
        </Panel>
      ) : null}

      <CreateInvoiceDialog
        open={open}
        onOpenChange={setOpen}
        businesses={query.data?.businesses ?? []}
        busy={busy}
        onCreate={(input) => act("create", input, "Invoice created")}
      />
    </div>
  );
}

function CreateInvoiceDialog({
  open,
  onOpenChange,
  businesses,
  busy,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businesses: Array<{ id: string; name: string; slug: string }>;
  busy: string | null;
  onCreate: (input: Record<string, unknown>) => Promise<void>;
}) {
  const [businessId, setBusinessId] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [markPaid, setMarkPaid] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!businessId) {
      setError("Choose a business.");
      return;
    }
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents < 0 || amount === "") {
      setError("Enter a valid amount.");
      return;
    }
    setError(null);
    await onCreate({
      action: "create",
      business_id: businessId,
      amount_cents: cents,
      currency: "USD",
      due_at: fromDateInput(dueDate),
      notes: notes.trim() || null,
      mark_paid: markPaid,
    });
    onOpenChange(false);
    setBusinessId("");
    setAmount("");
    setDueDate("");
    setNotes("");
    setMarkPaid(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add invoice</DialogTitle>
          <DialogDescription>Create a manual invoice and optionally mark it paid.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">Business</span>
            <select value={businessId} onChange={(event) => setBusinessId(event.target.value)} className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm">
              <option value="">Choose a business…</option>
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>{business.name} ({business.slug})</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">Amount (USD)</span>
            <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="49.00" />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">Due date</span>
            <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">Notes</span>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm" placeholder="Optional context" />
          </label>

          <label className="inline-flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={markPaid} onChange={(event) => setMarkPaid(event.target.checked)} className="h-4 w-4 rounded border-stone-300" />
            Mark paid immediately
          </label>

          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" className="h-10" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" className="h-10" disabled={busy !== null} onClick={() => void submit()}>Create invoice</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
