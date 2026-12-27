export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type ThemeId = 'cairn' | 'civic' | 'beacon';

export const THEME_SURFACES: Record<ThemeId, string> = {
  cairn: '#FAF8F5',
  civic: '#FFFFFF',
  beacon: '#FFFFFF',
};

export function parseHexColor(hex: string): RgbColor | null {
  const cleaned = hex.trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(cleaned);
  if (!match) return null;
  const intVal = Number.parseInt(match[1]!, 16);
  return {
    r: (intVal >> 16) & 0xff,
    g: (intVal >> 8) & 0xff,
    b: intVal & 0xff,
  };
}

function srgbChannelToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbChannelToLinear(rgb.r);
  const g = srgbChannelToLinear(rgb.g);
  const b = srgbChannelToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const rgbA = parseHexColor(hexA);
  const rgbB = parseHexColor(hexB);
  if (!rgbA || !rgbB) return 0;
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickAccessibleInk(backgroundHex: string): '#FFFFFF' | '#111827' {
  const withWhite = contrastRatio(backgroundHex, '#FFFFFF');
  const withNearBlack = contrastRatio(backgroundHex, '#111827');
  return withWhite >= withNearBlack ? '#FFFFFF' : '#111827';
}

export interface ColorContrastReport {
  valid: boolean;
  level: 'AAA' | 'AA' | 'FAIL';
  ratioOnSurface: number;
  inkColor: '#FFFFFF' | '#111827';
  ratioWithInk: number;
  message?: string;
}

export function validateBrandColor(
  primaryHex: string,
  surfaceHex = '#FAF8F5',
): ColorContrastReport {
  const parsed = parseHexColor(primaryHex);
  if (!parsed) {
    return {
      valid: false,
      level: 'FAIL',
      ratioOnSurface: 0,
      inkColor: '#FFFFFF',
      ratioWithInk: 0,
      message: 'Brand colour must be a valid 6-digit hex value such as #1B4D3E.',
    };
  }

  const rawRatioOnSurface = contrastRatio(primaryHex, surfaceHex);
  const inkColor = pickAccessibleInk(primaryHex);
  const rawRatioWithInk = contrastRatio(primaryHex, inkColor);

  const ratioOnSurface = Math.floor(rawRatioOnSurface * 100) / 100;
  const ratioWithInk = Math.floor(rawRatioWithInk * 100) / 100;

  if (rawRatioOnSurface < 4.5) {
    return {
      valid: false,
      level: 'FAIL',
      ratioOnSurface,
      inkColor,
      ratioWithInk,
      message: `Contrast ratio ${ratioOnSurface.toFixed(2)}:1 against page background fails WCAG 2.1 AA (minimum 4.5:1 required). Please choose a darker shade.`,
    };
  }

  return {
    valid: true,
    level: rawRatioOnSurface >= 7.0 ? 'AAA' : 'AA',
    ratioOnSurface,
    inkColor,
    ratioWithInk,
  };
}
