import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher, signPreviewToken } from '../src/crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG } from '../src/db/schema.js';
import type { ContentClientFactory, SiteContentClient } from '../src/kist/blueprinted.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function makeFixture() {
  const cipher = createSecretCipher(KEK);
  const record: ResolvedSiteRecord = {
    site: {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      subdomain: 'forth-pantry',
      kistBaseUrl: 'https://cms.kistcms.org.uk',
      kistSpaceSlug: 'forth-community-pantry',
      kistDeliveryKeyEnc: cipher.encrypt('crn_live_key'),
      kistPreviewKeyEnc: cipher.encrypt('crn_prev_key'),
      kistWebhookSecretEnc: cipher.encrypt('whsec_key'),
      defaultLocale: 'en-GB',
      enabledLocales: ['en-GB', 'gd'],
      themeConfig: DEFAULT_THEME_CONFIG,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    customDomains: [
      {
        id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        siteId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        hostname: 'www.forthpantry.org.uk',
        isCanonical: true,
        status: 'active',
        cloudflareHostnameId: null,
        sslStatus: 'active',
        verificationTxtName: null,
        verificationTxtValue: null,
        lastCheckedAt: null,
        lastError: null,
        dnsVerifiedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        siteId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        hostname: 'forthpantry.org.uk',
        isCanonical: false,
        status: 'active',
        cloudflareHostnameId: null,
        sslStatus: 'active',
        verificationTxtName: null,
        verificationTxtValue: null,
        lastCheckedAt: null,
        lastError: null,
        dnsVerifiedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    canonicalHost: 'www.forthpantry.org.uk',
  };

  const store: SiteStore = {
    ping: async () => true,
    findById: async (id) => (id === record.site.id ? record : null),
    findBySubdomain: async (sub) => (sub === 'forth-pantry' ? record : null),
    findByCustomDomain: async (host) =>
      host === 'www.forthpantry.org.uk' || host === 'forthpantry.org.uk' ? record : null,
    findBySpaceSlug: async () => record,
    listSites: async () => [record],
    createSite: async () => record,
    updateSiteThemeConfig: async () => record.site,
    updateSiteKistKeys: async () => record.site,
    deleteSite: async () => true,
    listCustomDomains: async () => record.customDomains,
    getCustomDomain: async (_siteId, domainId) =>
      record.customDomains.find((d) => d.id === domainId) ?? null,
    createCustomDomain: async () => record.customDomains[0]!,
    updateCustomDomain: async () => record.customDomains[0]!,
    setCanonicalCustomDomain: async () => record.customDomains[0]!,
    deleteCustomDomain: async () => true,
    recordWebhookDelivery: async () => 'recorded',
  };

  const factory: ContentClientFactory = ({ preview }) => {
    const client: SiteContentClient = {
      getOrgProfile: async (locale) => ({
        sys: {
          id: 'org-1',
          contentType: 'org_profile',
          slug: null,
          status: 'published',
          version: 1,
          locale,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          publishedAt: '2026-01-01T00:00:00Z',
        },
        fields: {
          name: locale === 'gd' ? 'Preas Coimhearsnachd Fhoirthe' : 'Forth Community Pantry',
          tagline: preview ? 'DRAFT TAGLINE' : 'Dignified community food support in Leith',
          charityNumber: 'SC049812',
          regulator: 'oscr',
          giftAidEnabled: true,
          donateUrl: 'https://donate.example.org/forth',
          about: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Click safely',
                    marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                  },
                ],
              },
            ],
          },
        },
      }),
      getServices: async () => [],
      getServiceBySlug: async () => null,
      getEvents: async () => [
        {
          sys: {
            id: 'evt-1',
            contentType: 'event',
            slug: 'harvest-supper',
            status: preview ? 'draft' : 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: preview ? null : '2026-01-01T00:00:00Z',
          },
          fields: {
            title: preview ? 'Draft Autumn Supper' : 'Harvest Supper',
            slug: 'harvest-supper',
            startDate: '2026-10-15T18:00:00Z',
            venueName: 'Leith Community Centre',
          },
        },
      ],
      getEventBySlug: async () => null,
      getNews: async () => [],
      getNewsBySlug: async () => null,
      getAppeals: async () => [],
      getAppealBySlug: async () => null,
      getTeam: async () => [],
      getPolicies: async () => [],
      getPages: async () => [],
      getPageBySlug: async () => null,
    };
    return client;
  };

  const app = createApp({
    controlHost: 'sites.kistcms.org.uk',
    subdomainSuffix: 'kistsites.org.uk',
    previewSigningSecret: PREVIEW_SECRET,
    isProduction: false,
    store,
    cipher,
    purger: createNoopPurger(),
    createContentClient: factory,
  });

  return { app, record };
}

