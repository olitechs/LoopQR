const FALLBACK_COLOR = "#1C1917";

export function normalizeHexColor(value: string | null | undefined): string {
  if (!value) {
    return FALLBACK_COLOR;
  }

  const color = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : FALLBACK_COLOR;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const color = normalizeHexColor(hex).slice(1);
  return {
    r: Number.parseInt(color.slice(0, 2), 16),
    g: Number.parseInt(color.slice(2, 4), 16),
    b: Number.parseInt(color.slice(4, 6), 16),
  };
}

export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function brandGradient(hex: string): string {
  const color = normalizeHexColor(hex);
  return [
    `radial-gradient(130% 90% at 50% -15%, ${withAlpha(color, 0.22)} 0%, ${withAlpha(color, 0.08)} 38%, rgba(250, 250, 249, 0) 72%)`,
    "linear-gradient(180deg, #fcfcfb 0%, #f8f7f5 100%)",
  ].join(", ");
}

export const neutralGradient = [
  "radial-gradient(120% 85% at 50% -15%, rgba(120, 113, 108, 0.12) 0%, rgba(120, 113, 108, 0.04) 42%, rgba(250, 250, 249, 0) 72%)",
  "linear-gradient(180deg, #fcfcfb 0%, #f8f7f5 100%)",
].join(", ");

function channelLuminance(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export function whiteTextContrast(hex: string): {
  ratio: number;
  passesAA: boolean;
} {
  const ratio = contrastRatio("#FFFFFF", normalizeHexColor(hex));
  return { ratio: Math.round(ratio * 100) / 100, passesAA: ratio >= 4.5 };
}

export function readableTextColor(hex: string): string {
  return contrastRatio("#FFFFFF", normalizeHexColor(hex)) >= 4.5
    ? "#FFFFFF"
    : "#1C1917";
}

export function mixWithWhite(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex);
  const mix = (channel: number) =>
    Math.round(channel + (255 - channel) * Math.min(1, Math.max(0, amount)));
  return `#${[mix(r), mix(g), mix(b)]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return "LQ";
  }

  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }

  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
