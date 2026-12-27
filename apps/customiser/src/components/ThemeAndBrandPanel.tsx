import type { ChangeEvent } from 'react';
import {
  THEME_SURFACES,
  validateBrandColor,
  type ColorContrastReport,
  type ThemeId,
} from '../contrast';
import type {
  EnabledSections,
  NavItemConfig,
  SiteThemeConfig,
  ThemeMeta,
} from '../types';

const THEME_ALT_SURFACES: Record<ThemeId, string> = {
  cairn: '#F1ECE4',
  civic: '#F3F4F6',
  beacon: '#F5F7FA',
};

function validateBrandColorOnThemeSurfaces(
  hex: string,
  themeId: ThemeId,
): ColorContrastReport {
  const surface = THEME_SURFACES[themeId] ?? '#FAF8F5';
  const surfaceAlt = THEME_ALT_SURFACES[themeId] ?? '#F1ECE4';
  const surfaceReport = validateBrandColor(hex, surface);
  if (!surfaceReport.valid) return surfaceReport;

  const altReport = validateBrandColor(hex, surfaceAlt);
  if (!altReport.valid) {
    return {
      ...altReport,
      message: `Contrast ratio ${altReport.ratioOnSurface.toFixed(2)}:1 against secondary surface (${surfaceAlt}) fails WCAG 2.1 AA (minimum 4.5:1 required). Please choose a darker shade.`,
    };
  }

  return altReport.ratioOnSurface < surfaceReport.ratioOnSurface ? altReport : surfaceReport;
}

const DEFAULT_THEMES: ThemeMeta[] = [
  {
    id: 'cairn',
    name: 'Cairn',
    description: 'Warm Editorial — welcoming charity typography on a soft stone surface.',
    wcagTarget: 'AA',
  },
  {
    id: 'civic',
    name: 'Civic',
    description: 'GOV.UK-Inspired AAA — high-contrast public-service clarity and focus.',
    wcagTarget: 'AAA',
  },
  {
    id: 'beacon',
    name: 'Beacon',
    description: 'Campaign & Appeals — bold storytelling built for fundraising and impact.',
    wcagTarget: 'AA',
  },
];

const SECTION_LABELS: Array<{ key: keyof EnabledSections; label: string }> = [
  { key: 'services', label: 'Support Services' },
  { key: 'events', label: 'Events & Workshops' },
  { key: 'news', label: 'News & Updates' },
  { key: 'appeals', label: 'Fundraising Appeals' },
  { key: 'team', label: 'Team & Trustees' },
  { key: 'policies', label: 'Policies & Governance' },
];

export interface ThemeAndBrandPanelProps {
  draft: SiteThemeConfig;
  themes: ThemeMeta[];
  saving: boolean;
  saveStatus: string | null;
  saveError: string | null;
  onChange: (next: SiteThemeConfig) => void;
  onSave: () => void;
}

function ContrastBadge({
  level,
  ratio,
}: {
  level: 'AAA' | 'AA' | 'FAIL';
  ratio: number;
}) {
  const badgeText =
    level === 'AAA' ? 'AAA Pass' : level === 'AA' ? 'AA Pass' : 'FAIL < 4.5:1';
  const badgeClass =
    level === 'AAA'
      ? 'ks-badge ks-badge-aaa'
      : level === 'AA'
        ? 'ks-badge ks-badge-aa'
        : 'ks-badge ks-badge-fail';
  return (
    <span className="ks-contrast-readout">
      <strong className="ks-ratio-value">{ratio.toFixed(2)}:1</strong>
      <span className={badgeClass}>{badgeText}</span>
    </span>
  );
}

