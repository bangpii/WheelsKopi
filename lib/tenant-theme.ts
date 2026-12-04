/**
 * Utilitas tema warna per Store/cabang.
 *
 * User memilih satu warna dasar (hex). Dari warna itu sistem menurunkan warna
 * utama, warna pudar untuk menu aktif, border, ring, dan grafik untuk mode
 * light maupun dark. Wheels Pusat tidak memakai fungsi ini dan tetap memakai
 * tema merah bawaan di globals.css.
 */

export const DEFAULT_STORE_THEME = "#D51F2B";

const HEX_COLOR = /^#?([0-9a-f]{6})$/i;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface TenantThemePalette {
  primary: string;
  primaryForeground: string;
  primarySoft: string;
  accent: string;
  accentForeground: string;
  ring: string;
  primaryBorder: string;
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  chart5: string;
  shadowLift: string;
}

export interface TenantTheme {
  light: TenantThemePalette;
  dark: TenantThemePalette;
}

/** Normalisasi input warna menjadi "#RRGGBB"; undefined jika bukan hex valid. */
export function normalizeThemeColor(value: string | null | undefined) {
  const match = String(value ?? "").trim().match(HEX_COLOR);

  return match ? `#${match[1].toUpperCase()}` : undefined;
}

function hexToRgb(hex: string): Rgb {
  const normalized = normalizeThemeColor(hex) ?? DEFAULT_STORE_THEME;

  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

function componentToHex(value: number) {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, "0");
}

function rgbToHex({ r, g, b }: Rgb) {
  return `#${componentToHex(r)}${componentToHex(g)}${componentToHex(b)}`.toUpperCase();
}

/** Campur `base` dengan `target`; targetWeight 0 = base, 1 = target. */
function mix(base: string, target: string, targetWeight: number): string {
  const from = hexToRgb(base);
  const to = hexToRgb(target);

  return rgbToHex({
    r: from.r + (to.r - from.r) * targetWeight,
    g: from.g + (to.g - from.g) * targetWeight,
    b: from.b + (to.b - from.b) * targetWeight,
  });
}

function rgba(hex: string, alpha: number) {
  const { r, g, b } = hexToRgb(hex);

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function relativeLuminance(hex: string) {
  const { r, g, b } = hexToRgb(hex);

  const channels = [r, g, b].map((channel) => {
    const value = channel / 255;

    return value <= 0.03928
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  });

  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(a: string, b: string) {
  const light = Math.max(relativeLuminance(a), relativeLuminance(b));
  const dark = Math.min(relativeLuminance(a), relativeLuminance(b));

  return (light + 0.05) / (dark + 0.05);
}

const INK = "#1C0508";

const WHITE = "#FFFFFF";

const DARK_BASE = "#0C0B0E";

function readableForeground(background: string) {
  return contrastRatio(background, WHITE) >= contrastRatio(background, INK)
    ? WHITE
    : INK;
}

function lightPalette(primary: string): TenantThemePalette {
  const accentForeground = mix(primary, "#000000", 0.3);
  const chart2 = mix(primary, WHITE, 0.2);
  const chart3 = mix(primary, WHITE, 0.45);
  const chart4 = mix(primary, "#000000", 0.28);

  return {
    primary,
    primaryForeground: readableForeground(primary),
    primarySoft: mix(primary, WHITE, 0.92),
    accent: mix(primary, WHITE, 0.9),
    accentForeground,
    ring: rgba(primary, 0.35),
    primaryBorder: rgba(primary, 0.22),
    chart1: primary,
    chart2,
    chart3,
    chart4,
    chart5: mix(primary, "#4A4550", 0.55),
    shadowLift: `0 2px 4px rgba(18, 14, 21, 0.04), 0 22px 48px -20px ${rgba(primary, 0.28)}`,
  };
}

function darkPalette(primary: string): TenantThemePalette {
  const brightPrimary = mix(primary, WHITE, 0.22);
  const accentForeground = mix(brightPrimary, WHITE, 0.6);
  const chart2 = mix(brightPrimary, WHITE, 0.14);
  const chart3 = mix(brightPrimary, WHITE, 0.4);
  const chart4 = mix(brightPrimary, "#000000", 0.24);

  return {
    primary: brightPrimary,
    primaryForeground: readableForeground(brightPrimary),
    primarySoft: mix(brightPrimary, DARK_BASE, 0.87),
    accent: mix(brightPrimary, DARK_BASE, 0.84),
    accentForeground,
    ring: rgba(brightPrimary, 0.42),
    primaryBorder: rgba(brightPrimary, 0.3),
    chart1: brightPrimary,
    chart2,
    chart3,
    chart4,
    chart5: mix(brightPrimary, "#6B6570", 0.6),
    shadowLift: `0 1px 0 rgba(255, 255, 255, 0.04) inset, 0 26px 64px -26px ${rgba(brightPrimary, 0.25)}`,
  };
}

export function buildTenantPalette(themeColor: string): TenantTheme {
  const primary = normalizeThemeColor(themeColor) ?? DEFAULT_STORE_THEME;

  return {
    light: lightPalette(primary),
    dark: darkPalette(primary),
  };
}

function paletteToCss(palette: TenantThemePalette) {
  return [
    `--primary: ${palette.primary};`,
    `--primary-foreground: ${palette.primaryForeground};`,
    `--primary-soft: ${palette.primarySoft};`,
    `--accent: ${palette.accent};`,
    `--accent-foreground: ${palette.accentForeground};`,
    `--ring: ${palette.ring};`,
    `--primary-border: ${palette.primaryBorder};`,
    `--chart-1: ${palette.chart1};`,
    `--chart-2: ${palette.chart2};`,
    `--chart-3: ${palette.chart3};`,
    `--chart-4: ${palette.chart4};`,
    `--chart-5: ${palette.chart5};`,
    `--shadow-lift: ${palette.shadowLift};`,
  ].join("\n");
}

/** CSS yang dipasang hanya untuk website cabang yang punya warna tema. */
export function buildTenantThemeCss(themeColor: string) {
  const theme = buildTenantPalette(themeColor);

  return `html:root {\n${paletteToCss(theme.light)}\n}\n\nhtml.dark {\n${paletteToCss(theme.dark)}\n}`;
}
