import type { SiteThemeConfig } from '../db/schema.js';
import { pickAccessibleInk, validateBrandColor } from './contrast.js';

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

const DEFAULT_PRIMARY = '#1E4D3B';
const DEFAULT_ACCENT = '#8C3B2B';

export function resolveThemeTokens(config: SiteThemeConfig): ResolvedThemeTokens {
  const surface = config.themeId === 'civic' ? '#FFFFFF' : '#FAF8F5';
  const surfaceAlt = config.themeId === 'civic' ? '#F3F4F6' : '#F1ECE4';

  const primaryReport = validateBrandColor(config.primaryColor, surface);
  const primary = primaryReport.valid ? config.primaryColor : DEFAULT_PRIMARY;
  const primaryInk = pickAccessibleInk(primary);

  const rawAccent = config.accentColor ?? DEFAULT_ACCENT;
  const accentReport = validateBrandColor(rawAccent, surface);
  const accent = accentReport.valid ? rawAccent : DEFAULT_ACCENT;
  const accentInk = pickAccessibleInk(accent);

  return {
    surface,
    surfaceAlt,
    ink: '#161A1D',
    inkMuted: '#4A5560',
    border: '#D5CFC5',
    primary,
    primaryInk,
    accent,
    accentInk,
    focusRing: '#FFDD00',
  };
}

export function buildThemeCssVariables(tokens: ResolvedThemeTokens): string {
  return `:root{--ks-surface:${tokens.surface};--ks-surface-alt:${tokens.surfaceAlt};--ks-ink:${tokens.ink};--ks-ink-muted:${tokens.inkMuted};--ks-border:${tokens.border};--ks-primary:${tokens.primary};--ks-primary-ink:${tokens.primaryInk};--ks-accent:${tokens.accent};--ks-accent-ink:${tokens.accentInk};--ks-focus:${tokens.focusRing};}`;
}
