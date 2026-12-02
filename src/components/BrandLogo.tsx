import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { getInitials, normalizeHexColor } from "@/lib/color";

interface BrandLogoProps {
  name: string;
  logoUrl: string | null;
  brandColor: string;
  className?: string;
  textClassName?: string;
}

export function BrandLogo({
  name,
  logoUrl,
  brandColor,
  className,
  textClassName,
}: BrandLogoProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const color = normalizeHexColor(brandColor);

  useEffect(() => {
    setImageFailed(false);
  }, [logoUrl]);

  if (logoUrl && !imageFailed) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        className={cn(
          "h-20 w-20 rounded-[1.75rem] border border-black/5 bg-white object-cover shadow-sm",
          className,
        )}
        onError={() => setImageFailed(true)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex h-20 w-20 items-center justify-center rounded-[1.75rem] text-2xl font-semibold tracking-tight text-white shadow-[0_12px_28px_-12px_rgba(28,25,23,0.55)] ring-1 ring-black/5",
        className,
        textClassName,
      )}
      style={{ backgroundColor: color }}
    >
      {getInitials(name)}
    </div>
  );
}
