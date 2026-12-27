import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { SiteRow } from '../../db/schema.js';
import type { OrgProfileFields } from '../../kist/blueprinted.js';
import { buildProxiedMediaUrl } from '../../kist/blueprinted.js';
import { localizedPath } from '../../kist/urls.js';
import { buildThemeCssVariables, resolveThemeTokens } from '../tokens.js';
import { CAIRN_THEME_CSS } from './styles.js';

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
  jsonLd?: Record<string, unknown>;
  children: Child;
}

export function CairnLayout(props: LayoutProps) {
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
  const pageTitle = title === charityName ? charityName : `${title} — ${charityName}`;
  const tokens = resolveThemeTokens(site.themeConfig);
  const cssVars = buildThemeCssVariables(tokens);
  const logoUrl = buildProxiedMediaUrl(org?.logo, { width: 240, format: 'webp' });
  const sections = site.themeConfig.enabledSections;

  const navItems: Array<{ label: string; path: string }> = [
    { label: 'Home', path: '/' },
    ...(sections.services ? [{ label: 'Services', path: '/services' }] : []),
    ...(sections.events ? [{ label: 'Events', path: '/events' }] : []),
    ...(sections.news ? [{ label: 'News', path: '/news' }] : []),
    ...(sections.appeals ? [{ label: 'Appeals', path: '/appeals' }] : []),
    ...(sections.team ? [{ label: 'Team', path: '/team' }] : []),
    ...(sections.policies ? [{ label: 'Policies', path: '/policies' }] : []),
    { label: 'Contact', path: '/contact' },
  ];

  const enabledLocales =
    site.enabledLocales.length > 0 ? site.enabledLocales : [site.defaultLocale];
  const baseOrigin = new URL(canonicalUrl).origin;

  return (
    <html lang={locale}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{pageTitle}</title>
        {description ? <meta name="description" content={description} /> : null}
        <link rel="canonical" href={canonicalUrl} />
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
        <link rel="alternate" type="application/rss+xml" title={`${charityName} RSS`} href="/rss.xml" />
        <style nonce={cspNonce}>{raw(`${cssVars}\n${CAIRN_THEME_CSS}`)}</style>
        {jsonLd ? (
          <script type="application/ld+json" nonce={cspNonce}>
            {raw(JSON.stringify(jsonLd).replace(/</g, '\\u003c'))}
          </script>
        ) : null}
      </head>
      <body>
        <a class="ks-skip" href="#main-content">
          Skip to main content
        </a>

        {isPreview ? (
          <div class="ks-preview-bar" role="region" aria-label="Draft preview notice">
            <div class="ks-container ks-preview-inner">
              <span>
                <strong>Draft Preview Mode</strong> — showing unpublished changes from Kist CMS (not visible to the public).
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
                <img src={logoUrl} alt={org?.logo?.altText || `${charityName} logo`} />
              ) : null}
              <span>{charityName}</span>
            </a>

            <nav class="ks-nav" aria-label="Main navigation">
              {navItems.map((item) => {
                const href = localizedPath(item.path, locale, site.defaultLocale);
                const isCurrent = currentPath === item.path;
                return (
                  <a
                    key={item.path}
                    href={href}
                    aria-current={isCurrent ? 'page' : undefined}
                  >
                    {item.label}
                  </a>
                );
              })}

              {site.themeConfig.showDonateCta && org?.donateUrl ? (
                <a
                  class="ks-btn ks-btn-accent"
                  href={org.donateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {site.themeConfig.donateCtaLabel || 'Donate'}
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
                  {org?.phone ? (
                    <li>
                      Tel: <a href={`tel:${org.phone.replace(/\s+/g, '')}`}>{org.phone}</a>
                    </li>
                  ) : null}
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
                <h2>Governance &amp; Accessibility</h2>
                <ul>
                  <li>
                    <a href={localizedPath('/about', locale, site.defaultLocale)}>About us</a>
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
              {org?.charityNumber ? (
                <p>
                  Registered charity no. <strong>{org.charityNumber}</strong>
                  {org.regulator && REGULATOR_LABELS[org.regulator]
                    ? ` — regulated by the ${REGULATOR_LABELS[org.regulator]}.`
                    : '.'}
                  {org.giftAidEnabled ? ' Eligible for UK Gift Aid.' : ''}
                </p>
              ) : null}
              <p>Powered by Kist CMS &amp; Kist Sites (UK GDPR hosted in London).</p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
