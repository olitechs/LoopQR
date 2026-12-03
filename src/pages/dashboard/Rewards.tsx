import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
  StatusPill,
} from "@/components/dashboard/ui";
import { RewardCard } from "@/components/rewards/RewardCard";
import { useAuth } from "@/lib/auth/AuthProvider";
import { listIssuedRewards, listRewardTemplates, updateRewardTemplate } from "@/lib/dashboard/api";
import type { IssuedRewardRow, RewardTemplateRow } from "@/lib/dashboard/types";
import type { RewardStatus } from "@/lib/rewards";
import { supabase } from "@/lib/supabase";

const REWARD_TYPES = [
  { value: "free_item", label: "Free item" },
  { value: "percent", label: "Percent off" },
  { value: "amount", label: "Amount off" },
  { value: "custom", label: "Custom" },
] as const;

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function Rewards() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const templatesQuery = useQuery<RewardTemplateRow[]>({
    queryKey: ["dashboard", "reward-templates", businessId],
    queryFn: () => listRewardTemplates(businessId!),
    enabled: Boolean(businessId),
  });

  const issuedQuery = useQuery<IssuedRewardRow[]>({
    queryKey: ["dashboard", "issued-rewards", businessId],
    queryFn: () => listIssuedRewards(businessId!),
    enabled: Boolean(businessId),
  });

  const [statusFilter, setStatusFilter] = useState<"all" | RewardStatus>("all");
  const [preview, setPreview] = useState<RewardTemplateRow | null>(null);

  const templates = templatesQuery.data ?? [];
  const issued = issuedQuery.data ?? [];

  const activeIssued = statusFilter === "all" ? issued : issued.filter((row) => row.status === statusFilter);

  function startEdit(template: RewardTemplateRow) {
    setPreview(template);
  }

  const busy = templatesQuery.isPending || issuedQuery.isPending;
  const error = templatesQuery.isError || issuedQuery.isError;

  const previewBusiness = businessId
    ? {
        name: activeMembership?.business?.name ?? "Your business",
        logo_url: activeMembership?.business?.logo_url ?? null,
        brand_color: activeMembership?.business?.brand_color ?? "#1C1917",
      }
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
            Rewards
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            Reward templates and the rewards members have earned.
          </p>
        </div>
        <Button
          type="button"
          className="h-11 bg-stone-900 text-white hover:bg-stone-800"
          onClick={() => {
            const draft: RewardTemplateRow = {
              id: "new",
              business_id: businessId ?? "",
              title: "Free coffee",
              description: null,
              type: "free_item",
              value: null,
              valid_days: 14,
              terms: null,
              active: true,
              created_at: new Date().toISOString(),
            };
            setPreview(draft);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New reward
        </Button>
      </div>

      {busy ? <LoadingBlock rows={3} /> : null}
      {error ? (
        <ErrorState
          title="Couldn't load rewards"
          description="Check the connection and try again."
          onRetry={() => {
            void templatesQuery.refetch();
            void issuedQuery.refetch();
          }}
        />
      ) : null}

      {!busy && !error ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">
              Templates
            </h2>
            {templates.length === 0 ? (
              <EmptyState
                icon={Gift}
                title="No reward templates yet"
                description="Create your first reward to start building repeat visits."
              />
            ) : (
              <ul className="mt-4 space-y-3">
                {templates.map((template) => (
                  <li
                    key={template.id}
                    className="rounded-card border border-stone-200 bg-white p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-stone-900">
                          {template.title}
                        </p>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {REWARD_TYPES.find((option) => option.value === template.type)?.label ??
                            template.type}
                          {template.value != null ? ` · ${template.value}` : ""}{" "}
                          · Valid {template.valid_days} days
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 bg-white"
                        onClick={() => startEdit(template)}
                      >
                        Edit
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>

          <TemplateEditor
            template={preview}
            business={previewBusiness}
            onChange={setPreview}
            onClose={() => setPreview(null)}
            onSaved={() => templatesQuery.refetch()}
          />
        </div>
      ) : null}

      <DashboardCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold tracking-tight text-stone-950">
            Issued rewards
          </h2>
          <div className="flex flex-wrap gap-2">
            {(["all", "active", "redeemed", "expired"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                aria-pressed={statusFilter === status}
                className={`h-9 rounded-full border px-3 text-xs font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${
                  statusFilter === status
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                }`}
              >
                {status === "all" ? "All" : status}
              </button>
            ))}
          </div>
        </div>

        {activeIssued.length === 0 ? (
          <EmptyState
            icon={Gift}
            title="No rewards issued yet"
            description="When customers claim rewards, they'll show up here."
          />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400">
                  <th className="px-2 py-2">Reward</th>
                  <th className="px-2 py-2">Customer</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Expires</th>
                  <th className="px-2 py-2">Redeemed</th>
                </tr>
              </thead>
              <tbody>
                {activeIssued.map((row) => (
                  <tr key={row.id} className="border-b border-stone-100 last:border-0">
                    <td className="px-2 py-3">
                      <p className="font-medium text-stone-900">{row.template_title ?? "Reward"}</p>
                      <p className="font-mono text-xs text-stone-500">{row.code}</p>
                    </td>
                    <td className="px-2 py-3">{row.customer_first_name ?? "Customer"}</td>
                    <td className="px-2 py-3">
                      <StatusPill
                        tone={
                          row.status === "active"
                            ? "success"
                            : row.status === "redeemed"
                              ? "neutral"
                              : "danger"
                        }
                      >
                        {row.status}
                      </StatusPill>
                    </td>
                    <td className="px-2 py-3">{formatDate(row.expires_at)}</td>
                    <td className="px-2 py-3">{formatDate(row.redeemed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardCard>
    </div>
  );
}


function TemplateEditor({
  template,
  business,
  onChange,
  onClose,
  onSaved,
}: {
  template: RewardTemplateRow | null;
  business: { name: string; logo_url: string | null; brand_color: string } | null;
  onChange: (template: RewardTemplateRow) => void;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!template) {
    return (
      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">Preview</h2>
        <p className="mt-4 text-sm text-stone-500">Choose a template to edit and see the live reward card preview.</p>
      </DashboardCard>
    );
  }

  const current = template;
  const update = (patch: Partial<RewardTemplateRow>) => onChange({ ...current, ...patch });

  const previewReward = {
    code: "AB-CDEF",
    title: current.title || "Free coffee",
    description: current.description,
    terms: current.terms,
    status: current.active ? ("active" as const) : ("expired" as const),
    expires_at: new Date(Date.now() + current.valid_days * 24 * 60 * 60 * 1000).toISOString(),
  };

  async function handleSave() {
    if (saving) return;
    setSaveError(null);
    const title = current.title.trim();
    if (!current.business_id) {
      setSaveError("Your business account is not ready. Refresh and try again.");
      return;
    }
    if (!title) {
      setSaveError("Enter a reward title.");
      return;
    }
    if (!Number.isInteger(current.valid_days) || current.valid_days < 1 || current.valid_days > 365) {
      setSaveError("Validity must be between 1 and 365 days.");
      return;
    }
    if ((current.type === "percent" || current.type === "amount") &&
        (current.value == null || !Number.isFinite(current.value) || current.value <= 0)) {
      setSaveError("Enter a value greater than zero for this reward type.");
      return;
    }
    if (current.type === "percent" && current.value != null && current.value > 100) {
      setSaveError("Percentage discounts cannot exceed 100.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title,
        description: current.description?.trim() || null,
        type: current.type,
        value: current.value,
        valid_days: current.valid_days,
        terms: current.terms?.trim() || null,
        active: current.active,
      };

      if (current.id === "new") {
        if (!supabase) throw new Error("Supabase is not configured. Please refresh and try again.");
        const { error } = await supabase
          .from("reward_templates")
          .insert({ ...payload, business_id: current.business_id });
        if (error) throw new Error(error.message);
      } else {
        await updateRewardTemplate(current.id, payload);
      }

      await onSaved();
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save this reward. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">Edit template</h2>
      <div className="mt-4 space-y-3">
        <Input value={current.title} onChange={(e) => update({ title: e.target.value })} placeholder="Reward title" aria-label="Reward title" required maxLength={100} className="h-11" />
        <Input value={current.description ?? ""} onChange={(e) => update({ description: e.target.value || null })} placeholder="Description" aria-label="Description" className="h-11" />
        <div className="grid grid-cols-2 gap-2">
          <select value={current.type} onChange={(e) => update({ type: e.target.value as RewardTemplateRow["type"] })} aria-label="Reward type" className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm">
            {REWARD_TYPES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <Input type="number" min="0" step="0.01" value={current.value ?? ""} onChange={(e) => update({ value: e.target.value === "" ? null : Number(e.target.value) })} placeholder={current.type === "free_item" || current.type === "custom" ? "Optional value" : "Required value"} aria-label="Value" className="h-11" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" min={1} max={365} value={current.valid_days} onChange={(e) => update({ valid_days: Number(e.target.value) })} placeholder="Valid days" aria-label="Valid days" className="h-11" />
          <label className="inline-flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={current.active} onChange={(e) => update({ active: e.target.checked })} /> Active
          </label>
        </div>
        <Input value={current.terms ?? ""} onChange={(e) => update({ terms: e.target.value || null })} placeholder="Terms" aria-label="Terms" className="h-11" />
        {saveError ? <p role="alert" className="text-sm text-red-600">{saveError}</p> : null}
        <div className="flex gap-2">
          <Button type="button" className="h-11 bg-stone-900 text-white hover:bg-stone-800" disabled={saving} onClick={() => void handleSave()}>{saving ? "Saving…" : "Save template"}</Button>
          <Button type="button" variant="outline" className="h-11 bg-white" onClick={onClose}>Cancel</Button>
        </div>
      </div>
      {business ? (
        <div className="mt-4 flex justify-center rounded-card border border-stone-100 bg-stone-50 p-6">
          <RewardCard business={business} reward={previewReward} compact={false} className="!shadow-[0_28px_60px_-30px_rgba(28,25,23,0.35)]" />
        </div>
      ) : null}
    </DashboardCard>
  );
}