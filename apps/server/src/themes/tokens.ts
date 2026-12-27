import type { SiteThemeConfig } from '../db/schema.js';
import {
  pickAccessibleInk,
  validateBrandColor,
  type ColorContrastReport,
} from './contrast.js';

export type ThemeId = 'cairn' | 'civic' | 'beacon';

export interface ThemeTokenPreset {
  surface: string;
  surfaceAlt: string;
  ink: string;
  inkMuted: string;
  border: string;
  focusRing: string;
  defaultPrimary: string;
  defaultAccent: string;
}

export interface ResolvedThemeTokens {
  surface: string;
  surfaceAlt: string;
  ink: string;
  inkMuted: string;
  border: string;
  primary: string;
  primaryInk: string;
  accent: string;
  accentInk: string;
  focusRing: string;
}

export const THEME_TOKEN_PRESETS: Record<ThemeId, ThemeTokenPreset> = {
  cairn: {
    surface: '#FAF8F5',
    surfaceAlt: '#F1ECE4',
    ink: '#161A1D',
    inkMuted: '#4A5560',
    border: '#D5CFC5',
    focusRing: '#FFDD00',
    defaultPrimary: '#1E4D3B',
    defaultAccent: '#8C3B2B',
  },
  civic: {
    surface: '#FFFFFF',
    surfaceAlt: '#F3F4F6',
    ink: '#0B0C0C',
    inkMuted: '#454A4C',
    border: '#B1B4B6',
    focusRing: '#FFDD00',
    defaultPrimary: '#003078',
    defaultAccent: '#005A30',
  },
  beacon: {
    surface: '#FFFFFF',
    surfaceAlt: '#F5F7FA',
    ink: '#111827',
    inkMuted: '#4B5563',
    border: '#D1D5DB',
    focusRing: '#FFDD00',
    defaultPrimary: '#0F4C81',
    defaultAccent: '#B91C1C',
  },
};

export function getThemeTokenPreset(themeId?: string): ThemeTokenPreset {
  if (themeId === 'civic' || themeId === 'beacon' || themeId === 'cairn') {
    return THEME_TOKEN_PRESETS[themeId];
  }
  return THEME_TOKEN_PRESETS.cairn;
}

export function validateBrandColorForTheme(
  hex: string,
  themeId?: string,
): ColorContrastReport {
  const preset = getThemeTokenPreset(themeId);
  const surfaceReport = validateBrandColor(hex, preset.surface);
  if (!surfaceReport.valid) {
    return surfaceReport;
  }

  const surfaceAltReport = validateBrandColor(hex, preset.surfaceAlt);
  if (!surfaceAltReport.valid) {
    return {
      ...surfaceAltReport,
      message: `Contrast ratio ${surfaceAltReport.ratioOnSurface.toFixed(2)}:1 on secondary surface (${preset.surfaceAlt}) is below WCAG 2.1 AA minimum (4.5:1). Choose a darker shade.`,
    };
  }

  return surfaceAltReport.ratioOnSurface < surfaceReport.ratioOnSurface
    ? surfaceAltReport
    : surfaceReport;
}

export function resolveThemeTokens(config: SiteThemeConfig): ResolvedThemeTokens {
  const preset = getThemeTokenPreset(config.themeId);

  const primaryReport = validateBrandColorForTheme(config.primaryColor, config.themeId);
  const primary = primaryReport.valid ? config.primaryColor.trim() : preset.defaultPrimary;
  const primaryInk = pickAccessibleInk(primary);

  const rawAccent = config.accentColor ?? preset.defaultAccent;
  const accentReport = validateBrandColorForTheme(rawAccent, config.themeId);
  const accent = accentReport.valid ? rawAccent.trim() : preset.defaultAccent;
  const accentInk = pickAccessibleInk(accent);

  return {
    surface: preset.surface,
    surfaceAlt: preset.surfaceAlt,
    ink: preset.ink,
    inkMuted: preset.inkMuted,
    border: preset.border,
    primary,
    primaryInk,
    accent,
    accentInk,
    focusRing: preset.focusRing,
  };
}

export function buildThemeCssVariables(tokens: ResolvedThemeTokens): string {
  return `:root{--ks-surface:${tokens.surface};--ks-surface-alt:${tokens.surfaceAlt};--ks-ink:${tokens.ink};--ks-ink-muted:${tokens.inkMuted};--ks-border:${tokens.border};--ks-primary:${tokens.primary};--ks-primary-ink:${tokens.primaryInk};--ks-accent:${tokens.accent};--ks-accent-ink:${tokens.accentInk};--ks-focus:${tokens.focusRing};}`;
}
