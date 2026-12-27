import { useEffect, useMemo, useState } from 'react';
import { getSiteDetail, listSites, saveSiteTheme } from './api';
import { DomainWizardPanel } from './components/DomainWizardPanel';
import { ThemeAndBrandPanel } from './components/ThemeAndBrandPanel';
import type {
  CustomDomainDto,
  SanitizedSiteDto,
  SiteDetailResponse,
  SiteThemeConfig,
} from './types';

type ActiveTab = 'appearance' | 'domains';
type PreviewViewport = 'desktop' | 'mobile';

export function buildPreviewUrl(siteId: string, draft: SiteThemeConfig): string {
  const qs = new URLSearchParams();
  qs.set('themeId', draft.themeId);
  if (/^#[0-9a-fA-F]{6}$/.test(draft.primaryColor)) {
    qs.set('primaryColor', draft.primaryColor);
  }
  if (draft.accentColor && /^#[0-9a-fA-F]{6}$/.test(draft.accentColor)) {
    qs.set('accentColor', draft.accentColor);
  } else {
    qs.set('accentColor', '');
  }
  qs.set('showDonateCta', String(draft.showDonateCta));
  if (draft.donateCtaLabel !== undefined) {
    qs.set('donateCtaLabel', draft.donateCtaLabel);
  }
  if (draft.showGiftAidBadge !== undefined) {
    qs.set('showGiftAidBadge', String(draft.showGiftAidBadge));
  }
  if (draft.headerWordmark !== undefined) {
    qs.set('headerWordmark', draft.headerWordmark ?? '');
  }
  if (draft.footerNote !== undefined) {
    qs.set('footerNote', draft.footerNote ?? '');
  }
  return `/_admin/preview/${encodeURIComponent(siteId)}?${qs.toString()}`;
}

