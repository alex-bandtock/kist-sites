import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  getAuthMe,
  getSiteDetail,
  listCmsEntries,
  listSites,
  logoutSession,
  saveSiteTheme,
} from './api';
import { ContentCollectionsPanel } from './components/ContentCollectionsPanel';
import { DomainWizardPanel } from './components/DomainWizardPanel';
import { MediaLibraryPanel } from './components/MediaLibraryPanel';
import { OrgProfilePanel } from './components/OrgProfilePanel';
import { PageBuilderPanel } from './components/PageBuilderPanel';
import { ThemeAndBrandPanel } from './components/ThemeAndBrandPanel';
import type {
  AuthSessionDto,
  CmsEntryDto,
  CustomDomainDto,
  SanitizedSiteDto,
  SiteDetailResponse,
  SiteThemeConfig,
} from './types';

type ActiveTab = 'profile' | 'pages' | 'content' | 'media' | 'appearance' | 'domains';
type PreviewViewport = 'desktop' | 'mobile';
type PreviewMode = 'draft' | 'published';

export interface PreviewUrlOptions {
  path?: string;
  locale?: string;
  mode?: PreviewMode;
  nonce?: number;
}

export function buildPreviewUrl(
  siteId: string,
  draft: SiteThemeConfig,
  opts: PreviewUrlOptions = {},
): string {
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
  if (opts.path) {
    qs.set('path', opts.path.startsWith('/') ? opts.path : `/${opts.path}`);
  }
  if (opts.locale) {
    qs.set('locale', opts.locale);
  }
  if (opts.mode) {
    qs.set('mode', opts.mode);
  }
  if (opts.nonce && opts.nonce > 0) {
    qs.set('v', String(opts.nonce));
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
  const [auth, setAuth] = useState<AuthSessionDto | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [canManageDesign, setCanManageDesign] = useState(true);
  const [sites, setSites] = useState<SanitizedSiteDto[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SiteDetailResponse | null>(null);
  const [draft, setDraft] = useState<SiteThemeConfig | null>(null);
  const [domains, setDomains] = useState<CustomDomainDto[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('appearance');
  const [locale, setLocale] = useState<string>('en-GB');
  const [previewPath, setPreviewPath] = useState<string>('/');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('draft');
  const [previewNonce, setPreviewNonce] = useState<number>(0);
  const [hasHomePage, setHasHomePage] = useState<boolean>(false);
  const [initialPageSlug, setInitialPageSlug] = useState<string | null>(null);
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
    setAuthRequired(false);

    Promise.all([
      listSites(),
      getAuthMe().catch(() => null),
    ])
      .then(([res, me]) => {
        if (cancelled) return;
        if (me) {
          setAuth(me);
          const allowedDesign = Boolean(me.canManageDesign);
          setCanManageDesign(allowedDesign);
          if (!allowedDesign) {
            setActiveTab('profile');
          }
        }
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
        if (err instanceof ApiError && err.status === 401) {
          setAuthRequired(true);
          setLoading(false);
          return;
        }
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
    setInitialPageSlug(null);

    getSiteDetail(selectedSiteId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setDraft(res.themeConfig);
        setDomains(res.customDomains);
        setLocale(res.site.defaultLocale || 'en-GB');
        setPreviewPath('/');
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load site details');
        setLoading(false);
      });

    // Check whether a custom page with slug "home" exists (best-effort)
    listCmsEntries(selectedSiteId, { contentType: 'page', limit: 50 })
      .then((res) => {
        if (cancelled) return;
        const found = (res.items ?? []).some((e) => e.slug === 'home');
        setHasHomePage(found);
      })
      .catch(() => {
        if (cancelled) return;
        setHasHomePage(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSiteId]);

  const previewUrl = useMemo(() => {
    if (!selectedSiteId || !draft) return '';
    return buildPreviewUrl(selectedSiteId, draft, {
      path: previewPath,
      locale,
      mode: previewMode,
      nonce: previewNonce,
    });
  }, [selectedSiteId, draft, previewPath, locale, previewMode, previewNonce]);

  const cmsEditorUrl = useMemo(
    () => buildKistCmsEditorUrl(detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug),
    [detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug],
  );

  const handleContentMutated = useCallback(() => {
    setPreviewNonce((n) => n + 1);
  }, []);

  const handleConvertedHomepage = useCallback((_homeEntry: CmsEntryDto) => {
    setHasHomePage(true);
    setInitialPageSlug('home');
    setPreviewPath('/');
    setActiveTab('pages');
    setPreviewNonce((n) => n + 1);
  }, []);

  async function handleSaveTheme() {
    if (!selectedSiteId || !draft) return;
    setSaving(true);
    setSaveStatus(null);
    setSaveError(null);
    try {
      const res = await saveSiteTheme(selectedSiteId, draft);
      setDraft(res.themeConfig);
      setSaveStatus('Appearance saved and published.');
      setPreviewNonce((n) => n + 1);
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

  const enabledLocales = detail?.site.enabledLocales?.length
    ? detail.site.enabledLocales
    : [detail?.site.defaultLocale || 'en-GB'];

  return (
    <div className="ks-shell">
      <header className="ks-topbar">
        <div className="ks-topbar-brand">
          <h1>Kist Sites Editor</h1>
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
          {auth && (
            <span className="ks-pill" aria-label="Signed-in role">
              {auth.role.replace('_', ' ')}
            </span>
          )}
        </div>

        <div className="ks-topbar-actions">
          {detail && enabledLocales.length > 1 && (
            <div className="ks-site-switcher">
              <label htmlFor="locale-selector">Language</label>
              <select
                id="locale-selector"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
              >
                {enabledLocales.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          )}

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

          {auth?.authenticated && (
            <button
              type="button"
              className="ks-btn ks-btn-secondary ks-btn-small"
              onClick={async () => {
                await logoutSession().catch(() => {});
                window.location.assign('/');
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </header>

      {loadError && (
        <div className="ks-alert ks-alert-error ks-page-alert" role="alert">
          {loadError}
        </div>
      )}

      {authRequired ? (
        <main className="ks-empty">
          <section className="ks-card" aria-labelledby="auth-required-title" style={{ maxWidth: '460px', margin: '2rem auto', textAlign: 'left' }}>
            <h2 id="auth-required-title" className="ks-card-title">Sign in to edit your site</h2>
            <p className="ks-help">
              Use your Kist CMS account to access the all-in-one charity website editor, preview drafts, and publish updates.
            </p>
            <div className="ks-inline-actions">
              <a className="ks-btn ks-btn-primary" href="/auth/login">
                Sign in with Kist CMS
              </a>
              <a className="ks-btn ks-btn-secondary" href="/">
                Back to overview
              </a>
            </div>
          </section>
        </main>
      ) : loading && !detail ? (
        <main className="ks-empty">Loading charity site configuration…</main>
      ) : !detail || !draft || !selectedSiteId ? (
        <main className="ks-empty">No charity sites are available yet.</main>
      ) : (
        <main className="ks-workspace">
          <div className="ks-controls-pane">
            <nav className="ks-tabs" aria-label="Editor sections" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'profile'}
                className={`ks-tab ${activeTab === 'profile' ? 'ks-tab-active' : ''}`}
                onClick={() => setActiveTab('profile')}
              >
                Charity Profile
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'pages'}
                className={`ks-tab ${activeTab === 'pages' ? 'ks-tab-active' : ''}`}
                onClick={() => {
                  setActiveTab('pages');
                  setInitialPageSlug(null);
                }}
              >
                Pages
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'content'}
                className={`ks-tab ${activeTab === 'content' ? 'ks-tab-active' : ''}`}
                onClick={() => setActiveTab('content')}
              >
                Content
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'media'}
                className={`ks-tab ${activeTab === 'media' ? 'ks-tab-active' : ''}`}
                onClick={() => setActiveTab('media')}
              >
                Media
              </button>
              {canManageDesign && (
                <>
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
                </>
              )}
            </nav>

            {activeTab === 'profile' && (
              <OrgProfilePanel
                siteId={selectedSiteId}
                locale={locale}
                defaultLocale={detail.site.defaultLocale || 'en-GB'}
                hasHomePage={hasHomePage}
                onConvertedHomepage={handleConvertedHomepage}
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'pages' && (
              <PageBuilderPanel
                siteId={selectedSiteId}
                locale={locale}
                defaultLocale={detail.site.defaultLocale || 'en-GB'}
                initialSelectSlug={initialPageSlug}
                onSelectPreviewPath={setPreviewPath}
                onHomePagePresenceChanged={setHasHomePage}
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'content' && (
              <ContentCollectionsPanel
                siteId={selectedSiteId}
                locale={locale}
                defaultLocale={detail.site.defaultLocale || 'en-GB'}
                onSelectPreviewPath={setPreviewPath}
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'media' && (
              <MediaLibraryPanel
                siteId={selectedSiteId}
                locale={locale}
                canDelete={canManageDesign}
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'appearance' && canManageDesign && (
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
            )}

            {activeTab === 'domains' && canManageDesign && (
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
              <div className="ks-preview-meta">
                <span className="ks-preview-title">Live preview</span>
                <code className="ks-preview-path" aria-label="Preview path">
                  {previewPath}
                </code>
              </div>
              <div className="ks-preview-controls">
                <div className="ks-viewport-group" role="group" aria-label="Preview mode">
                  <button
                    type="button"
                    className={`ks-btn ks-btn-small ${previewMode === 'draft' ? 'ks-btn-primary' : ''}`}
                    aria-pressed={previewMode === 'draft'}
                    onClick={() => setPreviewMode('draft')}
                  >
                    Draft
                  </button>
                  <button
                    type="button"
                    className={`ks-btn ks-btn-small ${previewMode === 'published' ? 'ks-btn-primary' : ''}`}
                    aria-pressed={previewMode === 'published'}
                    onClick={() => setPreviewMode('published')}
                  >
                    Published
                  </button>
                </div>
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