describe('Multi-tenant SSR, localization, canonical redirects, and Live Preview', () => {
  it('renders accessible UK charity homepage in en-GB and gd with CSP nonces and OSCR footer', async () => {
    const { app } = makeFixture();

    const res = await app.request('https://forth-pantry.kistsites.org.uk/', {
      headers: { Host: 'forth-pantry.kistsites.org.uk' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('s-maxage=3600');
    expect(res.headers.get('content-security-policy')).toContain("object-src 'none'");
    const html = await res.text();
    expect(html).toContain('lang="en-GB"');
    expect(html).toContain('Forth Community Pantry');
    expect(html).toContain('SC049812');
    expect(html).toContain('Skip to main content');
    expect(html).toContain('Harvest Supper');

    const gdRes = await app.request('https://forth-pantry.kistsites.org.uk/gd', {
      headers: { Host: 'forth-pantry.kistsites.org.uk' },
    });
    expect(gdRes.status).toBe(200);
    const gdHtml = await gdRes.text();
    expect(gdHtml).toContain('lang="gd"');
    expect(gdHtml).toContain('Preas Coimhearsnachd Fhoirthe');
  });

  it('neutralizes javascript: XSS links in TipTap rich text on /about', async () => {
    const { app } = makeFixture();
    const res = await app.request('https://forth-pantry.kistsites.org.uk/about', {
      headers: { Host: 'forth-pantry.kistsites.org.uk' },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Click safely');
    expect(html).not.toContain('javascript:alert');
  });

  it('301-redirects apex custom domain alias to canonical www host', async () => {
    const { app } = makeFixture();
    const res = await app.request('https://forthpantry.org.uk/events', {
      headers: { Host: 'forthpantry.org.uk' },
    });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://www.forthpantry.org.uk/events');
  });

  it('activates Live Draft Preview via signed token and enforces no-store cache bypass', async () => {
    const { app, record } = makeFixture();
    const token = signPreviewToken(PREVIEW_SECRET, record.site.id, 900);

    const enterRes = await app.request(
      `https://www.forthpantry.org.uk/_preview/enter?token=${encodeURIComponent(token)}&redirect=/`,
      { headers: { Host: 'www.forthpantry.org.uk' } },
    );
    expect(enterRes.status).toBe(302);
    const setCookieHeader = enterRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain('__kist_preview=');

    const previewRes = await app.request('https://www.forthpantry.org.uk/', {
      headers: {
        Host: 'www.forthpantry.org.uk',
        Cookie: `__kist_preview=${token}`,
      },
    });
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('cache-control')).toContain('no-store');
    expect(previewRes.headers.get('cdn-cache-control')).toBe('no-store');
    expect(previewRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const html = await previewRes.text();
    expect(html).toContain('Draft Preview Mode');
    expect(html).toContain('DRAFT TAGLINE');
    expect(html).toContain('Draft Autumn Supper');
  });

  it('serves multi-locale sitemap.xml, robots.txt, and rss.xml', async () => {
    const { app } = makeFixture();

    const robots = await app.request('https://www.forthpantry.org.uk/robots.txt', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain('Disallow: /_preview/');

    const sitemap = await app.request('https://www.forthpantry.org.uk/sitemap.xml', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(sitemap.status).toBe(200);
    const smXml = await sitemap.text();
    expect(smXml).toContain('https://www.forthpantry.org.uk/events/harvest-supper');
    expect(smXml).toContain('hreflang="gd"');

    const rss = await app.request('https://www.forthpantry.org.uk/rss.xml', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(rss.status).toBe(200);
    expect(await rss.text()).toContain('Event: Harvest Supper');
  });
});
