import type { ResolvedSiteRecord } from '../db/index.js';

export const SUPPORTED_SECONDARY_LOCALES = ['gd', 'cy'] as const;
export type SupportedLocale = 'en-GB' | 'gd' | 'cy';

const RESERVED_PAGE_SLUGS = new Set([
  'auth',
  'api',
  'healthz',
  'readyz',
  'robots.txt',
  'sitemap.xml',
  'rss.xml',
]);

/**
 * Returns true if a CMS `page` slug is reserved for platform/system routes
 * or contains unsafe path traversal / separator characters.
 */
export function isReservedPageSlug(slug: string): boolean {
  const trimmed = slug.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('_')) return true;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) return true;
  return RESERVED_PAGE_SLUGS.has(trimmed.toLowerCase());
}

export function localePrefix(locale: string, defaultLocale: string): string {
  return locale === defaultLocale ? '' : `/${locale}`;
}

export function localizedPath(
  path: string,
  locale: string,
  defaultLocale: string,
): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const prefix = localePrefix(locale, defaultLocale);
  if (normalized === '/') {
    return prefix ? `${prefix}/` : '/';
  }
  return `${prefix}${normalized}`;
}

export interface KistWebhookPayload {
  id: string;
  event: string;
  timestamp: string;
  space: {
    id: string;
    slug: string;
  };
  data: {
    contentType?: string;
    contentTypeApiId?: string;
    slug?: string;
    assetId?: string;
    [key: string]: unknown;
  };
}

/**
 * Computes the exact set of public URLs to purge across the site's subdomain,
 * active custom domains, and enabled locales when a Kist CMS webhook fires.
 */
export function planPurgeUrls(params: {
  record: ResolvedSiteRecord;
  subdomainSuffix: string;
  payload: KistWebhookPayload;
}): string[] {
  const { record, subdomainSuffix, payload } = params;
  const { site, customDomains } = record;

  const hosts = new Set<string>([`${site.subdomain}.${subdomainSuffix}`]);
  for (const d of customDomains) {
    if (d.status === 'active') {
      hosts.add(d.hostname);
    }
  }

  const locales = site.enabledLocales.length > 0 ? site.enabledLocales : [site.defaultLocale];
  const contentType = payload.data.contentTypeApiId ?? payload.data.contentType;
  const slug = typeof payload.data.slug === 'string' && payload.data.slug.trim()
    ? payload.data.slug.trim()
    : undefined;

  const relativePaths = new Set<string>(['/', '/sitemap.xml', '/rss.xml']);

  switch (contentType) {
    case 'org_profile':
      relativePaths.add('/about');
      relativePaths.add('/contact');
      relativePaths.add('/safeguarding');
      relativePaths.add('/accessibility');
      relativePaths.add('/privacy');
      break;
    case 'support_service':
      relativePaths.add('/services');
      if (slug) relativePaths.add(`/services/${slug}`);
      break;
    case 'event':
      relativePaths.add('/events');
      if (slug) relativePaths.add(`/events/${slug}`);
      break;
    case 'news_story':
      relativePaths.add('/news');
      if (slug) relativePaths.add(`/news/${slug}`);
      break;
    case 'fundraising_appeal':
      relativePaths.add('/appeals');
      if (slug) relativePaths.add(`/appeals/${slug}`);
      break;
    case 'team_member':
      relativePaths.add('/team');
      break;
    case 'policy_document':
      relativePaths.add('/policies');
      break;
    case 'page':
      if (slug) {
        const cleanSlug = slug.replace(/^\/+/, '');
        if (cleanSlug && !isReservedPageSlug(cleanSlug)) {
          relativePaths.add(`/${cleanSlug}`);
        }
      }
      break;
    default:
      // Broad fallback for content_type.updated or asset events
      relativePaths.add('/services');
      relativePaths.add('/events');
      relativePaths.add('/news');
      relativePaths.add('/appeals');
      relativePaths.add('/team');
      relativePaths.add('/policies');
      break;
  }

  if (payload.event.startsWith('asset.') && typeof payload.data.assetId === 'string') {
    relativePaths.add(`/_media/${encodeURIComponent(payload.data.assetId)}`);
  }

  const urls: string[] = [];
  for (const host of hosts) {
    for (const rel of relativePaths) {
      if (rel === '/sitemap.xml' || rel === '/rss.xml' || rel.startsWith('/_media/')) {
        urls.push(`https://${host}${rel}`);
        continue;
      }
      for (const locale of locales) {
        urls.push(`https://${host}${localizedPath(rel, locale, site.defaultLocale)}`);
      }
    }
  }

  return Array.from(new Set(urls));
}
