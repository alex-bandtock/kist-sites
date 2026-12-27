import type { KistEntry, RichTextDocument } from '@kist-cms/sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  normalizeRichTextHeadings,
  renderNormalizedRichText,
} from '../src/blocks/headings.js';
import { PageBlocksRenderer } from '../src/blocks/renderer.js';
import {
  isSafeBlockUrl,
  PageSectionSchema,
  parsePageSections,
} from '../src/blocks/schema.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG, type SiteThemeConfig } from '../src/db/schema.js';
import type { ContentClientFactory, PageFields, SiteContentClient } from '../src/kist/blueprinted.js';
import { planPurgeUrls } from '../src/kist/urls.js';
import { isReservedPageSlug } from '../src/routes/public.js';
import { AppealDetailPage, EventDetailPage, HomePage } from '../src/themes/cairn/pages.js';
import { getThemeDefinition, listThemes, resolveTheme } from '../src/themes/registry.js';
import { resolveThemeTokens } from '../src/themes/tokens.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const ALL_EIGHT_SECTIONS = [
  {
    type: 'hero' as const,
    heading: 'Volunteer with Forth Pantry',
    intro: 'Help neighbours access dignified weekly food support in Leith.',
    ctaLabel: 'Apply today',
    ctaUrl: '/contact',
    imageAssetId: 'asset-hero-1',
    imageAlt: 'Volunteers sorting fresh produce crates at Leith community hub',
  },
  {
    type: 'rich_text' as const,
    heading: 'Why volunteering matters',
    body: {
      type: 'doc' as const,
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Shifted from H1' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Every shift makes a real difference.' }] },
        { type: 'heading', attrs: { level: 5 }, content: [{ type: 'text', text: 'Shifted from H5' }] },
      ],
    },
  },
  {
    type: 'blueprint_feed' as const,
    heading: 'Upcoming Volunteer Events',
    contentType: 'event' as const,
    limit: 3,
  },
  {
    type: 'call_to_action' as const,
    heading: 'Fund a weekly food parcel',
    body: '£15 helps provide fresh groceries for a local household.',
    variant: 'donate' as const,
    ctaLabel: 'Donate now',
    ctaUrl: 'https://donate.example.org/forth',
    showGiftAidBadge: true,
  },
  {
    type: 'impact_stats' as const,
    heading: 'Our 2025 Community Impact',
    items: [
      { value: '1,420', label: 'Households supported', context: 'Across Leith and North Edinburgh' },
      { value: '98%', label: 'Volunteer retention', context: 'Annual survey 2025' },
    ],
  },
  {
    type: 'faq_accordion' as const,
    heading: 'Frequently Asked Questions',
    items: [
      {
        question: 'Do I need prior experience?',
        answer: 'No prior experience is needed — full induction and safeguarding training are provided.',
      },
      {
        question: 'What hours can I volunteer?',
        answer: 'Shifts run Tuesday to Saturday mornings and afternoons.',
      },
    ],
  },
  {
    type: 'document_list' as const,
    heading: 'Volunteer Policies & Handbooks',
    category: 'Safeguarding',
    limit: 5,
  },
  {
    type: 'contact_panel' as const,
    heading: 'Speak with our volunteer coordinator',
    intro: 'Get in touch if you have any accessibility needs before your first shift.',
  },
];

