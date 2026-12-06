import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mail, MessageSquareText, Send, Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DashboardCard, EmptyState, ErrorState, LoadingBlock, StatusPill, Toggle } from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  listAutomations,
  listMessageLog,
  listMessageTemplates,
  plainSkipReason,
  sendTestMessage,
  updateAutomation,
  updateMessageTemplate,
} from "@/lib/dashboard/api";
import type { AutomationRow, MessageLogRow, MessageTemplateRow } from "@/lib/dashboard/types";

const VARIABLES = ["{{first_name}}", "{{business_name}}", "{{reward_code}}", "{{reward_title}}", "{{reward_link}}", "{{review_link}}", "{{expires_at}}", "{{phone}}", "{{email}}"];
const SAMPLE_VARS: Record<string, string> = {
  "{{first_name}}": "Jamie",
  "{{business_name}}": "Visiwa Beach Restaurant",
  "{{reward_code}}": "JA-7K2Q",
  "{{reward_title}}": "Free appetizer",
  "{{reward_link}}": "https://app.example/r/JA-7K2Q",
  "{{review_link}}": "https://app.example/feedback/token",
  "{{expires_at}}": "Dec 18, 2026",
  "{{phone}}": "+14155550001",
  "{{email}}": "jamie@example.com",
};

function renderPreview(body: string): string {
  let out = body;
  for (const [key, value] of Object.entries(SAMPLE_VARS)) {
    out = out.split(key).join(value);
  }
  return out;
}

function describeDelay(automation: AutomationRow): string {
  const unit = automation.delay_unit === "days" ? "day" : automation.delay_unit;
  const value = automation.delay_value === 0 ? "" : ` for ${automation.delay_value} ${unit}`;
  const trigger = automation.trigger_type === "immediate" ? "Right away" : automation.trigger_type;
  return `${trigger}${value}`.trim();
}

function AutomationRowItem({ automation }: { automation: AutomationRow }) {
  const [delayValue, setDelayValue] = useState(String(automation.delay_value));
  const [delayUnit, setDelayUnit] = useState(automation.delay_unit);
  const [channel, setChannel] = useState(automation.channel);

  async function patch(next: Partial<AutomationRow>) {
    try {
      await updateAutomation(automation.id, {
        active: next.active ?? automation.active,
        delay_value: next.delay_value ?? automation.delay_value,
        delay_unit: next.delay_unit ?? automation.delay_unit,
        channel: next.channel ?? automation.channel,
      });
    } catch {
      // Refetch on next render will resync.
    }
  }

  return (
    <li className="rounded-card border border-stone-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-stone-900">{automation.name}</p>
          <p className="mt-0.5 text-xs text-stone-500">{describeDelay(automation)}</p>
        </div>
        <Toggle checked={automation.active} onChange={(checked) => void patch({ active: checked })} label={automation.active ? "On" : "Off"} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Input type="number" min={0} value={delayValue} onChange={(e) => setDelayValue(e.target.value)} onBlur={() => void patch({ delay_value: Math.max(0, Number(delayValue) || 0) })} aria-label="Delay" className="h-11" />
        <select value={delayUnit} onChange={(e) => { setDelayUnit(e.target.value as AutomationRow["delay_unit"]); void patch({ delay_unit: e.target.value as AutomationRow["delay_unit"] }); }} aria-label="Delay unit" className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm">
          <option value="minutes">minutes</option>
          <option value="hours">hours</option>
          <option value="days">days</option>
        </select>
        <select value={channel} onChange={(e) => { setChannel(e.target.value as AutomationRow["channel"]); void patch({ channel: e.target.value as AutomationRow["channel"] }); }} aria-label="Channel" className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm">
          <option value="sms">SMS</option>
          <option value="email">Email</option>
        </select>
      </div>
    </li>
  );
}

function TemplateEditor({ template, businessId }: { template: MessageTemplateRow; businessId: string }) {
  const [body, setBody] = useState(template.body);
  const [subject, setSubject] = useState(template.subject ?? "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      await updateMessageTemplate(template.id, { body, subject: subject || null, active: template.active });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) return;
    setTesting(true);
    try {
      await sendTestMessage({ businessId, templateId: template.id, channel: template.channel });
    } finally {
      setTesting(false);
    }
  }

  function insertVariable(v: string) {
    setBody((current) => `${current}${current.endsWith(" ") || current === "" ? "" : " "}${v}`);
  }

  return (
    <li className="rounded-card border border-stone-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold capitalize text-stone-900">{template.key.replace(/_/g, " ")}</p>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
          {template.channel === "sms" ? <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> : <Mail className="h-3.5 w-3.5" aria-hidden="true" />}
          {template.channel === "sms" ? "Text" : "Email"}
        </span>
      </div>
      {template.channel === "email" ? (
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" className="mt-2 h-11" />
      ) : null}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} aria-label="Message body" className="mt-2 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {VARIABLES.map((v) => (
          <button key={v} type="button" onClick={() => insertVariable(v)} className="rounded-full border border-stone-200 bg-stone-50 px-2 py-1 font-mono text-[11px] text-stone-600 hover:bg-stone-100">{v}</button>
        ))}
      </div>
      <div className="mt-2 rounded-card border border-stone-100 bg-stone-50 p-3 text-xs leading-5 text-stone-700">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Preview</p>
        {subject ? <p className="font-medium">{renderPreview(subject)}</p> : null}
        <p className="whitespace-pre-wrap">{renderPreview(body)}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" className="h-10 bg-stone-900 text-white hover:bg-stone-800" disabled={saving} onClick={() => void handleSave()}>{saving ? "Saving…" : "Save template"}</Button>
        <Button type="button" variant="outline" className="h-10 bg-white" disabled={testing} onClick={() => void handleTest()}>
          <Send className="h-4 w-4" aria-hidden="true" /> {testing ? "Sending…" : "Send test to me"}
        </Button>
      </div>
    </li>
  );
}

