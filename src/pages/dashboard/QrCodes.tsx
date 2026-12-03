import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, Plus, Printer, QrCode as QrCodeIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DashboardCard,
  EmptyState,
  ErrorState,
  LoadingBlock,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { createQrCode, listQrCodes, updateQrCode } from "@/lib/dashboard/api";
import {
  buildLandingUrl,
  createQrDataUrl,
  downloadQrPng,
  downloadQrSvg,
} from "@/lib/qr";
import type { QrCodeRow } from "@/lib/dashboard/types";

function PrintCard({ slug, label, code, color }: { slug: string; label: string; code: string; color: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    createQrDataUrl(buildLandingUrl(slug, code), 512)
      .then((next) => {
        if (!cancelled) {
          setDataUrl(next);
        }
      })
      .catch(() => {
        // Print layout degrades gracefully without the image.
      });
    return () => {
      cancelled = true;
    };
  }, [slug, code]);

  return (
    <div className="print-card rounded-card border border-stone-200 bg-white p-5 text-center shadow-card">
      <div
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      >
        <QrCodeIcon className="h-7 w-7 text-white" />
      </div>
      <p className="mt-3 text-sm font-semibold text-stone-900">{label}</p>
      <p className="font-mono text-xs text-stone-500">{code}</p>
      <div className="mx-auto mt-4 h-28 w-28 rounded-xl border border-stone-200 bg-white p-2">
        {dataUrl ? (
          <img src={dataUrl} alt="" className="h-full w-full" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-stone-300">
            <Loader2 className="h-5 w-5 " aria-hidden="true" />
          </div>
        )}
      </div>
      <p className="mt-3 break-all text-[11px] text-stone-500">{buildLandingUrl(slug, code)}</p>
    </div>
  );
}

function PrintSheet({ businessId, slug, color }: { businessId: string; slug: string; color: string }) {
  const qrQuery = useQuery<QrCodeRow[]>({
    queryKey: ["dashboard", "qr-codes", businessId],
    queryFn: () => listQrCodes(businessId),
  });

  const active = (qrQuery.data ?? []).filter((row) => row.active);

  return (
    <div className="print-sheet grid gap-6 sm:grid-cols-2">
      {active.length === 0 ? (
        <p className="text-sm text-stone-500">No active QR codes to print yet.</p>
      ) : (
        active.map((row) => (
          <PrintCard key={row.id} slug={slug} label={row.label} code={row.code} color={color} />
        ))
      )}
    </div>
  );
}

export default function QrCodes() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const slug = activeMembership?.business?.slug ?? "";

  const qrQuery = useQuery<QrCodeRow[]>({
    queryKey: ["dashboard", "qr-codes", businessId],
    queryFn: () => listQrCodes(businessId!),
    enabled: Boolean(businessId),
  });

  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showPrint, setShowPrint] = useState(false);

  const qrCodes = qrQuery.data ?? [];
  const loading = qrQuery.isPending;
  const error = qrQuery.isError;
  const color = activeMembership?.business?.brand_color ?? "#1C1917";

  async function handleCreate() {
    if (!businessId || !label.trim() || creating) {
      return;
    }
    setCreating(true);
    try {
      await createQrCode({ businessId, slug, label: label.trim() });
      setLabel("");
    } catch {
      // Keep the form value so the owner can retry.
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(qr: QrCodeRow) {
    const next = window.prompt("Rename this QR code", qr.label);
    if (!next?.trim()) {
      return;
    }
    setBusyId(qr.id);
    try {
      await updateQrCode(qr.id, { label: next.trim() });
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggle(qr: QrCodeRow, active: boolean) {
    setBusyId(qr.id);
    try {
      await updateQrCode(qr.id, { active });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownloadPng(qr: QrCodeRow) {
    try {
      await downloadQrPng({ slug, label: qr.label, code: qr.code });
    } catch {
      // Toast handled upstream.
    }
  }

  async function handleDownloadSvg(qr: QrCodeRow) {
    try {
      await downloadQrSvg({ slug, label: qr.label, code: qr.code });
    } catch {
      // Toast handled upstream.
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
            QR codes
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-stone-500">
            Create and print the codes customers scan.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-11 bg-white"
          onClick={() => setShowPrint(true)}
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print sheet
        </Button>
      </div>

      {loading ? <LoadingBlock rows={3} /> : null}
      {error ? (
        <ErrorState
          title="Couldn't load QR codes"
          description="Check the connection and try again."
          onRetry={() => void qrQuery.refetch()}
        />
      ) : null}

      {!loading && !error ? (
        <>
          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">
              Create a code
            </h2>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Table 12"
                aria-label="QR code label"
                className="h-11"
              />
              <Button
                type="button"
                className="h-11 shrink-0 gap-2 bg-stone-900 text-white hover:bg-stone-800"
                disabled={creating || !label.trim()}
                onClick={() => void handleCreate()}
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 " aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                Add QR code
              </Button>
            </div>
          </DashboardCard>

          <DashboardCard>
            <h2 className="text-base font-semibold tracking-tight text-stone-950">
              Codes
            </h2>
            {qrCodes.length === 0 ? (
              <EmptyState
                icon={QrCodeIcon}
                title="No QR codes yet"
                description="Create one to start collecting scans."
              />
            ) : (
              <ul className="mt-4 space-y-3">
                {qrCodes.map((qr) => (
                  <li
                    key={qr.id}
                    className="rounded-card border border-stone-200 bg-white p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-stone-900">{qr.label}</p>
                        <p className="font-mono text-xs text-stone-500">{qr.code}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 bg-white"
                          disabled={busyId === qr.id}
                          onClick={() => void handleRename(qr)}
                        >
                          Rename
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 bg-white"
                          disabled={busyId === qr.id}
                          onClick={() => void handleToggle(qr, !qr.active)}
                        >
                          {busyId === qr.id ? (
                            <Loader2 className="h-4 w-4 " aria-hidden="true" />
                          ) : qr.active ? (
                            "Deactivate"
                          ) : (
                            "Activate"
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 bg-white"
                          disabled={busyId === qr.id}
                          onClick={() => void handleDownloadPng(qr)}
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                          PNG
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 bg-white"
                          disabled={busyId === qr.id}
                          onClick={() => void handleDownloadSvg(qr)}
                        >
                          <Download className="h-4 w-4" aria-hidden="true" />
                          SVG
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>

          {showPrint ? (
            <div className="no-print">
              <Button
                type="button"
                variant="outline"
                className="mb-4 h-11 bg-white"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print this sheet
              </Button>
              <PrintSheet businessId={businessId ?? ""} slug={slug} color={color} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