function makeTestApp(
  themeOverrides?: Partial<SiteThemeConfig>,
  extraPages: KistEntry<PageFields>[] = [],
) {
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
      themeConfig: {
        ...DEFAULT_THEME_CONFIG,
        ...themeOverrides,
      },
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
    ],
    canonicalHost: 'www.forthpantry.org.uk',
  };

  const store: SiteStore = {
    ping: async () => true,
    findById: async (id) => (id === record.site.id ? record : null),
    findBySubdomain: async (sub) => (sub === 'forth-pantry' ? record : null),
    findByCustomDomain: async (host) => (host === 'www.forthpantry.org.uk' ? record : null),
    findBySpaceSlug: async () => record,
    listSites: async () => [record],
    createSite: async () => record,
    updateSiteThemeConfig: async () => record.site,
    updateSiteKistKeys: async () => record.site,
    deleteSite: async () => true,
    listCustomDomains: async () => record.customDomains,
    getCustomDomain: async () => record.customDomains[0]!,
    createCustomDomain: async () => record.customDomains[0]!,
    updateCustomDomain: async () => record.customDomains[0]!,
    setCanonicalCustomDomain: async () => record.customDomains[0]!,
    deleteCustomDomain: async () => true,
    recordWebhookDelivery: async () => 'recorded',
  };

  const factory: ContentClientFactory = () => {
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
          tagline: 'Dignified community food support in Leith',
          charityNumber: 'SC049812',
          regulator: 'oscr',
          giftAidEnabled: true,
          address: '12 Leith Walk, Edinburgh',
          postcode: 'EH6 5AE',
          phone: '0131 555 0199',
          email: 'hello@forthpantry.org.uk',
          safeguardingLeadName: 'Mairi MacLeod',
          safeguardingContactEmail: 'safeguarding@forthpantry.org.uk',
          donateUrl: 'https://donate.example.org/forth',
        },
      }),
      getServices: async () => [],
      getServiceBySlug: async () => null,
      getEvents: async () => [
        {
          sys: {
            id: 'evt-1',
            contentType: 'event',
            slug: 'induction-morning',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Volunteer Induction Morning',
            slug: 'induction-morning',
            summary: 'Welcome session for new volunteers.',
            startDate: '2026-11-05T10:00:00Z',
            venueName: 'Leith Hub',
          },
        },
      ],
      getEventBySlug: async () => null,
      getNews: async () => [],
      getNewsBySlug: async () => null,
      getAppeals: async () => [
        {
          sys: {
            id: 'app-1',
            contentType: 'fundraising_appeal',
            slug: 'winter-warmth',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Winter Warmth Appeal',
            slug: 'winter-warmth',
            summary: 'Emergency heating and pantry vouchers.',
            targetAmountGbp: 10000,
            raisedAmountGbp: 6500,
            isUrgent: true,
            giftAidEligible: true,
          },
        },
      ],
      getAppealBySlug: async () => null,
      getTeam: async () => [],
      getPolicies: async () => [
        {
          sys: {
            id: 'pol-1',
            contentType: 'policy_document',
            slug: 'safeguarding-policy',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Safeguarding Policy 2026',
            slug: 'safeguarding-policy',
            documentType: 'Safeguarding',
            summary: 'How we protect vulnerable adults and children.',
            effectiveDate: '2026-01-15T00:00:00Z',
            documentFile: {
              sys: {
                id: 'asset-pdf-1',
                filename: 'safeguarding-2026.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 430080, // 420 KB
                width: null,
                height: null,
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-15T00:00:00Z',
              },
              url: 'https://cms.kistcms.org.uk/assets/asset-pdf-1',
              altText: 'Safeguarding Policy 2026 PDF',
              isDecorative: false,
              title: 'Safeguarding Policy 2026',
              description: null,
            },
          },
        },
        {
          sys: {
            id: 'pol-2',
            contentType: 'policy_document',
            slug: 'annual-report-2025',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Annual Report 2025',
            slug: 'annual-report-2025',
            documentType: 'Annual Report',
            summary: 'OSCR annual trustees report.',
          },
        },
      ],
      getPages: async (locale) => [
        {
          sys: {
            id: 'pg-1',
            contentType: 'page',
            slug: 'volunteer',
            status: 'published',
            version: 1,
            locale,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: locale === 'gd' ? 'Saor-thoileachas' : 'Volunteer With Us',
            slug: 'volunteer',
            summary: 'Join our friendly community team in Leith.',
            sections: ALL_EIGHT_SECTIONS,
          },
        },
        ...extraPages,
      ],
      getPageBySlug: async (locale, slug) => {
        if (slug !== 'volunteer') return null;
        return {
          sys: {
            id: 'pg-1',
            contentType: 'page',
            slug: 'volunteer',
            status: 'published',
            version: 1,
            locale,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: locale === 'gd' ? 'Saor-thoileachas' : 'Volunteer With Us',
            slug: 'volunteer',
            summary: 'Join our friendly community team in Leith.',
            sections: ALL_EIGHT_SECTIONS,
          },
        };
      },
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

