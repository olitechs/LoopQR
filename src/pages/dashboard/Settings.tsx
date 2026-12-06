import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Check,
  Loader2,
  MapPin,
  Plus,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
  Upload,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  Toggle,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useSound } from "@/lib/sound";import {
  getBusinessWhatsApp,
  inviteManager,
  listCustomers,
  listTeam,
  removeTeamMember,
  updateStaffPin,
  updateBusinessSettings,
  updateBusinessWhatsApp,
  uploadBusinessLogo,
} from "@/lib/dashboard/api";
import {
  connectMockPos,
  disconnectMockPos,
  disconnectPos,
  getPosStatus,
  listPosConnections,
  listPosEvents,
  reconcilePos,
  retryDuePosEvents,
  rotatePosCredentials,
  simulatePosEvent,
  startPosOAuth,
  updatePosSettings,
  type PosConnectionRow,
  type PosEventRow,
  type PosProviderStatus,
} from "@/lib/dashboard/posApi";
import { FUTURE_POS_PROVIDERS } from "@/lib/integrations/pos";
import { normalizeHexColor, whiteTextContrast } from "@/lib/color";
import { toast } from "sonner";
import type { TeamMember } from "@/lib/dashboard/types";

const TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Australia/Sydney",
];

function TeamSection() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const teamQuery = useQuery<TeamMember[]>({
    queryKey: ["dashboard", "team", businessId],
    queryFn: () => listTeam(businessId!),
    enabled: Boolean(businessId),
  });

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"manager" | "owner">("manager");
  const [inviting, setInviting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const members = teamQuery.data ?? [];
  const busy = teamQuery.isPending;
  const error = teamQuery.isError;

  async function handleInvite() {
    if (!businessId || !email.trim() || inviting) {
      return;
    }
    setInviting(true);
    try {
      await inviteManager(businessId, email.trim(), role);
      toast.success("Invitation sent");
      setEmail("");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not send the invite.",
      );
    } finally {
      setInviting(false);
    }
  }

  async function handleRemove(member: TeamMember) {
    if (!businessId) {
      return;
    }
    setRemovingId(member.id);
    try {
      await removeTeamMember(businessId, member.id);
      toast.success("Member removed");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not remove the member.",
      );
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">
        Team
      </h2>
      <p className="mt-1 text-xs text-stone-500">
        Owners can invite managers; managers can redeem rewards and view
        analytics.
      </p>

      {busy ? (
        <div className="mt-4">
          <LoadingBlock rows={2} />
        </div>
      ) : null}
      {error ? (
        <ErrorState
          title="Couldn't load the team"
          onRetry={() => void teamQuery.refetch()}
        />
      ) : null}

      {!busy && !error ? (
        <>
          {members.length === 0 ? (
            <EmptyState
              icon={Plus}
              title="No team members yet"
              description="Invite your first manager."
            />
          ) : (
            <ul className="mt-4 space-y-2">
              {members.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center justify-between gap-3 rounded-control border border-stone-100 bg-stone-50 px-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900">
                      {member.display_name ?? member.email ?? "Member"}
                    </p>
                    <p className="text-xs text-stone-500">{member.email}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold capitalize text-stone-600">
                      {member.role}
                    </span>
                    {member.role !== "owner" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-10 w-10 text-stone-500 hover:bg-stone-100"
                        disabled={removingId === member.id}
                        onClick={() => void handleRemove(member)}
                        aria-label={`Remove ${member.display_name ?? member.email ?? "member"}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-col gap-2 border-t border-stone-100 pt-4 sm:flex-row">
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="manager@business.com"
              aria-label="Manager email"
              className="h-11"
            />
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as "manager" | "owner")}
              aria-label="Manager role"
              className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
            <Button
              type="button"
              className="h-11 gap-2 bg-stone-900 text-white hover:bg-stone-800"
              disabled={inviting || !email.trim()}
              onClick={() => void handleInvite()}
            >
              {inviting ? (
                <Loader2 className="h-4 w-4 " aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              Invite
            </Button>
          </div>
        </>
      ) : null}
    </DashboardCard>
  );
}

function StaffPinSection() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [lastChanged, setLastChanged] = useState<string | null>(null);

  async function handleChange() {
    if (!businessId || pin.length < 4 || saving) {
      return;
    }
    setSaving(true);
    try {
      const changedAt = await updateStaffPin(businessId, pin);
      setLastChanged(changedAt);
      toast.success("Staff PIN updated");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not update the PIN.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">
        Staff PIN
      </h2>
      <p className="mt-1 text-xs text-stone-500">
        Used on the staff reward scanner. The new PIN is hashed before it is
        stored.
      </p>
      <div className="mt-4 max-w-xs">
        <Field label="New PIN" htmlFor="staff-pin">
          <Input
            id="staff-pin"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="4 to 8 digits"
            className="h-12"
          />
        </Field>
      </div>
      <Button
        type="button"
        className="mt-4 h-11 bg-stone-900 text-white hover:bg-stone-800"
        disabled={saving || pin.length < 4}
        onClick={() => void handleChange()}
      >
        {saving ? <Loader2 className="h-4 w-4 " aria-hidden="true" /> : null}
        Change PIN
      </Button>
      {lastChanged ? (
        <p className="mt-2 text-xs text-stone-500">
          Last changed {new Date(lastChanged).toLocaleString()}
        </p>
      ) : null}
    </DashboardCard>
  );
}

function SquarePosCard({
  businessId,
  canManage,
  onChanged,
}: {
  businessId: string;
  canManage: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const statusQuery = useQuery<PosProviderStatus>({
    queryKey: ["dashboard", "pos-status", businessId],
    queryFn: () => getPosStatus(businessId),
    enabled: Boolean(businessId),
    retry: false,
  });

  const connection = statusQuery.data?.connection ?? null;
  const connected =
    connection != null && connection.status !== "disconnected";
  const unhealthy =
    connected &&
    (connection.status === "error" || (connection.consecutive_failures ?? 0) > 0);

  const [busy, setBusy] = useState<string | null>(null);
  const [locationId, setLocationId] = useState("");
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    setLocationId(connection?.location_id ?? "");
    setCurrency(connection?.currency ?? "USD");
  }, [connection?.location_id, connection?.currency]);

  async function refresh() {
    await statusQuery.refetch();
    await onChanged();
  }

  async function handleConnect() {
    setBusy("connect");
    try {
      const { url } = await startPosOAuth(businessId);
      window.location.assign(url);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not start Square OAuth.");
      setBusy(null);
    }
  }

  async function handleDisconnect() {
    setBusy("disconnect");
    try {
      await disconnectPos(businessId);
      toast.success("Square disconnected");
      await refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not disconnect Square.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveLocation() {
    setBusy("location");
    try {
      await updatePosSettings(businessId, {
        provider: "square",
        locationId: locationId || null,
        currency,
      });
      toast.success("Square location saved");
      await refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not save the location.");
    } finally {
      setBusy(null);
    }
  }

  async function handleReconcile() {
    setBusy("reconcile");
    try {
      const result = await reconcilePos(businessId, { maxDays: 7 });
      const imported = result.results.reduce(
        (sum, item) => sum + (item.events_imported ?? 0),
        0,
      );
      const failed = result.results.filter((item) => item.status === "failed").length;
      if (failed > 0) {
        toast.error("Reconciliation finished with errors.");
      } else {
        toast.success(`Reconciled ${imported} missed event${imported === 1 ? "" : "s"}.`);
      }
      await refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not reconcile Square.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRetry() {
    setBusy("retry");
    try {
      const result = await retryDuePosEvents(businessId);
      const failed = result.results.filter((item) => item.status === "failed").length;
      if (failed > 0) toast.error(`${failed} event${failed === 1 ? "" : "s"} still failing.`);
      else toast.success(`Retried ${result.due} event${result.due === 1 ? "" : "s"}.`);
      await refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not retry events.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRotate() {
    setBusy("rotate");
    try {
      const result = await rotatePosCredentials(businessId);
      toast.success(`Credentials re-encrypted with key v${result.key_version}.`);
      await refresh();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not rotate credentials.");
    } finally {
      setBusy(null);
    }
  }

  const configured = statusQuery.data?.configured;
  const locations = connection?.locations ?? [];
  const runs = statusQuery.data?.backfill_runs ?? [];
  const audit = statusQuery.data?.audit ?? [];

  return (
    <div className="rounded-card border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <PlugZap className="h-4 w-4 text-stone-500" aria-hidden="true" />
            <p className="text-sm font-semibold text-stone-900">Square</p>
            <span
              className={
                "rounded-full px-2 py-0.5 text-[11px] font-semibold " +
                (!connected
                  ? "bg-stone-100 text-stone-600"
                  : unhealthy
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700")
              }
            >
              {!connected ? "Not connected" : unhealthy ? "Needs attention" : "Connected"}
            </span>
            {statusQuery.data ? (
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold capitalize text-stone-600">
                {statusQuery.data.environment}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs leading-5 text-stone-500">
            OAuth sync for payments, refunds, customers, and locations. Webhook
            signatures are verified with your Square signature key.
          </p>
        </div>
        {canManage ? (
          connected ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-white"
                disabled={busy !== null}
                onClick={() => void handleReconcile()}
              >
                <RefreshCw className={"h-4 w-4 " + (busy === "reconcile" ? "animate-spin" : "")} aria-hidden="true" />
                Reconcile
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-white"
                disabled={busy !== null}
                onClick={() => void handleRetry()}
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                Retry failed
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-white"
                disabled={busy !== null}
                onClick={() => void handleRotate()}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Rotate keys
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-white"
                disabled={busy !== null}
                onClick={() => void handleDisconnect()}
              >
                {busy === "disconnect" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Unplug className="h-4 w-4" aria-hidden="true" />
                )}
                Disconnect
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              className="h-10 bg-stone-900 text-white hover:bg-stone-800"
              disabled={busy !== null || !configured?.oauth_ready}
              onClick={() => void handleConnect()}
            >
              {busy === "connect" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <PlugZap className="h-4 w-4" aria-hidden="true" />
              )}
              Connect Square
            </Button>
          )
        ) : null}
      </div>

      {statusQuery.isError ? (
        <p className="mt-3 rounded-control bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
          Could not load Square status. Make sure the Phase 7d migration and
          <code className="mx-1">pos-oauth</code> function are deployed.
        </p>
      ) : null}

      {configured && !configured.oauth_ready ? (
        <p className="mt-3 flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs leading-5 text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Set <code>SQUARE_APPLICATION_ID</code> and{" "}
          <code>SQUARE_APPLICATION_SECRET</code> as Edge Function secrets to
          enable OAuth.
        </p>
      ) : null}

      {configured && !configured.webhook_signature_key ? (
        <p className="mt-3 flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs leading-5 text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Set <code>SQUARE_WEBHOOK_SIGNATURE_KEY</code> or every Square webhook
          will be rejected.
        </p>
      ) : null}

      {connected && connection ? (
        <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-400">Merchant</p>
              <p className="mt-1 break-all font-mono text-[11px] text-stone-700">
                {connection.external_account_id ?? "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-400">Last success</p>
              <p className="mt-1 text-stone-700">
                {connection.last_success_at
                  ? new Date(connection.last_success_at).toLocaleString()
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-400">Failures</p>
              <p className="mt-1 text-stone-700">{connection.consecutive_failures ?? 0} in a row</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-stone-400">Last backfill</p>
              <p className="mt-1 text-stone-700">
                {connection.last_backfill_at
                  ? new Date(connection.last_backfill_at).toLocaleString()
                  : "Never"}
              </p>
            </div>
          </div>

          {connection.last_error ? (
            <p className="rounded-control bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
              {connection.last_error}
            </p>
          ) : null}

          {canManage ? (
            <div className="grid gap-3 sm:grid-cols-[1fr_120px_auto] sm:items-end">
              <Field label="Default location" htmlFor="square-location">
                <select
                  id="square-location"
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <option value="">All locations</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Currency" htmlFor="square-currency">
                <Input
                  id="square-currency"
                  value={currency}
                  maxLength={3}
                  onChange={(event) => setCurrency(event.target.value.toUpperCase())}
                  className="h-12 font-mono"
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                className="h-12 bg-white"
                disabled={busy !== null}
                onClick={() => void handleSaveLocation()}
              >
                {busy === "location" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                )}
                Save
              </Button>
            </div>
          ) : null}

          {connection.webhook_url ? (
            <div className="rounded-control bg-stone-50 px-3 py-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
                Square webhook endpoint
              </p>
              <code className="mt-1 block break-all text-[11px] text-stone-600">
                {connection.webhook_url}
              </code>
            </div>
          ) : null}

          {runs.length > 0 ? (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Recent backfills
              </p>
              <ul className="mt-2 space-y-1 text-xs text-stone-600">
                {runs.slice(0, 3).map((run) => (
                  <li key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {new Date(run.started_at).toLocaleString()} · {run.events_imported} imported / {run.events_seen} seen
                    </span>
                    <span
                      className={
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize " +
                        (run.status === "completed"
                          ? "bg-emerald-50 text-emerald-700"
                          : run.status === "failed"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-stone-100 text-stone-600")
                      }
                    >
                      {run.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {audit.length > 0 ? (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Audit log
              </p>
              <ul className="mt-2 space-y-1 text-xs text-stone-500">
                {audit.slice(0, 5).map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="capitalize">{entry.action.replace(/_/g, " ")}</span>
                    <span className="text-stone-400">
                      {entry.actor_type} · {new Date(entry.created_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PosIntegrationsCard() {
  const { activeMembership, isPlatformAdmin } = useAuth();
  const businessId = activeMembership?.business_id;
  // Connecting/disconnecting and simulating are owner actions. Managers can
  // still see the connection status and the event log, but get a read-only UI.
  const canManage = activeMembership?.role === "owner" || isPlatformAdmin;

  const connectionsQuery = useQuery<PosConnectionRow[]>({
    queryKey: ["dashboard", "pos-connections", businessId],
    queryFn: () => listPosConnections(businessId!),
    enabled: Boolean(businessId),
  });
  const eventsQuery = useQuery<PosEventRow[]>({
    queryKey: ["dashboard", "pos-events", businessId],
    queryFn: () => listPosEvents(businessId!),
    enabled: Boolean(businessId),
  });
  const customersQuery = useQuery({
    queryKey: ["dashboard", "customers", businessId],
    queryFn: () => listCustomers(businessId!),
    enabled: Boolean(businessId),
  });

  const mock = (connectionsQuery.data ?? []).find((row) => row.provider === "mock");
  const connected = mock?.status === "active";
  const customers = customersQuery.data ?? [];
  const events = eventsQuery.data ?? [];

  const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [amount, setAmount] = useState("24.50");
  const [rewardCode, setRewardCode] = useState("");
  const [eventType, setEventType] = useState<"purchase" | "refund">("purchase");
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);

  async function handleConnect() {
    if (!businessId || busy || !canManage) return;
    setBusy(true);
    try {
      const result = await connectMockPos(businessId);
      setWebhookUrl(result.webhook_url);
      toast.success("Test POS connected");
      await connectionsQuery.refetch();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not connect the POS.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!businessId || busy || !canManage) return;
    setBusy(true);
    try {
      await disconnectMockPos(businessId);
      setWebhookUrl(null);
      toast.success("Test POS disconnected");
      await connectionsQuery.refetch();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not disconnect the POS.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulate() {
    if (!businessId || busy || !canManage) return;
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      toast.error("Enter an amount greater than zero.");
      return;
    }
    if (!customerId && !rewardCode.trim()) {
      toast.error("Choose a customer or enter a reward code.");
      return;
    }
    setBusy(true);
    try {
      const result = await simulatePosEvent({
        businessId,
        customerId: customerId || null,
        amountCents: cents,
        type: eventType,
        rewardCode: rewardCode.trim() || null,
      });
      if (result.duplicate) {
        toast.info("That event was already processed.");
      } else if (result.result?.status === "failed") {
        toast.error(result.result.error ?? "The event failed to process.");
      } else {
        toast.success(
          eventType === "refund" ? "Refund logged" : "Purchase simulated",
        );
      }
      setRewardCode("");
      await Promise.all([
        eventsQuery.refetch(),
        customersQuery.refetch(),
        connectionsQuery.refetch(),
      ]);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not simulate the event.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardCard>
      <h2 className="text-base font-semibold tracking-tight text-stone-950">
        Integrations
      </h2>
      <p className="mt-1 text-xs text-stone-500">
        Connect a point-of-sale so purchases log visits and rewards redeem at
        checkout. Credentials never leave the server.
      </p>

      {businessId ? (
        <div className="mt-4">
          <SquarePosCard
            businessId={businessId}
            canManage={canManage}
            onChanged={async () => {
              await Promise.all([
                connectionsQuery.refetch(),
                eventsQuery.refetch(),
              ]);
            }}
          />
        </div>
      ) : null}

      <div className="mt-3 rounded-card border border-stone-200 bg-white p-4">
        {!canManage ? (
          <p className="mb-3 rounded-control bg-stone-50 px-3 py-2 text-xs leading-5 text-stone-500">
            Only business owners can connect or simulate a POS. You can still
            review the connection status and recent events.
          </p>
        ) : null}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <PlugZap className="h-4 w-4 text-stone-500" aria-hidden="true" />
              <p className="text-sm font-semibold text-stone-900">Test POS (mock)</p>
              <span
                className={
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold " +
                  (connected
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-stone-100 text-stone-600")
                }
              >
                {connected ? "Connected" : "Not connected"}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              Simulate a purchase or refund without a real POS account.
            </p>
          </div>
          {canManage ? (
            connected ? (
              <Button
                type="button"
                variant="outline"
                className="h-10 bg-white"
                disabled={busy}
                onClick={() => void handleDisconnect()}
              >
                <Unplug className="h-4 w-4" aria-hidden="true" />
                Disconnect
              </Button>
            ) : (
              <Button
                type="button"
                className="h-10 bg-stone-900 text-white hover:bg-stone-800"
                disabled={busy}
                onClick={() => void handleConnect()}
              >
                {busy ? <Loader2 className="h-4 w-4" aria-hidden="true" /> : <PlugZap className="h-4 w-4" aria-hidden="true" />}
                Connect
              </Button>
            )
          ) : null}
        </div>

        {connected && canManage && webhookUrl ? (
          <div className="mt-3 rounded-control bg-stone-50 px-3 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-400">
              Webhook endpoint
            </p>
            <code className="mt-1 block break-all text-[11px] text-stone-600">
              {webhookUrl}
            </code>
            <p className="mt-1 text-[11px] leading-5 text-stone-400">
              Sign each request body with the connection's webhook secret
              (HMAC-SHA256, hex) and send it in the{" "}
              <code>x-loopqr-signature</code> header.
            </p>
          </div>
        ) : null}

        {connected && canManage ? (
          <div className="mt-4 border-t border-stone-100 pt-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-stone-400">
              Simulate an event
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Customer" htmlFor="pos-customer">
                <select
                  id="pos-customer"
                  value={customerId}
                  onChange={(event) => setCustomerId(event.target.value)}
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <option value="">No customer (use reward code)</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.first_name} · {customer.phone}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Type" htmlFor="pos-type">
                <select
                  id="pos-type"
                  value={eventType}
                  onChange={(event) => setEventType(event.target.value as "purchase" | "refund")}
                  className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
                >
                  <option value="purchase">Purchase</option>
                  <option value="refund">Refund</option>
                </select>
              </Field>
              <Field label="Amount (USD)" htmlFor="pos-amount">
                <Input
                  id="pos-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className="h-12"
                />
              </Field>
              <Field label="Reward code (optional)" htmlFor="pos-reward">
                <Input
                  id="pos-reward"
                  value={rewardCode}
                  onChange={(event) => setRewardCode(event.target.value.toUpperCase())}
                  placeholder="MJ-7K2Q"
                  className="h-12 font-mono"
                />
              </Field>
            </div>
            <Button
              type="button"
              className="mt-3 h-11 bg-stone-900 text-white hover:bg-stone-800"
              disabled={busy}
              onClick={() => void handleSimulate()}
            >
              {busy ? <Loader2 className="h-4 w-4 " aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
              Simulate {eventType}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FUTURE_POS_PROVIDERS.map((provider) => (
          <div
            key={provider.id}
            className="rounded-card border border-stone-200 bg-stone-50 p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-stone-900">{provider.label}</p>
                <p className="mt-0.5 text-xs leading-5 text-stone-500">
                  {provider.description}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-600">
                Coming soon
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold tracking-tight text-stone-950">Recent POS events</h3>
          <Button
            type="button"
            variant="ghost"
            className="h-9 text-xs text-stone-500"
            onClick={() => void eventsQuery.refetch()}
          >
            Refresh
          </Button>
        </div>
        {eventsQuery.isPending ? (
          <div className="mt-2"><LoadingBlock rows={2} /></div>
        ) : eventsQuery.isError ? (
          <ErrorState title="Couldn't load POS events" onRetry={() => void eventsQuery.refetch()} />
        ) : events.length === 0 ? (
          <EmptyState
            compact
            icon={PlugZap}
            title="No events yet"
            description="Simulate a purchase above to see it here."
          />
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-[10px] uppercase tracking-wider text-stone-400">
                  <th className="px-2 py-2">When</th>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  <th className="px-2 py-2">Customer</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Error</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-b border-stone-100 last:border-0">
                    <td className="px-2 py-2 text-stone-500">
                      {new Date(event.created_at).toLocaleString()}
                    </td>
                    <td className="px-2 py-2 capitalize">{event.type}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {(event.total_cents / 100).toLocaleString("en-US", {
                        style: "currency",
                        currency: event.currency || "USD",
                      })}
                    </td>
                    <td className="px-2 py-2">{event.customer_first_name ?? "—"}</td>
                    <td className="px-2 py-2">
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize " +
                          (event.status === "processed"
                            ? "bg-emerald-50 text-emerald-700"
                            : event.status === "failed"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-stone-100 text-stone-600")
                        }
                      >
                        {event.status}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-stone-500">{event.error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardCard>
  );
}

export default function DashboardSettings() {
  const { activeMembership, session } = useAuth();
  const { play, muted, toggleMuted } = useSound();
  const businessId = activeMembership?.business_id;

  const [name, setName] = useState(activeMembership?.business?.name ?? "");
  const [brandColor, setBrandColor] = useState(
    activeMembership?.business?.brand_color ?? "#1C1917",
  );
  const [timezone, setTimezone] = useState(
    activeMembership?.business?.timezone ?? "America/New_York",
  );
  const [smsEnabled, setSmsEnabled] = useState(
    activeMembership?.business?.sms_enabled ?? true,
  );
  const [emailEnabled, setEmailEnabled] = useState(
    activeMembership?.business?.email_enabled ?? true,
  );
  const [quietStart, setQuietStart] = useState(
    activeMembership?.business?.quiet_start ?? "21:00",
  );
  const [quietEnd, setQuietEnd] = useState(
    activeMembership?.business?.quiet_end ?? "09:00",
  );
  const [whatsapp, setWhatsapp] = useState("");
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!businessId) return;
    let alive = true;
    void getBusinessWhatsApp(businessId).then((value) => {
      if (alive) setWhatsapp(value ?? "");
    });
    return () => {
      alive = false;
    };
  }, [businessId]);

  const color = normalizeHexColor(brandColor);
  const contrast = whiteTextContrast(color);

  async function handleSave() {
    if (!businessId) {
      return;
    }
    setSaving(true);
    try {
      await updateBusinessSettings(businessId, {
        name: name.trim(),
        brand_color: color,
        timezone,
        sms_enabled: smsEnabled,
        email_enabled: emailEnabled,
        quiet_start: quietStart,
        quiet_end: quietEnd,
      });
      play("success");
      toast.success("Settings saved");
      try {
        await updateBusinessWhatsApp(businessId, whatsapp.trim() || null);
      } catch (caught) {
        toast.error(
          caught instanceof Error
            ? caught.message
            : "Could not save the WhatsApp number.",
        );
      }
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not save settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!businessId || !file) {
      return;
    }
    try {
      const logoUrl = await uploadBusinessLogo(businessId, file);
      toast.success("Logo updated");
      void logoUrl;
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not upload the logo.",
      );
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  if (!businessId) {
    return (
      <div className="rounded-card border border-stone-200 bg-white p-8 text-center shadow-card">
        <h1 className="text-lg font-semibold tracking-tight text-stone-950">
          No business selected
        </h1>
        <p className="mt-2 text-sm leading-6 text-stone-500">
          This account is not linked to a business yet.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
          Settings
        </h1>
        <p className="mt-1.5 text-sm leading-6 text-stone-500">
          Business details, team, and integrations.
        </p>
      </div>

      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Business profile
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Business name" htmlFor="business-name">
            <Input
              id="business-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-12"
            />
          </Field>
          <Field label="Brand color" htmlFor="brand-color">
            <div className="flex items-center gap-2">
              <Input
                id="brand-color"
                type="color"
                value={color}
                onChange={(event) => setBrandColor(event.target.value)}
                className="h-12 w-14 cursor-pointer border border-stone-200 bg-white p-1"
              />
              <Input
                value={brandColor}
                onChange={(event) => setBrandColor(event.target.value)}
                placeholder="#1C1917"
                className="h-12 font-mono text-sm"
              />
            </div>
          </Field>
          <div className="sm:col-span-2">
            <Field
              label="WhatsApp number"
              htmlFor="business-whatsapp"
              hint="Guests use this to send menu orders on WhatsApp. Include the country code, e.g. +254 712 345 678."
            >
              <Input
                id="business-whatsapp"
                type="tel"
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
                placeholder="+254 712 345 678"
                className="h-12"
              />
            </Field>
          </div>
        </div>
        {contrast && !contrast.passesAA ? (
          <p
            role="alert"
            className="mt-3 rounded-control bg-warning-soft px-3 py-2.5 text-xs leading-5 text-warning"
          >
            This color doesn&apos;t pass WCAG AA for white text. Pick a darker
            shade or adjust the text.
          </p>
        ) : null}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            className="h-11 bg-stone-900 text-white hover:bg-stone-800"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? <Loader2 className="h-4 w-4 " aria-hidden="true" /> : null}
            Save changes
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="Business logo"
            onChange={(event) => void handleLogoChange(event)}
          />
          <Button
            type="button"
            variant="outline"
            className="h-11 bg-white"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload logo
          </Button>
        </div>
      </DashboardCard>

      <DashboardCard>
        <h2 className="text-base font-semibold tracking-tight text-stone-950">
          Notifications and hours
        </h2>
        <div className="mt-4 space-y-5">
          <Toggle
            checked={smsEnabled}
            onChange={setSmsEnabled}
            label="Send SMS rewards and updates"
            description="Turn off to pause text messages for this business."
            variant="accent"
          />
          <Toggle
            checked={emailEnabled}
            onChange={setEmailEnabled}
            label="Send email rewards and updates"
            description="Turn off to pause email messages for this business."
            variant="accent"
          />
          <Field label="Timezone" htmlFor="timezone">
            <select
              id="timezone"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              className="h-12 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
            >
              {TIMEZONES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quiet hours start" htmlFor="quiet-start">
              <Input
                id="quiet-start"
                type="time"
                value={quietStart}
                onChange={(event) => setQuietStart(event.target.value)}
                className="h-12"
              />
              <p className="mt-1 text-xs leading-5 text-stone-500">Messages won't send after this time</p>
            </Field>
            <Field label="Quiet hours end" htmlFor="quiet-end">
              <Input
                id="quiet-end"
                type="time"
                value={quietEnd}
                onChange={(event) => setQuietEnd(event.target.value)}
                className="h-12"
              />
              <p className="mt-1 text-xs leading-5 text-stone-500">Messages resume from this time</p>
            </Field>
          </div>
          <Toggle
            checked={muted}
            onChange={toggleMuted}
            label="Sound effects"
            description="Turn off to silence reward sounds and confirmations."
          />
        </div>
      </DashboardCard>

      <StaffPinSection />
      <TeamSection />
      <PosIntegrationsCard />

      <p className="text-xs text-stone-400">
        Signed in as {session?.user?.email ?? "your account"} · Member access is
        limited to this business.
      </p>
    </div>
  );
}
