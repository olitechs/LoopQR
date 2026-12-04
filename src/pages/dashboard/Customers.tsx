import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Mail, Phone, Search, Trash2, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ConfirmDialog,
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
} from "@/components/dashboard/ui";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useAuth } from "@/lib/auth/AuthProvider";
import { deleteCustomer, getCustomerTimeline, listCustomers } from "@/lib/dashboard/api";
import { listCustomerVisits, type VisitRow } from "@/lib/dashboard/posApi";
import type { CustomerRow, TimelineEvent } from "@/lib/dashboard/types";

type SortKey = "name" | "visits" | "last_visit" | "joined" | "consent";

interface CustomerFilters {
  newThisWeek: boolean;
  lapsed: boolean;
  birthdayMonth: boolean;
  optedOut: boolean;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 2) {
    return `${digits.slice(0, 2)}***`;
  }
  return `***${digits.slice(-2)}`;
}

function RevealPhone({ phone }: { phone: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setShown((value) => !value)}
      aria-pressed={shown}
      aria-label={shown ? "Hide phone number" : "Reveal phone number"}
      className="inline-flex items-center gap-1 font-mono text-xs text-stone-500 hover:text-stone-900"
    >
      {shown ? phone : maskPhone(phone)}
    </button>
  );
}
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

function exportCsv(rows: CustomerRow[]): void {
  const header = [
    "id",
    "first_name",
    "phone",
    "email",
    "birthday_month",
    "birthday_day",
    "visit_count",
    "created_at",
    "consent_sms",
    "consent_email",
    "consent_at",
    "consent_text",
    "sms_opted_out",
    "email_opted_out",
    "opted_out_at",
  ];
  const escape = (value: unknown) => {
    const text = value == null ? "" : String(value);
    if (/[",\n]/.test(text)) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  };
  const lines = [
    header.join(","),
    ...rows.map((row) =>
      [
        row.id,
        row.first_name,
        row.phone,
        row.email ?? "",
        row.birthday_month ?? "",
        row.birthday_day ?? "",
        row.visit_count,
        row.created_at,
        row.consent_sms,
        row.consent_email,
        row.consent_at ?? "",
        row.consent_text ?? "",
        row.sms_opted_out,
        row.email_opted_out,
        row.opted_out_at ?? "",
      ]
        .map(escape)
        .join(","),
    ),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "customers.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function Customers() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;

  const customersQuery = useQuery<CustomerRow[]>({
    queryKey: ["dashboard", "customers", businessId],
    queryFn: () => listCustomers(businessId!),
    enabled: Boolean(businessId),
  });

  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("joined");
  const [sortAsc, setSortAsc] = useState(false);
  const [newThisWeek, setNewThisWeek] = useState(false);
  const [lapsed, setLapsed] = useState(false);
  const [birthdayMonth, setBirthdayMonth] = useState(false);
  const [optedOut, setOptedOut] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const customers = customersQuery.data ?? [];
  const loading = customersQuery.isPending;
  const error = customersQuery.isError;

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

    const rows = customers.filter((row) => {
      if (
        needle &&
        !row.first_name.toLowerCase().includes(needle) &&
        !row.phone.includes(needle)
      ) {
        return false;
      }
      if (newThisWeek && Date.parse(row.created_at) < weekAgo) {
        return false;
      }
      if (lapsed && row.last_visit_at) {
        if (Date.parse(row.last_visit_at) > thirtyDaysAgo) {
          return false;
        }
      }
      if (birthdayMonth && row.birthday_month == null) {
        return false;
      }
      if (optedOut && !row.sms_opted_out && !row.email_opted_out) {
        return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      let result = 0;
      switch (sortKey) {
        case "name":
          result = a.first_name.localeCompare(b.first_name);
          break;
        case "visits":
          result = a.visit_count - b.visit_count;
          break;
        case "last_visit":
          result =
            (Date.parse(a.last_visit_at ?? "") || 0) - (Date.parse(b.last_visit_at ?? "") || 0);
          break;
        case "joined":
          result = Date.parse(a.created_at) - Date.parse(b.created_at);
          break;
        case "consent":
          result = Number(a.consent_sms) - Number(b.consent_sms);
          break;
      }
      return sortAsc ? result : -result;
    });
  }, [
    customers,
    search,
    sortKey,
    sortAsc,
    newThisWeek,
    lapsed,
    birthdayMonth,
    optedOut,
  ]);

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

  const selected = customers.find((row) => row.id === selectedId) ?? null;

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
      return;
    }
    setSortKey(key);
    setSortAsc(false);
  }

  function toggleFlag(key: keyof CustomerFilters) {
    switch (key) {
      case "newThisWeek":
        setNewThisWeek(!newThisWeek);
        return;
      case "lapsed":
        setLapsed(!lapsed);
        return;
      case "birthdayMonth":
        setBirthdayMonth(!birthdayMonth);
        return;
      case "optedOut":
        setOptedOut(!optedOut);
        return;
    }
  }

  async function handleDelete() {
    if (!selected || !businessId) {
      return;
    }
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!selected || !businessId) {
      return;
    }
    try {
      await deleteCustomer(businessId, selected.id);
      setSelectedId(null);
      setDeleteOpen(false);
    } catch {
      setDeleteOpen(false);
    }
  }

  function handleExport() {
    exportCsv(filtered);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
            Customers
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            Every person who has joined your rewards program.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-white"
          onClick={handleExport}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      <DashboardCard>
        <div className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name or phone"
              aria-label="Search customers"
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ["newThisWeek", "New this week"],
                ["lapsed", "Lapsed 30+ days"],
                ["birthdayMonth", "Birthday this month"],
                ["optedOut", "Opted out"],
              ] as Array<[keyof CustomerFilters, string]>
            ).map(([key, label]) => (
              <button
                key={String(key)}
                type="button"
                onClick={() => toggleFlag(key)}
                aria-pressed={key === "newThisWeek" ? newThisWeek : key === "lapsed" ? lapsed : key === "birthdayMonth" ? birthdayMonth : optedOut}
                className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 ${
                  key === "newThisWeek" ? newThisWeek : key === "lapsed" ? lapsed : key === "birthdayMonth" ? birthdayMonth : optedOut
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-400">
                  {(
                    [
                      ["name", "Name"],
                      ["visits", "Visits"],
                      ["last_visit", "Last visit"],
                      ["joined", "Joined"],
                      ["consent", "Consent"],
                    ] as Array<[SortKey, string]>
                  ).map(([key, label]) => (
                    <th key={key} scope="col" className="px-2 py-2">
                      <button
                        type="button"
                        onClick={() => toggleSort(key)}
                        className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide hover:text-stone-900"
                      >
                        {label}
                        <span aria-hidden="true">{sortKey === key ? (sortAsc ? "↑" : "↓") : ""}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-6">
                      <LoadingBlock rows={1} />
                    </td>
                  </tr>
                ) : null}
                {!loading && error ? (
                  <tr>
                    <td colSpan={5} className="py-6">
                      <ErrorState
                        title="Couldn't load customers"
                        onRetry={() => void customersQuery.refetch()}
                      />
                    </td>
                  </tr>
                ) : null}
                {!loading && !error && filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6">
                      <EmptyState
                        compact
                        icon={UserRound}
                        title="No customers found"
                        description="Try a different search or clear the filters."
                      />
                    </td>
                  </tr>
                ) : null}
                {!loading &&
                  !error &&
                  filtered.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-stone-100 last:border-0 hover:bg-stone-50"
                    >
                      <td className="px-2 py-3">
                        <button
                          type="button"
                          onClick={() => setSelectedId(row.id)}
                          className="text-left font-medium text-stone-900 hover:underline"
                        >
                          {row.first_name}
                        </button>
                        <p className="mt-0.5 text-xs text-stone-500">
                          <RevealPhone phone={row.phone} />
                          {row.email ? ` · ${row.email}` : ""}
                        </p>
                      </td>
                      <td className="px-2 py-3">{row.visit_count}</td>
                      <td className="px-2 py-3">{formatDate(row.last_visit_at)}</td>
                      <td className="px-2 py-3">{formatDate(row.created_at)}</td>
                      <td className="px-2 py-3 text-xs text-stone-500">
                        {row.consent_sms || row.consent_email ? (
                          <span className="inline-flex items-center gap-1">
                            {row.consent_sms ? (
                              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : null}
                            {row.consent_email ? (
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : null}
                            Opted in
                          </span>
                        ) : (
                          "No consent"
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </DashboardCard>

      <Drawer
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
          }
        }}
      >
        {selected ? (
          <DrawerContent>
            <DrawerTitle>{selected.first_name}</DrawerTitle>
            <DrawerDescription>
              <RevealPhone phone={selected.phone} />
              {selected.email ? ` · ${selected.email}` : ""}
            </DrawerDescription>
            <CustomerVisits businessId={businessId} customerId={selected.id} />
            <CustomerTimeline businessId={businessId} customerId={selected.id} />
            <div className="mt-6 flex flex-col gap-2">
              <Button
                type="button"
                variant="destructive"
                className="h-12 justify-center gap-2 bg-white text-danger hover:bg-danger-soft"
                onClick={() => void handleDelete()}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete customer
              </Button>
            </div>
          </DrawerContent>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this customer?"
        description="This removes the customer and their reward history from LoopQR. This can't be undone."
        confirmLabel="Delete customer"
        onConfirm={() => void confirmDelete()}
        busy={false}
      />
    </div>
  );
}

function formatMoney(cents: number | null): string {
  if (cents == null) return "—";
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

function CustomerVisits({ businessId, customerId }: { businessId: string; customerId: string }) {
  const query = useQuery<VisitRow[]>({
    queryKey: ["dashboard", "customer-visits", businessId, customerId],
    queryFn: () => listCustomerVisits(businessId, customerId),
  });

  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold tracking-tight text-stone-950">Visits</h3>
      {query.isPending ? (
        <div className="mt-2"><LoadingBlock rows={2} /></div>
      ) : query.isError ? (
        <p className="mt-2 text-xs text-danger">Couldn't load visits.</p>
      ) : (query.data ?? []).length === 0 ? (
        <p className="mt-2 text-xs text-stone-500">No visits logged yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {(query.data ?? []).map((visit) => (
            <li
              key={visit.id}
              className="flex items-center justify-between gap-2 rounded-control border border-stone-100 bg-stone-50 px-3 py-2 text-xs"
            >
              <div>
                <p className="font-medium capitalize text-stone-800">
                  {visit.source.replace(/_/g, " ")}
                </p>
                <p className="text-stone-400">{formatDate(visit.occurred_at)}</p>
              </div>
              <span className="tabular-nums text-stone-700">
                {formatMoney(visit.amount_cents)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CustomerTimeline({ businessId, customerId }: { businessId: string; customerId: string }) {
  const query = useQuery<TimelineEvent[]>({
    queryKey: ["dashboard", "customer-timeline", businessId, customerId],
    queryFn: () => getCustomerTimeline(businessId, customerId),
  });

  return (
    <section className="mt-6">
      <h3 className="text-sm font-semibold tracking-tight text-stone-950">Timeline</h3>
      {query.isPending ? (
        <div className="mt-2"><LoadingBlock rows={2} /></div>
      ) : query.isError ? (
        <p className="mt-2 text-xs text-danger">Couldn't load activity.</p>
      ) : (query.data ?? []).length === 0 ? (
        <p className="mt-2 text-xs text-stone-500">No activity yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {(query.data ?? []).map((event) => (
            <li key={event.id} className="rounded-control border border-stone-100 bg-stone-50 px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium capitalize text-stone-800">{event.type.replace(/_/g, " ")}</span>
                <span className="text-stone-400">{formatDate(event.at)}</span>
              </div>
              <p className="mt-0.5 leading-5 text-stone-600">{event.title}</p>
              {event.detail ? <p className="text-stone-500">{event.detail}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}