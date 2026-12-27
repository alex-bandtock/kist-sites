import { BEACON_THEME_CSS } from './beacon/styles.js';
import { CAIRN_THEME_CSS } from './cairn/styles.js';
import { CIVIC_THEME_CSS } from './civic/styles.js';
import { THEME_TOKEN_PRESETS, type ThemeId, type ThemeTokenPreset } from './tokens.js';

export type { ThemeId } from './tokens.js';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  wcagTarget: 'AA' | 'AAA';
  css: string;
  preset: ThemeTokenPreset;
}

const THEMES: Record<ThemeId, ThemeDefinition> = {
  cairn: {
    id: 'cairn',
    name: 'Cairn',
    description: 'Warm stone heritage palette with classic serif headings for UK charities and community trusts.',
    wcagTarget: 'AA',
    css: CAIRN_THEME_CSS,
    preset: THEME_TOKEN_PRESETS.cairn,
  },
  civic: {
    id: 'civic',
    name: 'Civic',
    description: 'GOV.UK-inspired WCAG 2.1 AAA-first theme designed for clarity, advice services, and public-sector partners.',
    wcagTarget: 'AAA',
    css: CIVIC_THEME_CSS,
    preset: THEME_TOKEN_PRESETS.civic,
  },
  beacon: {
    id: 'beacon',
    name: 'Beacon',
    description: 'High-impact campaign and fundraising appeals theme with prominent Donate and Gift Aid calls to action.',
    wcagTarget: 'AA',
    css: BEACON_THEME_CSS,
    preset: THEME_TOKEN_PRESETS.beacon,
  },
};

export function getThemeDefinition(themeId?: string): ThemeDefinition {
  if (themeId === 'civic' || themeId === 'beacon' || themeId === 'cairn') {
    return THEMES[themeId];
  }
  return THEMES.cairn;
}

export function resolveTheme(themeId?: string): ThemeDefinition {
  return getThemeDefinition(themeId);
}

export function listThemes(): ThemeDefinition[] {
  return [THEMES.cairn, THEMES.civic, THEMES.beacon];
}
