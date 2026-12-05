import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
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
import { listPlans, manageSuperPlan, money, type SuperPlan } from "@/lib/superadmin";
import { Badge, ErrorNote, LoadingRows, PageHeader, Panel, Td, Th } from "@/pages/super/SuperUi";

const FEATURES = ["ai_assistant", "referrals", "pos", "review_routing", "csv_export"];

type PlanForm = {
  key: string;
  name: string;
  monthly: string;
  yearly: string;
  locations: string;
  sms: string;
  customers: string;
  features: string[];
  active: boolean;
  stripeMonthly: string;
  stripeYearly: string;
};

const EMPTY_FORM: PlanForm = {
  key: "",
  name: "",
  monthly: "0",
  yearly: "0",
  locations: "",
  sms: "0",
  customers: "",
  features: [],
  active: true,
  stripeMonthly: "",
  stripeYearly: "",
};

export default function SuperPlans() {
  const query = useQuery({ queryKey: ["super", "plans"], queryFn: listPlans });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SuperPlan | null>(null);
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        key: editing.key,
        name: editing.name,
        monthly: String(editing.price_monthly_cents / 100),
        yearly: String(editing.price_yearly_cents / 100),
        locations: editing.limits.locations == null ? "" : String(editing.limits.locations),
        sms: String(editing.limits.sms_credits_monthly ?? 0),
        customers: editing.limits.customers_max == null ? "" : String(editing.limits.customers_max),
        features: editing.limits.features ?? [],
        active: editing.active,
        stripeMonthly: editing.stripe_price_monthly_id ?? "",
        stripeYearly: editing.stripe_price_yearly_id ?? "",
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setError(null);
  }, [open, editing]);

  function startCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setOpen(true);
  }

  function startEdit(plan: SuperPlan) {
    setEditing(plan);
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim() || !form.key.trim()) {
      setError("Name and key are required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const limits = {
        locations: form.locations.trim() === "" ? null : Number(form.locations),
        sms_credits_monthly: Number(form.sms || "0"),
        customers_max: form.customers.trim() === "" ? null : Number(form.customers),
        features: form.features,
      };
      const plan = {
        key: form.key.trim(),
        name: form.name.trim(),
        price_monthly_cents: Math.round(Number(form.monthly || "0") * 100),
        price_yearly_cents: Math.round(Number(form.yearly || "0") * 100),
        stripe_price_monthly_id: form.stripeMonthly.trim() || null,
        stripe_price_yearly_id: form.stripeYearly.trim() || null,
        limits,
        active: form.active,
      };

      if (editing) {
        await manageSuperPlan({ action: "update", plan_key: editing.key, plan });
        toast.success("Plan updated");
      } else {
        await manageSuperPlan({ action: "create", plan_key: plan.key, plan });
        toast.success("Plan created");
      }
      setOpen(false);
      await query.refetch();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save plan";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(plan: SuperPlan) {
    try {
      await manageSuperPlan({ action: "set_active", plan_key: plan.key, active: !plan.active });
      await query.refetch();
      toast.success(plan.active ? "Plan deactivated" : "Plan activated");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not update plan");
    }
  }

  return (
    <div>
      <PageHeader
        title="Plans"
        description="Pricing and entitlements. Limits drive server-side enforcement."
        actions={
          <Button type="button" className="h-9" onClick={startCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New plan
          </Button>
        }
      />

      {query.isPending ? <LoadingRows rows={4} /> : null}
      {query.isError ? <ErrorNote>Could not load plans. {String((query.error as Error)?.message ?? "")}</ErrorNote> : null}

      {query.data ? (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="border-b border-stone-100 bg-stone-50/60">
                <tr>
                  <Th>Plan</Th>
                  <Th>Key</Th>
                  <Th>Monthly</Th>
                  <Th>Yearly</Th>
                  <Th>Locations</Th>
                  <Th>SMS</Th>
                  <Th>Customers</Th>
                  <Th>Features</Th>
                  <Th>Active</Th>
                  <Th />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {query.data.map((plan) => (
                  <tr key={plan.key} className="hover:bg-stone-50">
                    <Td className="font-medium text-stone-950">{plan.name}</Td>
                    <Td className="font-mono text-[11px] text-stone-500">{plan.key}</Td>
                    <Td className="tabular-nums">{money(plan.price_monthly_cents)}</Td>
                    <Td className="tabular-nums">{money(plan.price_yearly_cents, { yearly: true })}</Td>
                    <Td>{plan.limits.locations == null ? "Unlimited" : plan.limits.locations}</Td>
                    <Td className="tabular-nums">{plan.limits.sms_credits_monthly ?? 0}</Td>
                    <Td>{plan.limits.customers_max == null ? "Unlimited" : plan.limits.customers_max}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        {(plan.limits.features ?? []).length === 0 ? <span className="text-stone-400">—</span> : null}
                        {(plan.limits.features ?? []).map((feature) => (
                          <Badge key={feature}>{feature}</Badge>
                        ))}
                      </div>
                    </Td>
                    <Td>
                      <button type="button" onClick={() => void toggleActive(plan)}>
                        <Badge tone={plan.active ? "active" : "void"}>{plan.active ? "active" : "inactive"}</Badge>
                      </button>
                    </Td>
                    <Td>
                      <button type="button" onClick={() => startEdit(plan)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-900 underline-offset-4 hover:underline">
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Edit
                      </button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit plan" : "New plan"}</DialogTitle>
            <DialogDescription>
              Limits are enforced by Edge Functions and database triggers. Monthly and yearly prices are in USD.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Growth" />
            </Field>
            <Field label="Key">
              <Input
                value={form.key}
                onChange={(event) => setForm({ ...form, key: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") })}
                placeholder="growth"
                disabled={Boolean(editing)}
                className="font-mono"
              />
            </Field>
            <Field label="Monthly (USD)">
              <Input type="number" min="0" step="0.01" value={form.monthly} onChange={(event) => setForm({ ...form, monthly: event.target.value })} />
            </Field>
            <Field label="Yearly (USD)">
              <Input type="number" min="0" step="0.01" value={form.yearly} onChange={(event) => setForm({ ...form, yearly: event.target.value })} />
            </Field>
            <Field label="QR locations limit">
              <Input type="number" min="0" value={form.locations} onChange={(event) => setForm({ ...form, locations: event.target.value })} placeholder="Blank = unlimited" />
            </Field>
            <Field label="SMS credits / month">
              <Input type="number" min="0" value={form.sms} onChange={(event) => setForm({ ...form, sms: event.target.value })} />
            </Field>
            <Field label="Customers limit">
              <Input type="number" min="0" value={form.customers} onChange={(event) => setForm({ ...form, customers: event.target.value })} placeholder="Blank = unlimited" />
            </Field>
            <Field label="Stripe monthly price ID">
              <Input value={form.stripeMonthly} onChange={(event) => setForm({ ...form, stripeMonthly: event.target.value })} placeholder="price_..." className="font-mono text-xs" />
            </Field>
            <Field label="Stripe yearly price ID">
              <Input value={form.stripeYearly} onChange={(event) => setForm({ ...form, stripeYearly: event.target.value })} placeholder="price_..." className="font-mono text-xs" />
            </Field>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Features</p>
            <div className="flex flex-wrap gap-2">
              {FEATURES.map((feature) => {
                const checked = form.features.includes(feature);
                return (
                  <label key={feature} className="inline-flex items-center gap-2 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-700">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          features: event.target.checked
                            ? [...form.features, feature]
                            : form.features.filter((item) => item !== feature),
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-stone-300"
                    />
                    {feature}
                  </label>
                );
              })}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} className="h-4 w-4 rounded border-stone-300" />
            Active (visible to businesses)
          </label>

          {error ? <ErrorNote>{error}</ErrorNote> : null}

          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" className="h-10" disabled={busy} onClick={() => void save()}>
              {busy ? "Saving…" : editing ? "Save changes" : "Create plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-400">{label}</span>
      {children}
    </label>
  );
}
