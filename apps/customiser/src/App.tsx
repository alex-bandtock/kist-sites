import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  getAuthMe,
  getSiteDetail,
  listSites,
  logoutSession,
  saveSiteTheme,
} from './api';
import { ContentCollectionsPanel } from './components/ContentCollectionsPanel';
import { DomainWizardPanel } from './components/DomainWizardPanel';
import { LinkEditorModal, type PreviewLinkTarget } from './components/LinkEditorModal';
import { MediaLibraryPanel } from './components/MediaLibraryPanel';
import { OrgProfilePanel } from './components/OrgProfilePanel';
import { PageBuilderPanel } from './components/PageBuilderPanel';
import { ThemeAndBrandPanel } from './components/ThemeAndBrandPanel';
import {
  PREVIEW_DIMENSION_BOUNDS,
  PREVIEW_VIEWPORT_PRESETS,
  QUICK_VIEWPORT_PRESET_IDS,
  clampDimension,
  computePreviewScale,
  findMatchingPresetId,
  getViewportPreset,
  type PreviewPresetId,
  type PreviewZoomMode,
} from './previewViewport';
import type {
  AuthSessionDto,
  CollectionBlueprintId,
  CustomDomainDto,
  SanitizedSiteDto,
  SiteDetailResponse,
  SiteThemeConfig,
} from './types';

type ActiveTab = 'profile' | 'pages' | 'content' | 'media' | 'appearance' | 'domains';
type PreviewMode = 'draft' | 'published';

