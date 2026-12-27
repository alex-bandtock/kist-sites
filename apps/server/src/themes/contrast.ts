const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string): RgbColor | null {
  if (typeof hex !== 'string') return null;
  const match = HEX_COLOR_RE.exec(hex.trim());
  if (!match) return null;
  const value = match[1];
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
}

function srgbChannelToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: RgbColor): number {
  return (
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  );
}

/**
 * Computes WCAG 2.1 contrast ratio (1.0 to 21.0) between two #RRGGBB colours.
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  if (!a || !b) {
    throw new Error(`Invalid #RRGGBB color: "${hexA}" or "${hexB}"`);
  }
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks whichever of light (#FFFFFF) or dark (#111827) gives higher WCAG contrast
 * on top of `backgroundHex`.
 */
export function pickAccessibleInk(backgroundHex: string): '#FFFFFF' | '#111827' {
  const onWhite = contrastRatio(backgroundHex, '#FFFFFF');
  const onDark = contrastRatio(backgroundHex, '#111827');
  return onWhite >= onDark ? '#FFFFFF' : '#111827';
}

export interface ColorContrastReport {
  valid: boolean;
  level: 'AAA' | 'AA' | 'FAIL';
  ratioOnSurface: number;
  inkColor: '#FFFFFF' | '#111827';
  ratioWithInk: number;
  message?: string;
}

/**
 * Validates that a charity's chosen primary brand colour meets WCAG 2.1 AA (>= 4.5:1)
 * against the theme's page surface background (e.g. #FAF8F5 for Cairn).
 */
export function validateBrandColor(
  primaryHex: string,
  surfaceHex = '#FAF8F5',
): ColorContrastReport {
  if (!parseHexColor(primaryHex)) {
    return {
      valid: false,
      level: 'FAIL',
      ratioOnSurface: 0,
      inkColor: '#FFFFFF',
      ratioWithInk: 0,
      message: 'Primary colour must be a valid 6-digit hex code (e.g. #1E4D3B).',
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
      message: `Contrast ratio ${ratioOnSurface.toFixed(2)}:1 on page background is below WCAG 2.1 AA minimum (4.5:1). Choose a darker shade.`,
    };
  }

  const level = rawRatioOnSurface >= 7.0 ? 'AAA' : 'AA';
  return {
    valid: true,
    level,
    ratioOnSurface,
    inkColor,
    ratioWithInk,
  };
}