export function buildKistCmsEditorUrl(
  kistBaseUrl: string | undefined | null,
  kistSpaceSlug: string | undefined | null,
): string | null {
  if (!kistBaseUrl || !kistSpaceSlug) return null;
  try {
    const parsed = new URL(kistBaseUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const base = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    return `${base}/entries?space=${encodeURIComponent(kistSpaceSlug.trim())}`;
  } catch {
    return null;
  }
}

export function App() {
  const [sites, setSites] = useState<SanitizedSiteDto[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SiteDetailResponse | null>(null);
  const [draft, setDraft] = useState<SiteThemeConfig | null>(null);
  const [domains, setDomains] = useState<CustomDomainDto[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('appearance');
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    listSites()
      .then((res) => {
        if (cancelled) return;
        setSites(res.sites);
        if (res.sites.length > 0) {
          const params = new URLSearchParams(window.location.search);
          const requestedSiteId = params.get('siteId');
          const requestedSpace = params.get('space');
          const matched =
            (requestedSiteId && res.sites.find((s) => s.id === requestedSiteId)) ||
            (requestedSpace && res.sites.find((s) => s.kistSpaceSlug === requestedSpace)) ||
            res.sites[0]!;
          setSelectedSiteId(matched.id);
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load charity sites');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedSiteId) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSaveStatus(null);
    setSaveError(null);

    getSiteDetail(selectedSiteId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setDraft(res.themeConfig);
        setDomains(res.customDomains);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load site details');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSiteId]);

  const previewUrl = useMemo(() => {
    if (!selectedSiteId || !draft) return '';
    return buildPreviewUrl(selectedSiteId, draft);
  }, [selectedSiteId, draft]);

  const cmsEditorUrl = useMemo(
    () => buildKistCmsEditorUrl(detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug),
    [detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug],
  );

  async function handleSaveTheme() {
    if (!selectedSiteId || !draft) return;
    setSaving(true);
    setSaveStatus(null);
    setSaveError(null);
    try {
      const res = await saveSiteTheme(selectedSiteId, draft);
      setDraft(res.themeConfig);
      setSaveStatus('Appearance saved and published.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save appearance');
    } finally {
      setSaving(false);
    }
  }

  function handleDomainsChanged(nextDomains: CustomDomainDto[]) {
    setDomains(nextDomains);
    setDetail((prev) => {
      if (!prev) return prev;
      const canonicalDomain = nextDomains.find((d) => d.isCanonical && d.status === 'active');
      const fallbackSuffix = prev.fallbackOrigin.startsWith('fallback.')
        ? prev.fallbackOrigin.slice('fallback.'.length)
        : 'kistsites.org.uk';
      const nextCanonicalHost =
        canonicalDomain?.hostname ?? `${prev.site.subdomain}.${fallbackSuffix}`;
      return {
        ...prev,
        customDomains: nextDomains,
        canonicalHost: nextCanonicalHost,
      };
    });
  }

  return (
    <div className="ks-shell">
      <header className="ks-topbar">
        <div className="ks-topbar-brand">
          <h1>Kist Sites Customiser</h1>
          {detail && (
            <span className="ks-topbar-host">
              Live at{' '}
              <a
                href={`https://${detail.canonicalHost}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {detail.canonicalHost}
              </a>
            </span>
          )}
        </div>

        <div className="ks-topbar-actions">
          {cmsEditorUrl && (
            <a
              className="ks-btn-cms-editor"
              href={cmsEditorUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Edit Content in Kist CMS
            </a>
          )}

          {sites.length > 1 && (
            <div className="ks-site-switcher">
              <label htmlFor="site-selector">Charity site</label>
              <select
                id="site-selector"
                value={selectedSiteId ?? ''}
                onChange={(e) => setSelectedSiteId(e.target.value)}
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.themeConfig.headerWordmark || s.subdomain} ({s.canonicalHost})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </header>

      {loadError && (
        <div className="ks-alert ks-alert-error ks-page-alert" role="alert">
          {loadError}
        </div>
      )}

      {loading && !detail ? (
        <main className="ks-empty">Loading charity site configuration…</main>
      ) : !detail || !draft || !selectedSiteId ? (
        <main className="ks-empty">No charity sites are available yet.</main>
      ) : (
        <main className="ks-workspace">
          <div className="ks-controls-pane">
            <nav className="ks-tabs" aria-label="Customiser sections" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'appearance'}
                className={`ks-tab ${activeTab === 'appearance' ? 'ks-tab-active' : ''}`}
                onClick={() => setActiveTab('appearance')}
              >
                Appearance &amp; Brand
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'domains'}
                className={`ks-tab ${activeTab === 'domains' ? 'ks-tab-active' : ''}`}
                onClick={() => setActiveTab('domains')}
              >
                Custom Domains ({domains.length})
              </button>
            </nav>

            {activeTab === 'appearance' ? (
              <ThemeAndBrandPanel
                draft={draft}
                themes={detail.themes}
                saving={saving}
                saveStatus={saveStatus}
                saveError={saveError}
                onChange={(next) => {
                  setDraft(next);
                  setSaveStatus(null);
                  setSaveError(null);
                }}
                onSave={handleSaveTheme}
              />
            ) : (
              <DomainWizardPanel
                siteId={selectedSiteId}
                charityName={draft.headerWordmark || detail.site.subdomain}
                fallbackOrigin={detail.fallbackOrigin}
                domains={domains}
                registrars={detail.registrars}
                onDomainsChanged={handleDomainsChanged}
              />
            )}
          </div>

          <aside className="ks-preview-pane" aria-label="Live site preview">
            <div className="ks-preview-toolbar">
              <span className="ks-preview-title">Live preview</span>
              <div className="ks-viewport-group" role="group" aria-label="Preview viewport">
                <button
                  type="button"
                  className={`ks-btn ks-btn-small ${viewport === 'desktop' ? 'ks-btn-primary' : ''}`}
                  aria-pressed={viewport === 'desktop'}
                  onClick={() => setViewport('desktop')}
                >
                  Desktop
                </button>
                <button
                  type="button"
                  className={`ks-btn ks-btn-small ${viewport === 'mobile' ? 'ks-btn-primary' : ''}`}
                  aria-pressed={viewport === 'mobile'}
                  onClick={() => setViewport('mobile')}
                >
                  Mobile
                </button>
              </div>
            </div>
            <div className={`ks-preview-frame-wrap ks-preview-${viewport}`}>
              <iframe
                title="Live site preview"
                src={previewUrl}
                className="ks-preview-iframe"
              />
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