export interface PreviewUrlOptions {
  path?: string;
  locale?: string;
  mode?: PreviewMode;
  nonce?: number;
  editMode?: boolean;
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
  if (opts.editMode) {
    qs.set('edit', '1');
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
  const [editMode, setEditMode] = useState<boolean>(false);
  const [editingLink, setEditingLink] = useState<PreviewLinkTarget | null>(null);
  const [initialPageSlug, setInitialPageSlug] = useState<string | null>(null);
  const [focusBlockIndex, setFocusBlockIndex] = useState<number | null>(null);
  const [initialCollectionId, setInitialCollectionId] = useState<CollectionBlueprintId | null>(null);
  const [initialEntrySlug, setInitialEntrySlug] = useState<string | null>(null);
  const [presetId, setPresetId] = useState<PreviewPresetId>('desktop');
  const [viewportWidth, setViewportWidth] = useState<number>(1280);
  const [viewportHeight, setViewportHeight] = useState<number>(800);
  const [widthDraft, setWidthDraft] = useState<string>('1280');
  const [heightDraft, setHeightDraft] = useState<string>('800');
  const [zoomMode, setZoomMode] = useState<PreviewZoomMode>('fit');
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const frameWrapRef = useRef<HTMLDivElement | null>(null);
  const editModeRef = useRef<boolean>(false);
  editModeRef.current = editMode;

  useEffect(() => {
    const el = frameWrapRef.current;
    if (!el) return;

    const measure = () => {
      const style = window.getComputedStyle(el);
      const padLeft = Number.parseFloat(style.paddingLeft) || 0;
      const padRight = Number.parseFloat(style.paddingRight) || 0;
      const inner = Math.max(0, el.clientWidth - padLeft - padRight);
      setContainerWidth(inner);
    };

    measure();
    window.addEventListener('resize', measure);

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', measure);
      };
    }

    return () => {
      window.removeEventListener('resize', measure);
    };
  }, [loading, detail?.site.id]);

  const selectPreset = useCallback((nextId: PreviewPresetId) => {
    setPresetId(nextId);
    const preset = getViewportPreset(nextId);
    if (preset && preset.width !== null && preset.height !== null) {
      setViewportWidth(preset.width);
      setViewportHeight(preset.height);
      setWidthDraft(String(preset.width));
      setHeightDraft(String(preset.height));
    }
  }, []);

  const applyDimension = useCallback(
    (axis: 'width' | 'height', raw: string) => {
      if (axis === 'width') {
        setWidthDraft(raw);
      } else {
        setHeightDraft(raw);
      }
      const trimmed = raw.trim();
      if (!/^\d+$/.test(trimmed)) return;
      const parsed = Number.parseInt(trimmed, 10);
      const min =
        axis === 'width' ? PREVIEW_DIMENSION_BOUNDS.minWidth : PREVIEW_DIMENSION_BOUNDS.minHeight;
      const max =
        axis === 'width' ? PREVIEW_DIMENSION_BOUNDS.maxWidth : PREVIEW_DIMENSION_BOUNDS.maxHeight;
      if (parsed < min || parsed > max) return;

      const nextW = axis === 'width' ? parsed : viewportWidth;
      const nextH = axis === 'height' ? parsed : viewportHeight;
      if (axis === 'width') {
        setViewportWidth(parsed);
      } else {
        setViewportHeight(parsed);
      }
      setPresetId(findMatchingPresetId(nextW, nextH));
    },
    [viewportWidth, viewportHeight],
  );

  const commitDimension = useCallback(
    (axis: 'width' | 'height') => {
      const raw = (axis === 'width' ? widthDraft : heightDraft).trim();
      const parsed = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
      const min =
        axis === 'width' ? PREVIEW_DIMENSION_BOUNDS.minWidth : PREVIEW_DIMENSION_BOUNDS.minHeight;
      const max =
        axis === 'width' ? PREVIEW_DIMENSION_BOUNDS.maxWidth : PREVIEW_DIMENSION_BOUNDS.maxHeight;
      const clamped = Number.isFinite(parsed)
        ? clampDimension(parsed, min, max)
        : axis === 'width'
          ? viewportWidth
          : viewportHeight;

      const nextW = axis === 'width' ? clamped : viewportWidth;
      const nextH = axis === 'height' ? clamped : viewportHeight;
      if (axis === 'width') {
        setViewportWidth(clamped);
        setWidthDraft(String(clamped));
      } else {
        setViewportHeight(clamped);
        setHeightDraft(String(clamped));
      }
      setPresetId(findMatchingPresetId(nextW, nextH));
    },
    [widthDraft, heightDraft, viewportWidth, viewportHeight],
  );

  const rotateViewport = useCallback(() => {
    if (presetId === 'fit') return;
    const nextW = clampDimension(
      viewportHeight,
      PREVIEW_DIMENSION_BOUNDS.minWidth,
      PREVIEW_DIMENSION_BOUNDS.maxWidth,
    );
    const nextH = clampDimension(
      viewportWidth,
      PREVIEW_DIMENSION_BOUNDS.minHeight,
      PREVIEW_DIMENSION_BOUNDS.maxHeight,
    );
    setViewportWidth(nextW);
    setViewportHeight(nextH);
    setWidthDraft(String(nextW));
    setHeightDraft(String(nextH));
    setPresetId(findMatchingPresetId(nextW, nextH));
  }, [presetId, viewportWidth, viewportHeight]);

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
      editMode: editModeRef.current,
    });
  }, [selectedSiteId, draft, previewPath, locale, previewMode, previewNonce]);

  const cmsEditorUrl = useMemo(
    () => buildKistCmsEditorUrl(detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug),
    [detail?.site.kistBaseUrl, detail?.site.kistSpaceSlug],
  );

  const handleContentMutated = useCallback(() => {
    setPreviewNonce((n) => n + 1);
  }, []);

  const handleJumpToTarget = useCallback(
    (opts: {
      tab: 'profile' | 'pages' | 'content' | 'appearance';
      pageSlug?: string;
      blockIndex?: number;
      collectionId?: CollectionBlueprintId;
      entrySlug?: string;
    }) => {
      const targetTab = opts.tab === 'appearance' && !canManageDesign ? 'profile' : opts.tab;
      setActiveTab(targetTab);
      if (targetTab === 'pages') {
        setInitialPageSlug(opts.pageSlug ?? null);
        setFocusBlockIndex(opts.blockIndex ?? null);
      } else if (targetTab === 'content') {
        if (opts.collectionId) setInitialCollectionId(opts.collectionId);
        setInitialEntrySlug(opts.entrySlug ?? null);
      }
    },
    [canManageDesign],
  );

  const toggleEditMode = useCallback(() => {
    setEditMode((prev) => {
      const next = !prev;
      editModeRef.current = next;
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.postMessage({ type: 'kist-preview:set-edit-mode', enabled: next }, window.location.origin);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'kist-preview:navigate' && typeof msg.path === 'string') {
        const rawPath = msg.path.trim();
        if (!rawPath.startsWith('/') || rawPath.startsWith('//')) return;
        const locMatch = rawPath.match(/^\/(gd|cy)(?:(\/.*))?$/);
        if (locMatch && detail?.site.enabledLocales?.includes(locMatch[1]!)) {
          setLocale(locMatch[1]!);
          setPreviewPath(locMatch[2] || '/');
        } else {
          setPreviewPath(rawPath);
        }
        return;
      }

      if (msg.type === 'kist-preview:edit-link' && msg.target && typeof msg.target === 'object') {
        setEditingLink(msg.target as PreviewLinkTarget);
        return;
      }

      if (msg.type === 'kist-preview:edit-target' && msg.target && typeof msg.target === 'object') {
        const t = msg.target as {
          tab?: 'profile' | 'pages' | 'content' | 'appearance';
          pageSlug?: string;
          blockIndex?: number;
          collectionId?: CollectionBlueprintId;
          entrySlug?: string;
        };
        if (t.tab) {
          handleJumpToTarget({
            tab: t.tab,
            pageSlug: t.pageSlug,
            blockIndex: t.blockIndex,
            collectionId: t.collectionId,
            entrySlug: t.entrySlug,
          });
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [detail?.site.enabledLocales, handleJumpToTarget]);

  const handleSaveTheme = useCallback(
    async (overrideDraft?: SiteThemeConfig) => {
      if (!selectedSiteId) return;
      const targetDraft = overrideDraft ?? draft;
      if (!targetDraft) return;
      setSaving(true);
      setSaveStatus(null);
      setSaveError(null);
      try {
        const res = await saveSiteTheme(selectedSiteId, targetDraft);
        setDraft(res.themeConfig);
        setSaveStatus('Appearance saved and published.');
        setPreviewNonce((n) => n + 1);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to save appearance');
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [selectedSiteId, draft],
  );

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

  const isFillPane = presetId === 'fit';
  const previewScale = computePreviewScale({
    targetWidth: isFillPane ? null : viewportWidth,
    containerWidth,
    zoomMode,
  });
  const fitLabel =
    !isFillPane && containerWidth > 0 && previewScale < 0.999
      ? `Fit (${Math.round(previewScale * 100)}%)`
      : 'Fit';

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
            <a className="ks-btn-cms-editor" href={cmsEditorUrl}>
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
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'pages' && (
              <PageBuilderPanel
                siteId={selectedSiteId}
                locale={locale}
                defaultLocale={detail.site.defaultLocale || 'en-GB'}
                initialSelectSlug={initialPageSlug}
                focusBlockIndex={focusBlockIndex}
                onSelectPreviewPath={(nextPath) => {
                  if (!editModeRef.current) setPreviewPath(nextPath);
                }}
                onHomePagePresenceChanged={() => {}}
                onContentMutated={handleContentMutated}
              />
            )}

            {activeTab === 'content' && (
              <ContentCollectionsPanel
                siteId={selectedSiteId}
                locale={locale}
                defaultLocale={detail.site.defaultLocale || 'en-GB'}
                initialCollectionId={initialCollectionId}
                initialEntrySlug={initialEntrySlug}
                onSelectPreviewPath={(nextPath) => {
                  if (!editModeRef.current) setPreviewPath(nextPath);
                }}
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
                onSave={() => void handleSaveTheme()}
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
                <button
                  type="button"
                  id="preview-edit-toggle"
                  className={`ks-btn ks-btn-small ${editMode ? 'ks-btn-primary' : 'ks-btn-secondary'}`}
                  aria-pressed={editMode}
                  onClick={toggleEditMode}
                >
                  {editMode ? 'Done editing' : 'Edit'}
                </button>
              </div>
            </div>

            <div
              className="ks-preview-dimensions-bar"
              role="toolbar"
              aria-label="Preview screen dimensions"
            >
              <div className="ks-viewport-group" role="group" aria-label="Screen size presets">
                {QUICK_VIEWPORT_PRESET_IDS.map((id) => {
                  const preset = getViewportPreset(id);
                  if (!preset) return null;
                  const active = presetId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`ks-btn ks-btn-small ${active ? 'ks-btn-primary' : ''}`}
                      aria-pressed={active}
                      onClick={() => selectPreset(id)}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>

              <span className="ks-toolbar-sep" role="separator" aria-orientation="vertical" />

              <select
                className="ks-dimension-select"
                aria-label="Screen size preset"
                value={presetId}
                onChange={(e) => selectPreset(e.target.value as PreviewPresetId)}
              >
                {PREVIEW_VIEWPORT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
                <option value="custom">Custom dimensions</option>
              </select>

              <div className="ks-dimension-inputs" role="group" aria-label="Custom dimensions">
                <input
                  type="text"
                  inputMode="numeric"
                  className="ks-dimension-input"
                  aria-label="Preview width in pixels"
                  disabled={isFillPane}
                  placeholder="Auto"
                  value={isFillPane ? '' : widthDraft}
                  onChange={(e) => applyDimension('width', e.target.value)}
                  onBlur={() => commitDimension('width')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitDimension('width');
                  }}
                />
                <span className="ks-dimension-unit" aria-hidden="true">×</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="ks-dimension-input"
                  aria-label="Preview height in pixels"
                  disabled={isFillPane}
                  placeholder="Auto"
                  value={isFillPane ? '' : heightDraft}
                  onChange={(e) => applyDimension('height', e.target.value)}
                  onBlur={() => commitDimension('height')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitDimension('height');
                  }}
                />
                <span className="ks-dimension-unit" aria-hidden="true">px</span>
                <button
                  type="button"
                  className="ks-btn ks-btn-small"
                  aria-label="Rotate screen orientation"
                  title="Swap width and height"
                  disabled={isFillPane}
                  onClick={rotateViewport}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M16 3h5v5" />
                    <path d="M4 20L21 3" />
                    <path d="M21 16v5h-5" />
                    <path d="M15 15l6 6" />
                    <path d="M4 4l5 5" />
                  </svg>
                </button>
              </div>

              <span className="ks-toolbar-sep" role="separator" aria-orientation="vertical" />

              <div className="ks-viewport-group" role="group" aria-label="Preview zoom">
                <button
                  type="button"
                  className={`ks-btn ks-btn-small ${zoomMode === 'fit' ? 'ks-btn-primary' : ''}`}
                  aria-pressed={zoomMode === 'fit'}
                  disabled={isFillPane}
                  onClick={() => setZoomMode('fit')}
                >
                  {fitLabel}
                </button>
                <button
                  type="button"
                  className={`ks-btn ks-btn-small ${zoomMode === 'actual' ? 'ks-btn-primary' : ''}`}
                  aria-pressed={zoomMode === 'actual'}
                  disabled={isFillPane}
                  onClick={() => setZoomMode('actual')}
                >
                  100%
                </button>
              </div>
            </div>

            {editMode && (
              <div className="ks-edit-banner" role="status">
                Edit mode active — scroll freely, click any link or button to edit it, or click any content to jump straight to its editor.
              </div>
            )}
            <div ref={frameWrapRef} className="ks-preview-frame-wrap">
              {isFillPane ? (
                <iframe
                  ref={iframeRef}
                  title="Live site preview"
                  src={previewUrl}
                  className="ks-preview-iframe"
                  data-preview-mode="fit"
                  onLoad={() => {
                    const win = iframeRef.current?.contentWindow;
                    if (win) {
                      win.postMessage(
                        { type: 'kist-preview:set-edit-mode', enabled: editModeRef.current },
                        window.location.origin,
                      );
                    }
                  }}
                />
              ) : (
                <div
                  className="ks-preview-stage"
                  style={{
                    width: `${Math.round(viewportWidth * previewScale)}px`,
                    height: `${Math.round(viewportHeight * previewScale)}px`,
                  }}
                >
                  <iframe
                    ref={iframeRef}
                    title="Live site preview"
                    src={previewUrl}
                    className="ks-preview-iframe ks-preview-iframe-scaled"
                    data-preview-width={viewportWidth}
                    data-preview-height={viewportHeight}
                    data-preview-scale={previewScale.toFixed(3)}
                    style={{
                      width: `${viewportWidth}px`,
                      height: `${viewportHeight}px`,
                      transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
                      transformOrigin: 'top left',
                    }}
                    onLoad={() => {
                      const win = iframeRef.current?.contentWindow;
                      if (win) {
                        win.postMessage(
                          { type: 'kist-preview:set-edit-mode', enabled: editModeRef.current },
                          window.location.origin,
                        );
                      }
                    }}
                  />
                </div>
              )}
            </div>
          </aside>
        </main>
      )}

      {editingLink && selectedSiteId && draft && (
        <LinkEditorModal
          target={editingLink}
          siteId={selectedSiteId}
          locale={locale}
          canManageDesign={canManageDesign}
          themeDraft={draft}
          onSaveTheme={async (nextDraft) => {
            await handleSaveTheme(nextDraft);
          }}
          onContentMutated={handleContentMutated}
          onJumpToTarget={handleJumpToTarget}
          onClose={() => setEditingLink(null)}
        />
      )}
    </div>
  );
}

