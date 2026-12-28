import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { isSafeBlockUrl } from '../blocks/schema.js';
import type { NavItemConfig, SiteRow } from '../db/schema.js';
import type { OrgProfileFields } from '../kist/blueprinted.js';
import { buildProxiedMediaUrl } from '../kist/blueprinted.js';
import { localizedPath } from '../kist/urls.js';
import { resolveTheme } from './registry.js';
import { buildThemeCssVariables, resolveThemeTokens } from './tokens.js';

const REGULATOR_LABELS: Record<string, string> = {
  oscr: 'Scottish Charity Regulator (OSCR)',
  ccew: 'Charity Commission for England and Wales',
  ccni: 'Charity Commission for Northern Ireland',
  exempt: 'Exempt / Excepted Charity',
};

const LOCALE_LABELS: Record<string, string> = {
  'en-GB': 'English',
  gd: 'Gàidhlig',
  cy: 'Cymraeg',
};

export interface LayoutProps {
  site: SiteRow;
  org: OrgProfileFields | null;
  locale: string;
  currentPath: string;
  canonicalUrl: string;
  title: string;
  description?: string;
  cspNonce: string;
  isPreview: boolean;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
  children: Child;
}

interface ResolvedNavItem {
  key: string;
  label: string;
  href: string;
  isCurrent: boolean;
  isExternal: boolean;
}

function resolveNavLabel(
  item: NavItemConfig,
  locale: string,
  defaultLocale: string,
): string | null {
  const candidates = [
    item.labels[locale],
    item.labels[defaultLocale],
    item.labels['en-GB'],
    ...Object.values(item.labels),
  ];
  for (const label of candidates) {
    if (typeof label === 'string' && label.trim().length > 0) {
      return label.trim();
    }
  }
  return null;
}

function buildNavItems(
  site: SiteRow,
  locale: string,
  currentPath: string,
): ResolvedNavItem[] {
  const configured = site.themeConfig.navItems;
  if (Array.isArray(configured) && configured.length > 0) {
    const items: ResolvedNavItem[] = [];
    for (const item of configured) {
      if (item.visible === false) continue;
      if (!isSafeBlockUrl(item.href)) continue;
      const label = resolveNavLabel(item, locale, site.defaultLocale);
      if (!label) continue;

      const trimmedHref = item.href.trim();
      const isInternal = trimmedHref.startsWith('/');
      const isExternal = /^https?:\/\//i.test(trimmedHref);
      const href = isInternal
        ? localizedPath(trimmedHref, locale, site.defaultLocale)
        : trimmedHref;
      const isCurrent = isInternal && currentPath === trimmedHref;

      items.push({
        key: item.id || trimmedHref,
        label,
        href,
        isCurrent,
        isExternal,
      });
    }
    return items;
  }

  const sections = site.themeConfig.enabledSections;
  const defaultItems: Array<{ label: string; path: string }> = [
    { label: 'Home', path: '/' },
    ...(sections.services ? [{ label: 'Services', path: '/services' }] : []),
    ...(sections.events ? [{ label: 'Events', path: '/events' }] : []),
    ...(sections.news ? [{ label: 'News', path: '/news' }] : []),
    ...(sections.appeals ? [{ label: 'Appeals', path: '/appeals' }] : []),
    ...(sections.team ? [{ label: 'Team', path: '/team' }] : []),
    ...(sections.policies ? [{ label: 'Policies', path: '/policies' }] : []),
    { label: 'Contact', path: '/contact' },
  ];

  return defaultItems.map((item) => ({
    key: item.path,
    label: item.label,
    href: localizedPath(item.path, locale, site.defaultLocale),
    isCurrent: currentPath === item.path,
    isExternal: false,
  }));
}

function formatPhone(raw: unknown): { display: string; tel: string } | null {
  if (raw === null || raw === undefined) return null;
  const str =
    typeof raw === 'string'
      ? raw.trim()
      : typeof raw === 'number' && Number.isFinite(raw)
        ? String(raw)
        : '';
  if (!str) return null;
  return { display: str, tel: str.replace(/\s+/g, '') };
}

