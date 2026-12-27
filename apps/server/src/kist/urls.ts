import type { ResolvedSiteRecord } from '../db/index.js';

export const SUPPORTED_SECONDARY_LOCALES = ['gd', 'cy'] as const;
export type SupportedLocale = 'en-GB' | 'gd' | 'cy';

const RESERVED_PAGE_SLUGS = new Set<string>([
  'auth',
  'api',
  'healthz',
  'readyz',
  'robots.txt',
  'sitemap.xml',
  'rss.xml',
  ...SUPPORTED_SECONDARY_LOCALES,
]);

const UNSAFE_SLUG_CHARS_RE = /[\x00-\x1f\x7f\s?#]/;

/**
 * Returns true if a CMS `page` slug is reserved for platform/system routes
 * or contains unsafe path traversal, whitespace, query/fragment, or control characters.
 */
export function isReservedPageSlug(slug: string): boolean {
  if (typeof slug !== 'string') return true;
  if (/[\x00-\x1f\x7f]/.test(slug)) return true;
  const trimmed = slug.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('_')) return true;
  if (
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    UNSAFE_SLUG_CHARS_RE.test(trimmed)
  ) {
    return true;
  }
  return RESERVED_PAGE_SLUGS.has(trimmed.toLowerCase());
}

const DOTTED_QUAD_IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const match = DOTTED_QUAD_IPV4_RE.exec(ip);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return true;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  return false;
}

function isPrivateOrReservedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase();
  if (ip === '::' || ip === '::1') return true;

  // Handle IPv4-mapped IPv6 in both dotted-quad (::ffff:127.0.0.1) and WHATWG hex (::ffff:7f00:1) forms
  if (ip.startsWith('::ffff:')) {
    const rest = ip.slice('::ffff:'.length);
    if (DOTTED_QUAD_IPV4_RE.test(rest)) {
      return isPrivateOrReservedIpv4(rest);
    }
    const hexParts = rest.split(':');
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0]!, 16);
      const lo = Number.parseInt(hexParts[1]!, 16);
      if (
        !Number.isNaN(hi) &&
        !Number.isNaN(lo) &&
        hi >= 0 &&
        hi <= 0xffff &&
        lo >= 0 &&
        lo <= 0xffff
      ) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(ipv4);
      }
    }
    return true;
  }

  // Check first 16-bit group for ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  const firstSegment = ip.split(':')[0] ?? '';
  if (firstSegment) {
    const firstVal = Number.parseInt(firstSegment, 16);
    if (!Number.isNaN(firstVal)) {
      if ((firstVal & 0xfe00) === 0xfc00) return true; // fc00::/7
      if ((firstVal & 0xffc0) === 0xfe80) return true; // fe80::/10
      if ((firstVal & 0xff00) === 0xff00) return true; // ff00::/8
    }
  }

  // Check expanded all-zero / loopback forms (e.g. 0:0:0:0:0:0:0:0 or 0:0:0:0:0:0:0:1)
  const parts = ip.split(':').filter((p) => p.length > 0);
  if (parts.length > 0 && parts.every((p) => /^0+$/.test(p))) return true;
  if (
    parts.length > 0 &&
    parts.slice(0, -1).every((p) => /^0+$/.test(p)) &&
    /^0*1$/.test(parts[parts.length - 1]!)
  ) {
    return true;
  }

  return false;
}

/**
 * Validates that a Kist CMS base URL is safe against SSRF:
 * - Only http:/https: (https: required when `isProduction` is true)
 * - No embedded credentials (username/password)
 * - Rejects localhost, cloud metadata hostnames, loopback, RFC1918, link-local, ULA, and IPv4-mapped IPv6
 */
export function isSafeKistBaseUrl(
  rawUrl: string,
  options?: { isProduction?: boolean },
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (options?.isProduction) {
    if (parsed.protocol !== 'https:') return false;
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  if (parsed.username || parsed.password) return false;

  const rawHost = parsed.hostname.toLowerCase();
  const host = rawHost.endsWith('.') ? rawHost.slice(0, -1) : rawHost;
  if (!host) return false;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal' ||
    host.endsWith('.metadata.google.internal') ||
    host === 'metadata.goog' ||
    host.endsWith('.metadata.goog') ||
    host === 'instance-data'
  ) {
    return false;
  }

  const unbracketed =
    host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;

  if (DOTTED_QUAD_IPV4_RE.test(unbracketed)) {
    return !isPrivateOrReservedIpv4(unbracketed);
  }

  if (unbracketed.includes(':')) {
    return !isPrivateOrReservedIpv6(unbracketed);
  }

  return true;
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
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};
  const contentType = data.contentTypeApiId ?? data.contentType;
  const slug = typeof data.slug === 'string' && data.slug.trim()
    ? data.slug.trim()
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

  if (typeof payload?.event === 'string' && payload.event.startsWith('asset.') && typeof data.assetId === 'string') {
    relativePaths.add(`/_media/${encodeURIComponent(data.assetId)}`);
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