describe('Safe block URL validator & 8-block Zod schema', () => {
  it('blocks unsafe URL schemes, protocol-relative URLs, backslashes, control chars, and entity colons', () => {
    const badUrls = [
      '',
      '   ',
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.org/uuid',
      'ftp://example.org/file',
      '//evil.example.com/phish',
      'https://example.org\\evil',
      'https://example.org/\u0007bell',
      'javascript&colon;alert(1)',
      'javascript&#58;alert(1)',
      'javascript&#x3a;alert(1)',
      '#',
    ];
    for (const url of badUrls) {
      expect(isSafeBlockUrl(url), `expected unsafe: ${url}`).toBe(false);
    }

    const goodUrls = [
      'https://donate.example.org/forth',
      'http://example.org/info',
      'mailto:hello@forthpantry.org.uk',
      'tel:+441315550199',
      '/services',
      '/gd/contact',
      '#main-content',
    ];
    for (const url of goodUrls) {
      expect(isSafeBlockUrl(url), `expected safe: ${url}`).toBe(true);
    }
  });

  it('validates all 8 block types and rejects missing hero imageAlt or unsafe URLs', () => {
    for (const section of ALL_EIGHT_SECTIONS) {
      const result = PageSectionSchema.safeParse(section);
      expect(result.success, `expected valid block: ${section.type}`).toBe(true);
    }

    const heroMissingAlt = PageSectionSchema.safeParse({
      type: 'hero',
      heading: 'Welcome',
      imageAssetId: 'asset-123',
    });
    expect(heroMissingAlt.success).toBe(false);

    const ctaUnsafeUrl = PageSectionSchema.safeParse({
      type: 'call_to_action',
      heading: 'Donate',
      variant: 'donate',
      ctaLabel: 'Give',
      ctaUrl: 'javascript:alert(1)',
    });
    expect(ctaUnsafeUrl.success).toBe(false);

    const tooManyStats = PageSectionSchema.safeParse({
      type: 'impact_stats',
      heading: 'Too many',
      items: Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: `Stat ${i}` })),
    });
    expect(tooManyStats.success).toBe(false);

    const parsed = parsePageSections([
      ALL_EIGHT_SECTIONS[0],
      { type: 'unknown_block', heading: 'Invalid' },
      ALL_EIGHT_SECTIONS[4],
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed.map((s) => s.type)).toEqual(['hero', 'impact_stats']);
  });
});

