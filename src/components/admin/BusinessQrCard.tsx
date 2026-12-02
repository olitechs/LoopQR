import { useState } from "react";
import { Link } from "react-router-dom";
import { Download, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BrandLogo } from "@/components/BrandLogo";
import { QrPreview } from "@/components/admin/QrPreview";
import { Button } from "@/components/ui/button";
import { buildLandingUrl, downloadQrPng } from "@/lib/qr";
import type { Business, QrCode } from "@/lib/types";

interface BusinessQrCardProps {
  business: Business;
  qrCodes: QrCode[];
}

function QrRow({ business, qrCode }: { business: Business; qrCode: QrCode }) {
  const [downloading, setDownloading] = useState(false);
  const landingUrl = buildLandingUrl(business.slug, qrCode.code);

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadQrPng({
        slug: business.slug,
        label: qrCode.label,
        code: qrCode.code,
      });
      toast.success("QR code downloaded");
    } catch {
      toast.error("Could not create the QR code");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <li className="flex items-center gap-3 border-t border-stone-100 py-4 first:border-t-0 first:pt-1 last:pb-1">
      <QrPreview value={landingUrl} label={`${business.name} — ${qrCode.label}`} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-stone-900">
          {qrCode.label}
        </p>
        <p className="mt-0.5 truncate font-mono text-[11px] text-stone-400">
          {qrCode.code}
        </p>
      </div>

      <Button
        type="button"
        variant="outline"
        className="h-11 shrink-0 gap-1.5 rounded-xl border-stone-200 bg-white px-3 text-xs font-semibold"
        onClick={handleDownload}
        disabled={downloading}
        aria-label={`Download PNG for ${qrCode.label}`}
      >
        {downloading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="h-4 w-4" aria-hidden="true" />
        )}
        <span>Download</span>
      </Button>
    </li>
  );
}

export function BusinessQrCard({ business, qrCodes }: BusinessQrCardProps) {
  return (
    <section className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-3 pb-3">
        <BrandLogo
          name={business.name}
          logoUrl={business.logo_url}
          brandColor={business.brand_color}
          className="h-11 w-11 rounded-xl text-sm"
        />
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight text-stone-950">
            {business.name}
          </h2>
          <p className="mt-0.5 text-xs capitalize text-stone-400">
            {business.business_type} · {qrCodes.length}{" "}
            {qrCodes.length === 1 ? "QR code" : "QR codes"}
          </p>
        </div>
      </div>

      {qrCodes.length > 0 ? (
        <ul>
          {qrCodes.map((qrCode) => (
            <QrRow key={qrCode.id} business={business} qrCode={qrCode} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-stone-100 pt-4 text-sm text-stone-400">
          No QR codes for this business yet.
        </p>
      )}

      <Link
        to={`/staff/redeem/${business.slug}`}
        className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-stone-200 bg-stone-50/50 text-xs font-semibold text-stone-600 transition-colors hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:ring-offset-2"
      >
        <KeyRound className="h-4 w-4" aria-hidden="true" />
        Staff redeem
      </Link>
    </section>
  );
}
