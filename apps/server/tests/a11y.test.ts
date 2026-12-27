import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG } from '../src/db/schema.js';
import type { ContentClientFactory, SiteContentClient } from '../src/kist/blueprinted.js';
import { contrastRatio } from '../src/themes/contrast.js';
import { listThemes, type ThemeId } from '../src/themes/registry.js';
import { resolveThemeTokens } from '../src/themes/tokens.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const ADVERSARIAL_RICH_TEXT = {
  type: 'doc' as const,
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Adversarial H1' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Body paragraph with clear contrast.' }] },
    { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Skipped to H4' }] },
    {
      type: 'blockquote',
      content: [
        { type: 'heading', attrs: { level: 6 }, content: [{ type: 'text', text: 'Nested H6' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Quoted note for screen readers.' }] },
      ],
    },
  ],
};

function makeThemeApp(themeId: ThemeId) {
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
        themeId,
        primaryColor:
          themeId === 'civic' ? '#003078' : themeId === 'beacon' ? '#0F4C81' : '#1E4D3B',
        accentColor:
          themeId === 'civic' ? '#005A30' : themeId === 'beacon' ? '#B91C1C' : '#8C3B2B',
      },
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    customDomains: [],
    canonicalHost: 'forth-pantry.kistsites.org.uk',
  };

  const store: SiteStore = {
    ping: async () => true,
    findById: async (id) => (id === record.site.id ? record : null),
    findBySubdomain: async (sub) => (sub === 'forth-pantry' ? record : null),
    findByCustomDomain: async () => null,
    findBySpaceSlug: async () => record,
    listSites: async () => [record],
    createSite: async () => record,
    updateSiteThemeConfig: async () => record.site,
    updateSiteKistKeys: async () => record.site,
    deleteSite: async () => true,
    listCustomDomains: async () => [],
    getCustomDomain: async () => null,
    createCustomDomain: async () => {
      throw new Error('not used');
    },
    updateCustomDomain: async () => null,
    setCanonicalCustomDomain: async () => null,
    deleteCustomDomain: async () => false,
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
          name: 'Forth Community Pantry',
          tagline: 'Dignified community food support in Leith',
          about: ADVERSARIAL_RICH_TEXT,
          safeguardingPolicySummary: ADVERSARIAL_RICH_TEXT,
          charityNumber: 'SC049812',
          regulator: 'oscr',
          giftAidEnabled: true,
          giftAidDeclaration: 'Boost your donation by 25p of Gift Aid for every £1 you donate.',
          address: '12 Leith Walk, Edinburgh',
          postcode: 'EH6 5AE',
          phone: '0131 555 0199',
          email: 'hello@forthpantry.org.uk',
          safeguardingLeadName: 'Mairi MacLeod',
          safeguardingContactEmail: 'safeguarding@forthpantry.org.uk',
          donateUrl: 'https://donate.example.org/forth',
        },
      }),
      getServices: async () => [
        {
          sys: {
            id: 'srv-1',
            contentType: 'support_service',
            slug: 'weekly-pantry',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Weekly Community Pantry',
            slug: 'weekly-pantry',
            serviceType: 'Food Support',
            summary: 'Fresh produce and store-cupboard essentials every Wednesday.',
            openingHours: 'Wednesdays 10:00–14:00',
            location: 'Leith Hub',
            details: ADVERSARIAL_RICH_TEXT,
          },
        },
      ],
      getServiceBySlug: async () => null,
      getEvents: async () => [
        {
          sys: {
            id: 'evt-1',
            contentType: 'event',
            slug: 'harvest-supper',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Harvest Supper',
            slug: 'harvest-supper',
            summary: 'Community meal celebrating local growers.',
            startDate: '2026-10-15T18:00:00Z',
            venueName: 'Leith Community Centre',
          },
        },
      ],
      getEventBySlug: async () => null,
      getNews: async () => [
        {
          sys: {
            id: 'news-1',
            contentType: 'news_story',
            slug: 'new-fridge',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'New Community Fridge Opens',
            slug: 'new-fridge',
            excerpt: 'Reducing food waste in North Edinburgh.',
            publishDate: '2026-03-01T09:00:00Z',
          },
        },
      ],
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
            summary: 'Emergency pantry parcels and fuel support.',
            targetAmountGbp: 10000,
            raisedAmountGbp: 7200,
            isUrgent: true,
            giftAidEligible: true,
          },
        },
      ],
      getAppealBySlug: async () => null,
      getTeam: async () => [
        {
          sys: {
            id: 'tm-1',
            contentType: 'team_member',
            slug: 'mairi-macleod',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            fullName: 'Mairi MacLeod',
            slug: 'mairi-macleod',
            roleTitle: 'Chair of Trustees',
            bio: ADVERSARIAL_RICH_TEXT,
          },
        },
      ],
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
            summary: 'Annual safeguarding framework.',
            effectiveDate: '2026-01-15T00:00:00Z',
            documentFile: {
              sys: {
                id: 'asset-pdf-1',
                filename: 'safeguarding-2026.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 430080,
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
      ],
      getPages: async () => [],
      getPageBySlug: async (_locale, slug) => {
        if (slug !== 'volunteer') return null;
        return {
          sys: {
            id: 'pg-1',
            contentType: 'page',
            slug: 'volunteer',
            status: 'published',
            version: 1,
            locale: 'en-GB',
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
            publishedAt: '2026-01-01T00:00:00Z',
          },
          fields: {
            title: 'Volunteer With Us',
            slug: 'volunteer',
            summary: 'Join our welcoming community volunteer team in Leith.',
            sections: [
              {
                type: 'hero',
                heading: 'Make a local difference',
                intro: 'Support weekly food sessions with our friendly team.',
                ctaLabel: 'Contact coordinator',
                ctaUrl: '/contact',
                imageAssetId: 'asset-hero-1',
                imageAlt: 'Volunteers unpacking fresh vegetables at Leith community hub',
              },
              {
                type: 'rich_text',
                heading: 'What to expect',
                body: ADVERSARIAL_RICH_TEXT,
              },
              {
                type: 'blueprint_feed',
                heading: 'Upcoming Events',
                contentType: 'event',
                limit: 3,
              },
              {
                type: 'call_to_action',
                heading: 'Support our pantry',
                body: 'Every donation helps stock fresh fruit and vegetables.',
                variant: 'donate',
                ctaLabel: 'Donate today',
                ctaUrl: 'https://donate.example.org/forth',
                showGiftAidBadge: true,
              },
              {
                type: 'impact_stats',
                heading: 'Impact in numbers',
                items: [
                  { value: '1,420', label: 'Households supported', context: 'In 2025' },
                  { value: '48', label: 'Active volunteers', context: 'Across Leith' },
                ],
              },
              {
                type: 'faq_accordion',
                heading: 'Volunteer FAQs',
                items: [
                  {
                    question: 'Is training provided?',
                    answer: 'Yes, full food hygiene and safeguarding induction is included.',
                  },
                ],
              },
              {
                type: 'document_list',
                heading: 'Key policies',
                category: 'Safeguarding',
                limit: 5,
              },
              {
                type: 'contact_panel',
                heading: 'Get in touch',
                intro: 'We welcome enquiries by phone or email.',
              },
            ],
          },
        };
      },
    };
    return client;
  };

  return createApp({
    controlHost: 'sites.kistcms.org.uk',
    subdomainSuffix: 'kistsites.org.uk',
    previewSigningSecret: PREVIEW_SECRET,
    isProduction: false,
    store,
    cipher,
    purger: createNoopPurger(),
    createContentClient: factory,
  });
}