describe('Automatic heading-hierarchy enforcement', () => {
  it('normalizes skipped heading levels across nested containers without mutating input', () => {
    const input: RichTextDocument = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'First' }] },
        { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Second' }] },
        {
          type: 'blockquote',
          content: [
            { type: 'heading', attrs: { level: 6 }, content: [{ type: 'text', text: 'Nested' }] },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Back to min' }] },
              ],
            },
          ],
        },
      ],
    };

    const snapshot = JSON.stringify(input);

    const htmlMin2 = renderNormalizedRichText(input, 2);
    expect(htmlMin2).not.toContain('<h1');
    expect(htmlMin2).toContain('<h2>First</h2>');
    expect(htmlMin2).toContain('<h3>Second</h3>');
    expect(htmlMin2).toContain('<h4>Nested</h4>');
    expect(htmlMin2).toContain('<h2>Back to min</h2>');

    const htmlMin3 = renderNormalizedRichText(input, 3);
    expect(htmlMin3).not.toContain('<h1');
    expect(htmlMin3).not.toContain('<h2');
    expect(htmlMin3).toContain('<h3>First</h3>');
    expect(htmlMin3).toContain('<h4>Second</h4>');
    expect(htmlMin3).toContain('<h5>Nested</h5>');
    expect(htmlMin3).toContain('<h3>Back to min</h3>');

    // Even if caller passes minLevel = 1, h1 is strictly forbidden
    const normalizedMin1 = normalizeRichTextHeadings(input, 1);
    expect(normalizedMin1?.content?.[0]?.attrs?.level).toBe(2);

    // Input must never be mutated
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('Page blueprint SSR, JSON-LD, reserved slugs, control plane, SEO & purge', () => {
  it('renders all 8 blocks at /:slug and /gd/:slug with WebPage + BreadcrumbList JSON-LD and zero inline styles', async () => {
    const { app } = makeTestApp();

    const res = await app.request('https://www.forthpantry.org.uk/volunteer', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(res.status).toBe(200);
    const html = await res.text();

    expect(html).toContain('<h1>Volunteer With Us</h1>');
    // Hero block
    expect(html).toContain('Volunteer with Forth Pantry');
    expect(html).toContain('/_media/asset-hero-1?w=1200&amp;fmt=webp');
    // Rich text heading normalization under <h2> section -> starts at <h3>, then <h4>
    expect(html).toContain('<h3>Shifted from H1</h3>');
    expect(html).toContain('<h4>Shifted from H5</h4>');
    expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    // Blueprint feed
    expect(html).toContain('Volunteer Induction Morning');
    // Call to action + Gift Aid badge
    expect(html).toContain('UK Gift Aid Eligible');
    expect(html).toContain('Fund a weekly food parcel');
    // Impact stats semantic <dl>/<dt>/<dd>
    expect(html).toContain('<dl class="ks-stats-list">');
    expect(html).toContain('<dt class="ks-stat-label">Households supported</dt>');
    expect(html).toContain('<dd class="ks-stat-value">1,420</dd>');
    // FAQ native <details>/<summary>
    expect(html).toContain('<details class="ks-faq-item">');
    expect(html).toContain('<summary>Do I need prior experience?</summary>');
    // Document list filtered to Safeguarding + PDF size badge
    expect(html).toContain('Safeguarding Policy 2026');
    expect(html).toContain('PDF, 420 KB');
    expect(html).not.toContain('Annual Report 2025');
    // Contact panel hydrated from org_profile
    expect(html).toContain('12 Leith Walk, Edinburgh, EH6 5AE');
    expect(html).toContain('safeguarding@forthpantry.org.uk');
    // WebPage + BreadcrumbList JSON-LD
    expect(html).toContain('"@type":"WebPage"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    // Zero inline style attributes
    expect(html).not.toMatch(/\sstyle="/i);

    // Localized /gd/volunteer
    const gdRes = await app.request('https://www.forthpantry.org.uk/gd/volunteer', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(gdRes.status).toBe(200);
    const gdHtml = await gdRes.text();
    expect(gdHtml).toContain('lang="gd"');
    expect(gdHtml).toContain('<h1>Saor-thoileachas</h1>');
  });

  it('uses native CSP-safe <progress> with zero inline style= on HomePage appeals', async () => {
    const { app } = makeTestApp();
    const res = await app.request('https://www.forthpantry.org.uk/', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<progress class="ks-progress" value="65" max="100"');
    expect(html).not.toMatch(/\sstyle="/i);
  });

  it('rejects reserved page slugs and serves 200 HTML landing page on control-plane GET /', async () => {
    expect(isReservedPageSlug('_admin')).toBe(true);
    expect(isReservedPageSlug('auth')).toBe(true);
    expect(isReservedPageSlug('api')).toBe(true);
    expect(isReservedPageSlug('healthz')).toBe(true);
    expect(isReservedPageSlug('readyz')).toBe(true);
    expect(isReservedPageSlug('robots.txt')).toBe(true);
    expect(isReservedPageSlug('sitemap.xml')).toBe(true);
    expect(isReservedPageSlug('rss.xml')).toBe(true);
    expect(isReservedPageSlug('foo/bar')).toBe(true);
    expect(isReservedPageSlug('../secret')).toBe(true);
    expect(isReservedPageSlug('volunteer')).toBe(false);

    const { app } = makeTestApp();

    const cpRes = await app.request('https://sites.kistcms.org.uk/', {
      headers: { Host: 'sites.kistcms.org.uk' },
    });
    expect(cpRes.status).toBe(200);
    expect(cpRes.headers.get('content-type')).toContain('text/html');
    const cpHtml = await cpRes.text();
    expect(cpHtml).toContain('Kist Sites');
    expect(cpHtml).toContain('/auth/login');

    const reservedRes = await app.request('https://www.forthpantry.org.uk/_admin', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(reservedRes.status).toBe(404);
  });

  it('includes page slugs in sitemap.xml and plans webhook purge URLs for page entries', async () => {
    const { app, record } = makeTestApp();

    const sitemapRes = await app.request('https://www.forthpantry.org.uk/sitemap.xml', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(sitemapRes.status).toBe(200);
    const xml = await sitemapRes.text();
    expect(xml).toContain('https://www.forthpantry.org.uk/volunteer');
    expect(xml).toContain('https://www.forthpantry.org.uk/gd/volunteer');

    const purgeUrls = planPurgeUrls({
      record,
      subdomainSuffix: 'kistsites.org.uk',
      payload: {
        id: 'deliv-1',
        event: 'entry.published',
        timestamp: '2026-06-01T12:00:00Z',
        space: { id: 'sp-1', slug: 'forth-community-pantry' },
        data: { contentTypeApiId: 'page', slug: 'volunteer' },
      },
    });
    expect(purgeUrls).toContain('https://forth-pantry.kistsites.org.uk/volunteer');
    expect(purgeUrls).toContain('https://forth-pantry.kistsites.org.uk/gd/volunteer');
    expect(purgeUrls).toContain('https://www.forthpantry.org.uk/volunteer');
    expect(purgeUrls).toContain('https://www.forthpantry.org.uk/gd/volunteer');
  });
});

describe('Theme registry, contrast fallback, and extended SiteThemeConfig', () => {
  it('lists cairn, civic, and beacon themes and falls back invalid colours to accessible defaults', () => {
    const themes = listThemes();
    expect(themes.map((t) => t.id)).toEqual(['cairn', 'civic', 'beacon']);
    expect(getThemeDefinition('civic').wcagTarget).toBe('AAA');
    expect(resolveTheme('unknown-theme').id).toBe('cairn');

    const civicTokens = resolveThemeTokens({
      ...DEFAULT_THEME_CONFIG,
      themeId: 'civic',
      primaryColor: '#FFFF00', // fails contrast on #FFFFFF
      accentColor: '#EEEEEE', // fails contrast on #FFFFFF
    });
    expect(civicTokens.primary).toBe('#003078');
    expect(civicTokens.accent).toBe('#005A30');

    const beaconTokens = resolveThemeTokens({
      ...DEFAULT_THEME_CONFIG,
      themeId: 'beacon',
      primaryColor: '#FFFFFF', // fails contrast on #FFFFFF
      accentColor: '#F5F5F5', // fails contrast on #FFFFFF
    });
    expect(beaconTokens.primary).toBe('#0F4C81');
    expect(beaconTokens.accent).toBe('#B91C1C');
  });

  it('renders custom themeId, headerWordmark, localized navItems (filtering unsafe URLs), and footerNote', async () => {
    const { app } = makeTestApp({
      themeId: 'beacon',
      headerWordmark: 'Forth Pantry Hub',
      footerNote: 'Community-led since 2018 in Leith.',
      showGiftAidBadge: true,
      navItems: [
        { id: 'home', href: '/', labels: { 'en-GB': 'Start', gd: 'Dachaigh' }, visible: true },
        { id: 'vol', href: '/volunteer', labels: { 'en-GB': 'Volunteer', gd: 'Saor-thoileachas' }, visible: true },
        { id: 'hidden', href: '/team', labels: { 'en-GB': 'Hidden Team' }, visible: false },
        { id: 'xss', href: 'javascript:alert(1)', labels: { 'en-GB': 'Evil Link' }, visible: true },
      ],
    });

    const res = await app.request('https://www.forthpantry.org.uk/', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-theme="beacon"');
    expect(html).toContain('Forth Pantry Hub');
    expect(html).toContain('Community-led since 2018 in Leith.');
    expect(html).toContain('>Start</a>');
    expect(html).toContain('>Volunteer</a>');
    expect(html).not.toContain('Hidden Team');
    expect(html).not.toContain('Evil Link');
    expect(html).not.toContain('javascript:alert');

    const gdRes = await app.request('https://www.forthpantry.org.uk/gd', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    const gdHtml = await gdRes.text();
    expect(gdHtml).toContain('>Dachaigh</a>');
    expect(gdHtml).toContain('>Saor-thoileachas</a>');
  });
});

describe('Security & edge-case regressions (M2 Iteration 2)', () => {
  it('rejects path-traversal and invalid characters in HeroBlockSchema.imageAssetId and guards renderer', () => {
    for (const badId of ['..', '.', '../secret?x=1', 'a/b', 'a\\b', 'id with spaces']) {
      const result = PageSectionSchema.safeParse({
        type: 'hero',
        heading: 'Hero',
        imageAssetId: badId,
        imageAlt: 'Valid alt text',
      });
      expect(result.success, `expected invalid imageAssetId: ${badId}`).toBe(false);
    }

    const html = String(
      PageBlocksRenderer({
        sections: [
          {
            type: 'hero',
            heading: 'Hero',
            imageAssetId: '../secret?x=1',
            imageAlt: 'Alt text',
          },
        ],
        data: { org: null, locale: 'en-GB', defaultLocale: 'en-GB' },
      }),
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('/_media/');
  });

  it('rejects leading and trailing control characters in isSafeBlockUrl before trimming', () => {
    const controlUrls = [
      '\r\nhttps://example.org',
      'https://example.org\r\n',
      '\thttps://example.org',
      '\0https://example.org',
      'https://example.org\n',
    ];
    for (const url of controlUrls) {
      expect(isSafeBlockUrl(url), `expected unsafe control-char URL: ${JSON.stringify(url)}`).toBe(
        false,
      );
    }
  });

  it('drops javascript: URLs in HomePage, EventDetailPage, and AppealDetailPage', () => {
    const homeHtml = String(
      HomePage({
        org: { name: 'Forth Pantry', donateUrl: 'javascript:alert(1)' },
        services: [],
        events: [],
        news: [],
        appeals: [],
        locale: 'en-GB',
        defaultLocale: 'en-GB',
      }),
    );
    expect(homeHtml).not.toContain('javascript:');
    expect(homeHtml).toContain('Get in touch');

    const eventHtml = String(
      EventDetailPage({
        event: {
          sys: {
            id: 'evt-xss',
            contentType: 'event',
            slug: 'evt-xss',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Community Event',
            slug: 'evt-xss',
            bookingUrl: 'javascript:alert(1)',
          },
        },
      }),
    );
    expect(eventHtml).not.toContain('javascript:');
    expect(eventHtml).not.toContain('Book a place');

    const appealHtml = String(
      AppealDetailPage({
        appeal: {
          sys: {
            id: 'app-xss',
            contentType: 'fundraising_appeal',
            slug: 'app-xss',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Appeal',
            slug: 'app-xss',
            donateUrl: 'javascript:alert(1)',
          },
        },
        org: { name: 'Forth Pantry', donateUrl: 'javascript:alert(2)' },
      }),
    );
    expect(appealHtml).not.toContain('javascript:');
    expect(appealHtml).not.toContain('Donate to this appeal');
  });

  it('excludes reserved and unsafe page slugs from planPurgeUrls and /sitemap.xml', async () => {
    const unsafeSlugs = ['auth', 'api', 'healthz', 'foo/bar', 'foo\\bar'];
    const extraPages: KistEntry<PageFields>[] = unsafeSlugs.map((slug, idx) => ({
      sys: {
        id: `pg-bad-${idx}`,
        contentType: 'page',
        slug,
        status: 'published',
        version: 1,
        locale: 'en-GB',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        publishedAt: '2026-01-01T00:00:00Z',
      },
      fields: {
        title: `Bad ${slug}`,
        slug,
        sections: [],
      },
    }));

    const { app, record } = makeTestApp(undefined, extraPages);

    for (const slug of unsafeSlugs) {
      const purgeUrls = planPurgeUrls({
        record,
        subdomainSuffix: 'kistsites.org.uk',
        payload: {
          id: `deliv-${slug}`,
          event: 'entry.published',
          timestamp: '2026-06-01T12:00:00Z',
          space: { id: 'sp-1', slug: 'forth-community-pantry' },
          data: { contentTypeApiId: 'page', slug },
        },
      });
      for (const u of purgeUrls) {
        expect(u, `unexpected purge URL for reserved/unsafe slug ${slug}: ${u}`).not.toContain(
          `/${slug}`,
        );
      }
    }

    const sitemapRes = await app.request('https://www.forthpantry.org.uk/sitemap.xml', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(sitemapRes.status).toBe(200);
    const xml = await sitemapRes.text();
    expect(xml).toContain('https://www.forthpantry.org.uk/volunteer');
    for (const slug of unsafeSlugs) {
      expect(xml).not.toContain(`/${slug}</loc>`);
    }
  });

  it('falls back cleanly in resolveThemeTokens when primaryColor is undefined/null and trims valid hex', () => {
    const undefTokens = resolveThemeTokens({
      ...DEFAULT_THEME_CONFIG,
      themeId: 'cairn',
      primaryColor: undefined as unknown as string,
      accentColor: null as unknown as string,
    });
    expect(undefTokens.primary).toBe('#1E4D3B');
    expect(undefTokens.accent).toBe('#8C3B2B');

    const trimmedTokens = resolveThemeTokens({
      ...DEFAULT_THEME_CONFIG,
      themeId: 'cairn',
      primaryColor: '  #1E4D3B  ',
      accentColor: '  #8C3B2B  ',
    });
    expect(trimmedTokens.primary).toBe('#1E4D3B');
    expect(trimmedTokens.accent).toBe('#8C3B2B');
  });

  it('returns 404 for control-plane GET /gd/ and GET /cy/ while preserving tenant 301', async () => {
    const { app } = makeTestApp();

    const cpGd = await app.request('https://sites.kistcms.org.uk/gd/', {
      headers: { Host: 'sites.kistcms.org.uk' },
    });
    expect(cpGd.status).toBe(404);

    const cpCy = await app.request('https://sites.kistcms.org.uk/cy/', {
      headers: { Host: 'sites.kistcms.org.uk' },
    });
    expect(cpCy.status).toBe(404);

    const tenantGd = await app.request('https://www.forthpantry.org.uk/gd/', {
      headers: { Host: 'www.forthpantry.org.uk' },
    });
    expect(tenantGd.status).toBe(301);
    expect(tenantGd.headers.get('location')).toBe('/gd');
  });
});
