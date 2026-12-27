import { Hono } from 'hono';
import type { SecretCipher } from '../crypto/secrets.js';
import type { ContentClientFactory } from '../kist/blueprinted.js';
import { isReservedPageSlug, localizedPath } from '../kist/urls.js';
import type { HostVariables } from '../middleware/host.js';

const XML_ILLEGAL_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(XML_ILLEGAL_CONTROL_CHARS_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatRssPubDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toUTCString();
}

export function createSeoRoutes(deps: {
  cipher: SecretCipher;
  createContentClient: ContentClientFactory;
}) {
  const router = new Hono<{ Variables: HostVariables }>();

  router.get('/robots.txt', (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Not found', 404);
    c.header('Cache-Control', 'public, max-age=300, s-maxage=3600');
    c.header('Content-Type', 'text/plain; charset=utf-8');
    return c.body(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /_preview/',
        `Sitemap: https://${tenant.canonicalHost}/sitemap.xml`,
      ].join('\n') + '\n',
    );
  });

  router.get('/sitemap.xml', async (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Not found', 404);

    const apiKey = deps.cipher.decrypt(tenant.site.kistDeliveryKeyEnc);
    const client = deps.createContentClient({
      baseUrl: tenant.site.kistBaseUrl,
      space: tenant.site.kistSpaceSlug,
      apiKey,
      preview: false,
      defaultLocale: tenant.site.defaultLocale,
    });

    const defLocale = tenant.site.defaultLocale;
    const locales =
      tenant.site.enabledLocales.length > 0 ? tenant.site.enabledLocales : [defLocale];

    const [services, events, news, appeals, pages] = await Promise.all([
      client.getServices(defLocale, 100),
      client.getEvents(defLocale, 100),
      client.getNews(defLocale, 100),
      client.getAppeals(defLocale, 100),
      client.getPages(defLocale, 100),
    ]);

    const pathSet = new Set<string>([
      '/',
      '/about',
      '/services',
      '/events',
      '/news',
      '/appeals',
      '/team',
      '/policies',
      '/contact',
      '/accessibility',
      '/privacy',
      ...services
        .map((s) => (typeof s.fields?.slug === 'string' ? s.fields.slug.trim() : ''))
        .filter(Boolean)
        .map((slug) => `/services/${slug}`),
      ...events
        .map((e) => (typeof e.fields?.slug === 'string' ? e.fields.slug.trim() : ''))
        .filter(Boolean)
        .map((slug) => `/events/${slug}`),
      ...news
        .map((n) => (typeof n.fields?.slug === 'string' ? n.fields.slug.trim() : ''))
        .filter(Boolean)
        .map((slug) => `/news/${slug}`),
      ...appeals
        .map((a) => (typeof a.fields?.slug === 'string' ? a.fields.slug.trim() : ''))
        .filter(Boolean)
        .map((slug) => `/appeals/${slug}`),
    ]);
    for (const pg of pages) {
      const rawSlug = pg.fields?.slug;
      if (typeof rawSlug === 'string' && !isReservedPageSlug(rawSlug)) {
        const slug = rawSlug.trim();
        if (slug) {
          pathSet.add(`/${slug}`);
        }
      }
    }
    const paths = Array.from(pathSet);

    const origin = `https://${tenant.canonicalHost}`;
    const urlNodes = paths.flatMap((rel) =>
      locales.map((loc) => {
        const locUrl = `${origin}${localizedPath(rel, loc, defLocale)}`;
        const alternates = locales
          .map(
            (alt) =>
              `<xhtml:link rel="alternate" hreflang="${escapeXml(alt)}" href="${escapeXml(`${origin}${localizedPath(rel, alt, defLocale)}`)}"/>`,
          )
          .join('');
        return `<url><loc>${escapeXml(locUrl)}</loc>${alternates}</url>`;
      }),
    );

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">` +
      urlNodes.join('') +
      `</urlset>`;

    c.header('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    c.header('Content-Type', 'application/xml; charset=utf-8');
    return c.body(xml);
  });

  router.get('/rss.xml', async (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Not found', 404);

    const apiKey = deps.cipher.decrypt(tenant.site.kistDeliveryKeyEnc);
    const client = deps.createContentClient({
      baseUrl: tenant.site.kistBaseUrl,
      space: tenant.site.kistSpaceSlug,
      apiKey,
      preview: false,
      defaultLocale: tenant.site.defaultLocale,
    });

    const locale = tenant.site.defaultLocale;
    const [orgEntry, news, events] = await Promise.all([
      client.getOrgProfile(locale),
      client.getNews(locale, 20),
      client.getEvents(locale, 20),
    ]);

    const origin = `https://${tenant.canonicalHost}`;
    const charityName = orgEntry?.fields?.name || tenant.site.subdomain;

    const items = [
      ...news.map((n) => {
        const slug = typeof n.fields?.slug === 'string' ? n.fields.slug.trim() : '';
        return {
          title: typeof n.fields?.title === 'string' ? n.fields.title : '',
          link: slug ? `${origin}/news/${slug}` : `${origin}/news`,
          description: typeof n.fields?.excerpt === 'string' ? n.fields.excerpt : '',
          pubDate:
            formatRssPubDate(n.fields?.publishDate) ?? formatRssPubDate(n.sys?.updatedAt),
        };
      }),
      ...events.map((e) => {
        const slug = typeof e.fields?.slug === 'string' ? e.fields.slug.trim() : '';
        const rawTitle = typeof e.fields?.title === 'string' ? e.fields.title : '';
        return {
          title: rawTitle ? `Event: ${rawTitle}` : 'Event',
          link: slug ? `${origin}/events/${slug}` : `${origin}/events`,
          description: typeof e.fields?.summary === 'string' ? e.fields.summary : '',
          pubDate:
            formatRssPubDate(e.fields?.startDate) ?? formatRssPubDate(e.sys?.updatedAt),
        };
      }),
    ];

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<rss version="2.0"><channel>` +
      `<title>${escapeXml(charityName)}</title>` +
      `<link>${escapeXml(origin)}</link>` +
      `<description>${escapeXml(orgEntry?.fields?.tagline ?? charityName)}</description>` +
      `<language>${escapeXml(locale)}</language>` +
      items
        .map(
          (item) =>
            `<item><title>${escapeXml(item.title)}</title><link>${escapeXml(item.link)}</link><guid>${escapeXml(item.link)}</guid><description>${escapeXml(item.description)}</description>${item.pubDate ? `<pubDate>${escapeXml(item.pubDate)}</pubDate>` : ''}</item>`,
        )
        .join('') +
      `</channel></rss>`;

    c.header('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    c.header('Content-Type', 'application/rss+xml; charset=utf-8');
    return c.body(xml);
  });

  return router;
}