async function runAxeWcag21AA(html: string) {
  const dom = new JSDOM(html, {
    url: 'https://forth-pantry.kistsites.org.uk/',
    runScripts: 'outside-only',
  });
  try {
    dom.window.eval(axe.source);
    const results = await (
      dom.window as unknown as { axe: typeof axe }
    ).axe.run(dom.window.document.documentElement, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
    });
    return results;
  } finally {
    dom.window.close();
  }
}

describe('Automated WCAG 2.1 AA accessibility suite (axe-core + jsdom)', () => {
  const themeIds: ThemeId[] = ['cairn', 'civic', 'beacon'];
  const routesToAudit = [
    '/',
    '/services',
    '/events',
    '/news',
    '/appeals',
    '/team',
    '/policies',
    '/about',
    '/contact',
    '/accessibility',
    '/privacy',
    '/volunteer',
  ];

  for (const themeId of themeIds) {
    it(`produces 0 axe-core WCAG 2.1 AA violations across all pages for "${themeId}" theme`, async () => {
      const app = makeThemeApp(themeId);

      for (const route of routesToAudit) {
        const res = await app.request(`https://forth-pantry.kistsites.org.uk${route}`, {
          headers: { Host: 'forth-pantry.kistsites.org.uk' },
        });
        expect(res.status, `${themeId} ${route} status`).toBe(200);
        const html = await res.text();
        expect(html).toContain(`data-theme="${themeId}"`);
        expect(html).not.toMatch(/\sstyle="/i);

        const results = await runAxeWcag21AA(html);
        const summary = results.violations.map(
          (v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`,
        );
        expect(
          results.violations,
          `WCAG 2.1 AA violations on ${themeId} ${route}:\n${summary.join('\n')}`,
        ).toEqual([]);
      }
    }, 30_000);
  }

  it('verifies mathematical WCAG contrast ratios across all 3 themes (AA >= 4.5:1; Civic AAA >= 7.0:1)', () => {
    for (const theme of listThemes()) {
      const tokens = resolveThemeTokens({
        ...DEFAULT_THEME_CONFIG,
        themeId: theme.id,
        primaryColor: theme.preset.defaultPrimary,
        accentColor: theme.preset.defaultAccent,
      });

      const minRatio = theme.id === 'civic' ? 7.0 : 4.5;

      expect(contrastRatio(tokens.ink, tokens.surface)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.ink, tokens.surfaceAlt)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.inkMuted, tokens.surface)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.inkMuted, tokens.surfaceAlt)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.primary, tokens.surface)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.primaryInk, tokens.primary)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.accent, tokens.surface)).toBeGreaterThanOrEqual(minRatio);
      expect(contrastRatio(tokens.accentInk, tokens.accent)).toBeGreaterThanOrEqual(minRatio);
    }
  });
});
