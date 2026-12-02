import QRCode from "qrcode";

const DEFAULT_QR_OPTIONS = {
  errorCorrectionLevel: "M" as const,
  margin: 2,
  color: {
    dark: "#1c1917",
    light: "#ffffff",
  },
};

export function getSiteBaseUrl(): string {
  const configured = import.meta.env.VITE_SITE_URL?.trim();
  const base = configured || window.location.origin;
  return base.replace(/\/+$/, "");
}

export function buildLandingUrl(slug: string, code: string): string {
  return `${getSiteBaseUrl()}/b/${encodeURIComponent(slug)}?q=${encodeURIComponent(code)}`;
}

export function createQrDataUrl(value: string, size = 512): Promise<string> {
  return QRCode.toDataURL(value, {
    ...DEFAULT_QR_OPTIONS,
    width: size,
  });
}

function fileSafe(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function downloadQrPng({
  slug,
  label,
  code,
}: {
  slug: string;
  label: string;
  code: string;
}): Promise<void> {
  const dataUrl = await createQrDataUrl(buildLandingUrl(slug, code), 1024);
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `loopqr-${fileSafe(slug)}-${fileSafe(label)}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
