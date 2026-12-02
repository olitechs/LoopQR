import { useEffect, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { createQrDataUrl } from "@/lib/qr";
import { cn } from "@/lib/utils";

interface QrPreviewProps {
  value: string;
  label: string;
  className?: string;
}

export function QrPreview({ value, label, className }: QrPreviewProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setFailed(false);

    createQrDataUrl(value, 240)
      .then((nextDataUrl) => {
        if (!cancelled) {
          setDataUrl(nextDataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [value]);

  if (failed) {
    return (
      <div
        className={cn(
          "flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50 text-center text-[10px] leading-tight text-stone-400",
          className,
        )}
      >
        <span>
          QR
          <br />
          unavailable
        </span>
      </div>
    );
  }

  if (!dataUrl) {
    return <Skeleton className={cn("h-20 w-20 rounded-xl", className)} />;
  }

  return (
    <img
      src={dataUrl}
      alt={`QR code for ${label}`}
      width={80}
      height={80}
      className={cn(
        "h-20 w-20 rounded-xl border border-stone-200 bg-white object-contain p-1",
        className,
      )}
    />
  );
}