export function ThemeAndBrandPanel({
  draft,
  themes,
  saving,
  saveStatus,
  saveError,
  onChange,
  onSave,
}: ThemeAndBrandPanelProps) {
  const themeOptions = themes.length > 0 ? themes : DEFAULT_THEMES;
  const surface = THEME_SURFACES[draft.themeId] ?? '#FAF8F5';
  const surfaceAlt = THEME_ALT_SURFACES[draft.themeId] ?? '#F1ECE4';
  const primaryReport = validateBrandColorOnThemeSurfaces(draft.primaryColor, draft.themeId);
  const accentReport =
    draft.accentColor && draft.accentColor.trim().length > 0
      ? validateBrandColorOnThemeSurfaces(draft.accentColor, draft.themeId)
      : null;

  const contrastBlocked =
    !primaryReport.valid || Boolean(accentReport && !accentReport.valid);

  function updateField<K extends keyof SiteThemeConfig>(
    key: K,
    value: SiteThemeConfig[K],
  ) {
    onChange({ ...draft, [key]: value });
  }

  function toggleSection(key: keyof EnabledSections) {
    onChange({
      ...draft,
      enabledSections: {
        ...draft.enabledSections,
        [key]: !draft.enabledSections[key],
      },
    });
  }

  const navItems: NavItemConfig[] = draft.navItems ?? [];

  function addNavItem() {
    const id = `nav-${Date.now()}-${navItems.length + 1}`;
    onChange({
      ...draft,
      navItems: [
        ...navItems,
        {
          id,
          href: '/about',
          labels: { 'en-GB': 'New link' },
          visible: true,
        },
      ],
    });
  }

  function updateNavItem(index: number, patch: Partial<NavItemConfig>) {
    const next = navItems.map((item, i) => (i === index ? { ...item, ...patch } : item));
    onChange({ ...draft, navItems: next });
  }

  function updateNavLabel(index: number, locale: string, value: string) {
    const item = navItems[index];
    if (!item) return;
    const nextLabels = { ...item.labels };
    if (value.trim().length === 0 && locale !== 'en-GB') {
      delete nextLabels[locale];
    } else {
      nextLabels[locale] = value;
    }
    updateNavItem(index, { labels: nextLabels });
  }

  function moveNavItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= navItems.length) return;
    const next = [...navItems];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    onChange({ ...draft, navItems: next });
  }

  function removeNavItem(index: number) {
    const next = navItems.filter((_, i) => i !== index);
    onChange({ ...draft, navItems: next.length > 0 ? next : undefined });
  }

  return (
    <div className="ks-panel-stack">
      {/* 1. Theme Picker */}
      <fieldset className="ks-card">
        <legend className="ks-card-title">1. Choose your charity theme</legend>
        <p className="ks-help">
          All three themes are built for UK accessibility standards with zero tracking cookies.
        </p>
        <div className="ks-theme-grid" role="radiogroup" aria-label="Charity site theme">
          {themeOptions.map((theme) => {
            const selected = draft.themeId === theme.id;
            return (
              <label
                key={theme.id}
                className={`ks-theme-card ${selected ? 'ks-theme-card-selected' : ''}`}
              >
                <input
                  type="radio"
                  name="themeId"
                  value={theme.id}
                  checked={selected}
                  onChange={() => updateField('themeId', theme.id as ThemeId)}
                />
                <span className="ks-theme-card-header">
                  <strong>{theme.name}</strong>
                  <span className="ks-pill">WCAG {theme.wcagTarget}</span>
                </span>
                <span className="ks-theme-card-desc">{theme.description}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {/* 2. Brand Colours with live WCAG 2.1 Guardrail */}
      <section className="ks-card" aria-labelledby="brand-colours-heading">
        <h2 id="brand-colours-heading" className="ks-card-title">
          2. Brand colours (WCAG 2.1 AA enforced)
        </h2>
        <p className="ks-help">
          Checked live against the {draft.themeId} primary ({surface}) and secondary ({surfaceAlt})
          surfaces. Minimum 4.5:1 contrast is required on both to save.
        </p>

        <div className="ks-colour-row">
          <div className="ks-field">
            <label htmlFor="primary-color-hex">Primary brand colour</label>
            <div className="ks-colour-inputs">
              <input
                aria-label="Primary colour picker"
                type="color"
                value={primaryReport.ratioOnSurface > 0 ? draft.primaryColor : '#1B4D3E'}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  updateField('primaryColor', e.target.value.toUpperCase())
                }
              />
              <input
                id="primary-color-hex"
                type="text"
                value={draft.primaryColor}
                onChange={(e) => updateField('primaryColor', e.target.value)}
                placeholder="#1B4D3E"
                maxLength={7}
              />
            </div>
            <ContrastBadge
              level={primaryReport.level}
              ratio={primaryReport.ratioOnSurface}
            />
            <div
              className="ks-ink-swatch"
              style={{
                backgroundColor: primaryReport.ratioOnSurface > 0 ? draft.primaryColor : '#1B4D3E',
                color: primaryReport.inkColor,
              }}
            >
              Auto-derived button text ({primaryReport.inkColor},{' '}
              {primaryReport.ratioWithInk.toFixed(2)}:1)
            </div>
          </div>

          <div className="ks-field">
            <label htmlFor="accent-color-hex">Accent colour (optional)</label>
            <div className="ks-colour-inputs">
              <input
                aria-label="Accent colour picker"
                type="color"
                value={
                  draft.accentColor && /^#[0-9a-fA-F]{6}$/.test(draft.accentColor)
                    ? draft.accentColor
                    : '#8B3A2B'
                }
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  updateField('accentColor', e.target.value.toUpperCase())
                }
              />
              <input
                id="accent-color-hex"
                type="text"
                value={draft.accentColor ?? ''}
                onChange={(e) =>
                  updateField('accentColor', e.target.value || undefined)
                }
                placeholder="Leave blank for theme default"
                maxLength={7}
              />
            </div>
            {accentReport ? (
              <>
                <ContrastBadge
                  level={accentReport.level}
                  ratio={accentReport.ratioOnSurface}
                />
                <div
                  className="ks-ink-swatch"
                  style={{
                    backgroundColor:
                      accentReport.ratioOnSurface > 0 ? draft.accentColor : '#8B3A2B',
                    color: accentReport.inkColor,
                  }}
                >
                  Accent ink ({accentReport.inkColor}, {accentReport.ratioWithInk.toFixed(2)}:1)
                </div>
              </>
            ) : (
              <span className="ks-help">Using theme default accent colour.</span>
            )}
          </div>
        </div>

        {contrastBlocked && (
          <div className="ks-alert ks-alert-error" role="alert">
            <strong>Accessibility check failed:</strong>{' '}
            {!primaryReport.valid
              ? primaryReport.message
              : accentReport?.message}
          </div>
        )}
      </section>

      {/* 3. Identity, Donate CTA & Footer */}
      <section className="ks-card" aria-labelledby="identity-cta-heading">
        <h2 id="identity-cta-heading" className="ks-card-title">
          3. Identity, Donate CTA &amp; Footer
        </h2>

        <div className="ks-field">
          <label htmlFor="header-wordmark">Header wordmark</label>
          <input
            id="header-wordmark"
            type="text"
            value={draft.headerWordmark ?? ''}
            onChange={(e) =>
              updateField('headerWordmark', e.target.value ? e.target.value : null)
            }
            placeholder="Optional custom header title (defaults to charity name)"
            maxLength={120}
          />
        </div>

        <div className="ks-checkbox-group">
          <label className="ks-checkbox">
            <input
              type="checkbox"
              checked={draft.showDonateCta}
              onChange={(e) => updateField('showDonateCta', e.target.checked)}
            />
            <span>Show Donate call-to-action button in site header</span>
          </label>

          {draft.showDonateCta && (
            <div className="ks-field">
              <label htmlFor="donate-cta-label">Donate button label</label>
              <input
                id="donate-cta-label"
                type="text"
                value={draft.donateCtaLabel ?? 'Donate'}
                onChange={(e) => updateField('donateCtaLabel', e.target.value)}
                maxLength={80}
              />
            </div>
          )}

          <label className="ks-checkbox">
            <input
              type="checkbox"
              checked={Boolean(draft.showGiftAidBadge)}
              onChange={(e) => updateField('showGiftAidBadge', e.target.checked)}
            />
            <span>Show UK Gift Aid eligibility badge on appeals and footer</span>
          </label>
        </div>

        <div className="ks-field">
          <label htmlFor="footer-note">Statutory footer note</label>
          <textarea
            id="footer-note"
            rows={3}
            value={draft.footerNote ?? ''}
            onChange={(e) =>
              updateField('footerNote', e.target.value ? e.target.value : null)
            }
            placeholder="e.g. Scottish Charitable Incorporated Organisation (SC012345). Regulated by OSCR."
            maxLength={500}
          />
        </div>
      </section>

      {/* 4. Enabled Sections & Custom Navigation */}
      <section className="ks-card" aria-labelledby="sections-nav-heading">
        <h2 id="sections-nav-heading" className="ks-card-title">
          4. Enabled sections &amp; navigation
        </h2>
        <div className="ks-sections-grid">
          {SECTION_LABELS.map(({ key, label }) => (
            <label key={key} className="ks-checkbox">
              <input
                type="checkbox"
                checked={draft.enabledSections[key]}
                onChange={() => toggleSection(key)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <div className="ks-nav-editor">
          <div className="ks-nav-editor-header">
            <h3>Custom navigation items</h3>
            <button type="button" className="ks-btn ks-btn-secondary" onClick={addNavItem}>
              + Add link
            </button>
          </div>
          {navItems.length === 0 ? (
            <p className="ks-help">
              No custom links added — navigation automatically mirrors your enabled sections.
            </p>
          ) : (
            <ul className="ks-nav-list">
              {navItems.map((item, idx) => (
                <li key={item.id} className="ks-nav-item">
                  <div className="ks-nav-item-fields">
                    <label>
                      Path / URL
                      <input
                        type="text"
                        value={item.href}
                        onChange={(e) => updateNavItem(idx, { href: e.target.value })}
                        placeholder="/services"
                      />
                    </label>
                    <label>
                      English (en-GB)
                      <input
                        type="text"
                        value={item.labels['en-GB'] ?? ''}
                        onChange={(e) => updateNavLabel(idx, 'en-GB', e.target.value)}
                      />
                    </label>
                    <label>
                      Gàidhlig (gd)
                      <input
                        type="text"
                        value={item.labels['gd'] ?? ''}
                        onChange={(e) => updateNavLabel(idx, 'gd', e.target.value)}
                      />
                    </label>
                    <label>
                      Cymraeg (cy)
                      <input
                        type="text"
                        value={item.labels['cy'] ?? ''}
                        onChange={(e) => updateNavLabel(idx, 'cy', e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="ks-nav-item-actions">
                    <button
                      type="button"
                      className="ks-btn ks-btn-small"
                      disabled={idx === 0}
                      onClick={() => moveNavItem(idx, -1)}
                      aria-label={`Move ${item.labels['en-GB'] || item.href} up`}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="ks-btn ks-btn-small"
                      disabled={idx === navItems.length - 1}
                      onClick={() => moveNavItem(idx, 1)}
                      aria-label={`Move ${item.labels['en-GB'] || item.href} down`}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="ks-btn ks-btn-small ks-btn-danger"
                      onClick={() => removeNavItem(idx)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Save bar */}
      <div className="ks-save-bar">
        <button
          type="button"
          className="ks-btn ks-btn-primary"
          disabled={saving || contrastBlocked}
          onClick={onSave}
        >
          {saving ? 'Saving changes…' : 'Save appearance'}
        </button>
        {saveStatus && (
          <span className="ks-status-ok" role="status">
            {saveStatus}
          </span>
        )}
        {saveError && (
          <span className="ks-status-err" role="alert">
            {saveError}
          </span>
        )}
      </div>
    </div>
  );
}