export default function Messages() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const automationsQuery = useQuery<AutomationRow[]>({ queryKey: ["dashboard", "automations", businessId], queryFn: () => listAutomations(businessId!), enabled: Boolean(businessId) });
  const templatesQuery = useQuery<MessageTemplateRow[]>({ queryKey: ["dashboard", "message-templates", businessId], queryFn: () => listMessageTemplates(businessId!), enabled: Boolean(businessId) });
  const logQuery = useQuery<MessageLogRow[]>({ queryKey: ["dashboard", "message-log", businessId], queryFn: () => listMessageLog(businessId!), enabled: Boolean(businessId) });

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const automations = automationsQuery.data ?? [];
  const templates = templatesQuery.data ?? [];
  const log = logQuery.data ?? [];
  const filteredLog = statusFilter === "all" ? log : log.filter((row) => row.status === statusFilter);
  const busy = automationsQuery.isPending || templatesQuery.isPending || logQuery.isPending;
  const error = automationsQuery.isError || templatesQuery.isError || logQuery.isError;
  const statusOptions = ["all", "sent", "failed", "skipped", "queued", "processing"];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">Messages</h1>
        <p className="mt-1.5 text-sm leading-6 text-stone-500">Automations, templates, and the message log.</p>
      </div>

      {busy ? <LoadingBlock rows={4} /> : null}
      {error ? (
        <ErrorState title="Couldn't load messages" description="Check the connection and try again." onRetry={() => { void automationsQuery.refetch(); void templatesQuery.refetch(); void logQuery.refetch(); }} />
      ) : null}

      {!busy && !error ? (
        <>
          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">Automations</h2>
            {automations.length === 0 ? (
              <EmptyState icon={MessageSquareText} title="No automations yet" description="Reward reminders and win-backs will appear here." />
            ) : (
              <ul className="mt-4 space-y-3">{automations.map((a) => <AutomationRowItem key={a.id} automation={a} />)}</ul>
            )}
          </DashboardCard>

          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">Templates</h2>
            {templates.length === 0 ? (
              <EmptyState icon={Mail} title="No templates yet" description="Create a template before sending a test." />
            ) : (
              <ul className="mt-4 space-y-3">{templates.map((t) => <TemplateEditor key={t.id} template={t} businessId={businessId ?? ""} />)}</ul>
            )}
          </DashboardCard>

          <DashboardCard>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-base font-semibold tracking-tight text-stone-950">Message log</h2>
              <div className="flex flex-wrap gap-2">
                {statusOptions.map((status) => (
                  <button key={status} type="button" onClick={() => setStatusFilter(status)} aria-pressed={statusFilter === status} className={`h-9 rounded-full border px-3 text-xs font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${statusFilter === status ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"}`}>{status === "all" ? "All" : status}</button>
                ))}
              </div>
            </div>

            {filteredLog.length === 0 ? (
              <EmptyState icon={MessageSquareText} title="No messages found" description="Sent and attempted messages will show up here." />
            ) : (
              <ul className="mt-4 space-y-2">
                {filteredLog.map((row) => (
                  <li key={row.id} className="flex items-start justify-between gap-3 rounded-control border border-stone-100 bg-stone-50 px-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-900">
                        {row.customer_first_name ? `${row.customer_first_name} · ` : ""}{row.channel === "sms" ? "Text" : "Email"}<span className="font-normal text-stone-500"> to {row.to_address}</span>
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-stone-500">{row.automation_key.replace(/_/g, " ")}</p>
                      {row.status === "skipped" && row.skip_reason ? <p className="mt-0.5 text-xs leading-5 text-stone-600">Skipped: {plainSkipReason(row.skip_reason)}</p> : null}
                      {row.status === "failed" && row.error ? <p className="mt-0.5 text-xs leading-5 text-danger">{row.error}</p> : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusPill tone={row.status === "sent" ? "success" : row.status === "failed" ? "danger" : "warning"}>{row.status}</StatusPill>
                      <span className="text-xs text-stone-400">{new Date(row.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>
        </>
      ) : null}
    </div>
  );
}