export function SiteLayout(props: LayoutProps) {
  const {
    site,
    org,
    locale,
    currentPath,
    canonicalUrl,
    title,
    description,
    cspNonce,
    isPreview,
    jsonLd,
    children,
  } = props;

  const charityName = org?.name || site.subdomain;
  const wordmark =
    typeof site.themeConfig.headerWordmark === 'string' &&
    site.themeConfig.headerWordmark.trim().length > 0
      ? site.themeConfig.headerWordmark.trim()
      : charityName;
  const pageTitle = title === charityName ? charityName : `${title} — ${charityName}`;

  const theme = resolveTheme(site.themeConfig.themeId);
  const tokens = resolveThemeTokens(site.themeConfig);
  const cssVars = buildThemeCssVariables(tokens);
  const logoUrl = buildProxiedMediaUrl(org?.logo, { width: 240, format: 'webp' });
  const rawFaviconId =
    typeof site.themeConfig.faviconAssetId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(site.themeConfig.faviconAssetId.trim())
      ? site.themeConfig.faviconAssetId.trim()
      : org?.logo?.sys?.id ?? null;
  const favicon32Url = rawFaviconId
    ? `/_media/${encodeURIComponent(rawFaviconId)}?w=32&h=32&fit=cover&fmt=png`
    : null;
  const favicon192Url = rawFaviconId
    ? `/_media/${encodeURIComponent(rawFaviconId)}?w=192&h=192&fit=cover&fmt=png`
    : null;
  const appleTouchIconUrl = rawFaviconId
    ? `/_media/${encodeURIComponent(rawFaviconId)}?w=180&h=180&fit=cover&fmt=png`
    : null;
  const navItems = buildNavItems(site, locale, currentPath);

  const enabledLocales =
    site.enabledLocales.length > 0 ? site.enabledLocales : [site.defaultLocale];
  const baseOrigin = new URL(canonicalUrl).origin;

  const safeDonateUrl =
    org?.donateUrl && isSafeBlockUrl(org.donateUrl) ? org.donateUrl.trim() : null;

  const showGiftAid =
    site.themeConfig.showGiftAidBadge === false
      ? false
      : Boolean(site.themeConfig.showGiftAidBadge || org?.giftAidEnabled);

  const footerNote =
    typeof site.themeConfig.footerNote === 'string' && site.themeConfig.footerNote.trim().length > 0
      ? site.themeConfig.footerNote.trim()
      : null;

  const jsonLdList = jsonLd ? (Array.isArray(jsonLd) ? jsonLd : [jsonLd]) : [];

  return (
    <html lang={locale} data-theme={theme.id}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{pageTitle}</title>
        {description ? <meta name="description" content={description} /> : null}
        <link rel="canonical" href={canonicalUrl} />
        {favicon32Url ? <link rel="icon" type="image/png" sizes="32x32" href={favicon32Url} /> : null}
        {favicon192Url ? <link rel="icon" type="image/png" sizes="192x192" href={favicon192Url} /> : null}
        {appleTouchIconUrl ? <link rel="apple-touch-icon" sizes="180x180" href={appleTouchIconUrl} /> : null}
        {enabledLocales.map((loc) => (
          <link
            key={loc}
            rel="alternate"
            hreflang={loc}
            href={`${baseOrigin}${localizedPath(currentPath, loc, site.defaultLocale)}`}
          />
        ))}
        <link
          rel="alternate"
          hreflang="x-default"
          href={`${baseOrigin}${localizedPath(currentPath, site.defaultLocale, site.defaultLocale)}`}
        />
        <link
          rel="alternate"
          type="application/rss+xml"
          title={`${charityName} RSS`}
          href="/rss.xml"
        />
        <style nonce={cspNonce}>{raw(`${cssVars}\n${theme.css}`)}</style>
        {jsonLdList.map((entry, idx) => (
          <script key={idx} type="application/ld+json" nonce={cspNonce}>
            {raw(JSON.stringify(entry).replace(/</g, '\\u003c'))}
          </script>
        ))}
      </head>
      <body>
        <a class="ks-skip" href="#main-content">
          Skip to main content
        </a>

        {isPreview ? (
          <div class="ks-preview-bar" role="region" aria-label="Draft preview notice">
            <div class="ks-container ks-preview-inner">
              <span>
                <strong>Draft Preview Mode</strong> — showing unpublished changes from Kist CMS
                (not visible to the public).
              </span>
              <form method="post" action="/_preview/exit">
                <button type="submit" class="ks-preview-btn">
                  Exit Preview
                </button>
              </form>
            </div>
          </div>
        ) : null}

        <header class="ks-header">
          <div class="ks-container ks-header-inner">
            <a class="ks-brand" href={localizedPath('/', locale, site.defaultLocale)}>
              {logoUrl ? (
                <img src={logoUrl} alt={org?.logo?.altText || `${wordmark} logo`} />
              ) : null}
              <span>{wordmark}</span>
            </a>

            <nav class="ks-nav" aria-label="Main navigation">
              {navItems.map((item) => (
                <a
                  key={item.key}
                  href={item.href}
                  aria-current={item.isCurrent ? 'page' : undefined}
                  target={item.isExternal ? '_blank' : undefined}
                  rel={item.isExternal ? 'noopener noreferrer' : undefined}
                >
                  {item.label}
                  {item.isExternal ? <span class="ks-sr-only"> (opens in a new tab)</span> : null}
                </a>
              ))}

              {site.themeConfig.showDonateCta && safeDonateUrl ? (
                <a
                  class="ks-btn ks-btn-accent"
                  href={safeDonateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {site.themeConfig.donateCtaLabel || 'Donate'}
                  <span class="ks-sr-only"> (opens in a new tab)</span>
                </a>
              ) : null}
            </nav>

            {enabledLocales.length > 1 ? (
              <nav class="ks-lang" aria-label="Language">
                {enabledLocales.map((loc) => (
                  <a
                    key={loc}
                    href={localizedPath(currentPath, loc, site.defaultLocale)}
                    hreflang={loc}
                    aria-current={loc === locale ? 'true' : undefined}
                  >
                    {LOCALE_LABELS[loc] ?? loc}
                  </a>
                ))}
              </nav>
            ) : null}
          </div>
        </header>

        <main id="main-content" tabindex={-1}>
          <div class="ks-container">{children}</div>
        </main>

        <footer class="ks-footer">
          <div class="ks-container">
            <div class="ks-footer-grid">
              <div>
                <h2>{charityName}</h2>
                {org?.tagline ? <p>{org.tagline}</p> : null}
                {org?.address ? (
                  <p>
                    {org.address}
                    {org.postcode ? `, ${org.postcode}` : ''}
                  </p>
                ) : null}
              </div>

              <div>
                <h2>Contact &amp; Safeguarding</h2>
                <ul>
                  {(() => {
                    const phone = formatPhone(org?.phone);
                    return phone ? (
                      <li>
                        Tel: <a href={`tel:${phone.tel}`}>{phone.display}</a>
                      </li>
                    ) : null;
                  })()}
                  {org?.email ? (
                    <li>
                      Email: <a href={`mailto:${org.email}`}>{org.email}</a>
                    </li>
                  ) : null}
                  {org?.safeguardingContactEmail ? (
                    <li>
                      Safeguarding:{' '}
                      <a href={`mailto:${org.safeguardingContactEmail}`}>
                        {org.safeguardingLeadName || org.safeguardingContactEmail}
                      </a>
                    </li>
                  ) : null}
                </ul>
              </div>

              <div>
                <h2>Explore</h2>
                <ul>
                  {navItems
                    .filter((item) => item.href !== '/' && item.href !== '/contact')
                    .slice(0, 6)
                    .map((item) => (
                      <li key={`footer-${item.key}`}>
                        <a
                          href={item.href}
                          target={item.isExternal ? '_blank' : undefined}
                          rel={item.isExternal ? 'noopener noreferrer' : undefined}
                        >
                          {item.label}
                          {item.isExternal ? (
                            <span class="ks-sr-only"> (opens in a new tab)</span>
                          ) : null}
                        </a>
                      </li>
                    ))}
                </ul>
              </div>

              <div>
                <h2>Governance &amp; Accessibility</h2>
                <ul>
                  <li>
                    <a href={localizedPath('/team', locale, site.defaultLocale)}>Trustees &amp; team</a>
                  </li>
                  <li>
                    <a href={localizedPath('/policies', locale, site.defaultLocale)}>
                      Policies &amp; annual reports
                    </a>
                  </li>
                  <li>
                    <a href={localizedPath('/accessibility', locale, site.defaultLocale)}>
                      Accessibility statement
                    </a>
                  </li>
                  <li>
                    <a href={localizedPath('/privacy', locale, site.defaultLocale)}>
                      Privacy policy
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <div class="ks-legal">
              {footerNote ? <p class="ks-footer-note">{footerNote}</p> : null}
              {org?.charityNumber ? (
                <p>
                  Registered charity no. <strong>{org.charityNumber}</strong>
                  {org.regulator && REGULATOR_LABELS[org.regulator]
                    ? ` — regulated by the ${REGULATOR_LABELS[org.regulator]}.`
                    : '.'}
                  {showGiftAid ? ' Eligible for UK Gift Aid.' : ''}
                </p>
              ) : showGiftAid ? (
                <p>Eligible for UK Gift Aid.</p>
              ) : null}
              <p>Powered by Kist CMS &amp; Kist Sites (UK GDPR hosted in London).</p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
