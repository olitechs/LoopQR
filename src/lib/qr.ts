import QRCode from "qrcode";

const DEFAULT_QR_OPTIONS = {
  errorCorrectionLevel: "M" as const,
  margin: 2,
  color: {
    dark: "#1c1917",
    light: "#ffffff",
  },
};

const CANONICAL_SITE_URL = "https://loopqrs.vercel.app";

export function getSiteBaseUrl(): string {
  const configured = import.meta.env.VITE_SITE_URL?.trim();

  // QR codes are customer-facing assets. Never encode localhost or a LAN
  // address just because the dashboard was opened in a local environment.
  if (configured) {
    try {
      const parsed = new URL(configured);
      const hostname = parsed.hostname.toLowerCase();
      const isLocalHost =
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "::1" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local");

      if (parsed.protocol === "https:" && !isLocalHost) {
        return parsed.origin;
      }
    } catch {
      // Fall back to the canonical public site below.
    }
  }

  return CANONICAL_SITE_URL;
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

export async function createQrSvg(value: string, size = 512): Promise<string> {
  return QRCode.toString(value, {
    ...DEFAULT_QR_OPTIONS,
    width: size,
  });
}

export async function downloadQrSvg({
  slug,
  label,
  code,
}: {
  slug: string;
  label: string;
  code: string;
}): Promise<void> {
  const svg = await createQrSvg(buildLandingUrl(slug, code), 1024);
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `loopqr-${fileSafe(slug)}-${fileSafe(label)}.svg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
