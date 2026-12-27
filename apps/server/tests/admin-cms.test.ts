import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher, hashOpaqueToken } from '../src/crypto/secrets.js';
import {
  createInMemoryAuthStore,
  type ResolvedSiteRecord,
  type SiteStore,
} from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG } from '../src/db/schema.js';
import type { ContentClientFactory, SiteContentClient } from '../src/kist/blueprinted.js';
import { KIST_SITES_ACTOR_HEADER } from '../src/kist/cms-proxy.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const SSO_SECRET = 'sso-secret-0123456789abcdef0123456789abcdef';
const CONTROL_HOST = 'sites.kistcms.uk';

function makeFixture(opts: { role?: 'editor' | 'admin' | 'super_admin' } = {}) {
  const cipher = createSecretCipher(KEK);
  const authStore = createInMemoryAuthStore();
  const siteA: ResolvedSiteRecord = {
    site: {
      id: '11111111-1111-4111-8111-111111111111',
      subdomain: 'forth-pantry',
      kistBaseUrl: 'https://kistcms.uk',
      kistSpaceSlug: 'forth-pantry',
      kistDeliveryKeyEnc: cipher.encrypt('crn_live_a'),
      kistPreviewKeyEnc: cipher.encrypt('crn_prev_a'),
      kistWebhookSecretEnc: cipher.encrypt('whsec_a'),
      defaultLocale: 'en-GB',
      enabledLocales: ['en-GB', 'gd'],
      themeConfig: DEFAULT_THEME_CONFIG,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    customDomains: [],
    canonicalHost: 'forth-pantry.sites.kistcms.uk',
  };
  const siteB: ResolvedSiteRecord = {
    site: {
      ...siteA.site,
      id: '22222222-2222-4222-8222-222222222222',
      subdomain: 'other-charity',
      kistSpaceSlug: 'other-charity',
    },
    customDomains: [],
    canonicalHost: 'other-charity.sites.kistcms.uk',
  };

  const store = {
    ping: async () => true,
    findById: async (id: string) =>
      id === siteA.site.id ? siteA : id === siteB.site.id ? siteB : null,
    findBySubdomain: async (s: string) => (s === 'forth-pantry' ? siteA : null),
    findByCustomDomain: async () => null,
    findBySpaceSlug: async (s: string) => (s === 'forth-pantry' ? siteA : null),
    listSites: async () => [siteA, siteB],
    createSite: async () => siteA,
    updateSiteThemeConfig: async (_id: string, themeConfig: typeof DEFAULT_THEME_CONFIG) => ({
      ...siteA.site,
      themeConfig,
    }),
    updateSiteKistKeys: async () => siteA.site,
    deleteSite: async () => true,
    listCustomDomains: async () => [],
    getCustomDomain: async () => null,
    createCustomDomain: async () => {
      throw new Error('unused');
    },
    updateCustomDomain: async () => null,
    setCanonicalDomain: async () => null,
    deleteCustomDomain: async () => true,
    recordWebhookDelivery: async () => 'recorded' as const,
  } satisfies SiteStore;

  const mockContentFactory: ContentClientFactory = ({ preview }) => {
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
          tagline: preview ? 'Draft Tagline' : 'Live Tagline',
          logo: {
            sys: { id: 'asset-logo-1' },
            url: '/api/media/forth-pantry/asset-logo-1',
            altText: 'Pantry logo',
            mimeType: 'image/png',
            width: 120,
            height: 120,
          },
        },
      }),
      getServices: async () => [],
      getServiceBySlug: async (locale, slug) =>
        slug === 'community-food-hub'
          ? {
              sys: {
                id: 'svc-1',
                contentType: 'support_service',
                slug: 'community-food-hub',
                status: 'published',
                version: 1,
                locale,
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-01T00:00:00Z',
                publishedAt: '2026-01-01T00:00:00Z',
              },
              fields: {
                title: locale === 'gd' ? 'Ionad Bidhe Coimhearsnachd' : 'Community Food Hub',
                summary: 'Fresh groceries every Tuesday.',
              },
            }
          : null,
      getEvents: async () => [],
      getEventBySlug: async () => null,
      getNews: async () => [],
      getNewsBySlug: async () => null,
      getAppeals: async () => [],
      getAppealBySlug: async () => null,
      getTeam: async () => [],
      getPolicies: async () => [],
      getPages: async () => [],
      getPageBySlug: async (_locale, slug) =>
        slug === 'home' && preview
          ? {
              sys: {
                id: 'page-home',
                contentType: 'page',
                slug: 'home',
                status: 'draft',
                version: 1,
                locale: 'en-GB',
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-01T00:00:00Z',
                publishedAt: null,
              },
              fields: {
                title: 'Converted Home Draft',
                slug: 'home',
                sections: [{ type: 'hero', heading: 'Converted Draft Hero' }],
              },
            }
          : null,
    };
    return client;
  };

  const upstreamCalls: Array<{ url: string; method: string; actorHeader: string | null; body: string | null }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = new Headers(init?.headers);
    const bodyStr = typeof init?.body === 'string' ? init.body : null;
    upstreamCalls.push({
      url,
      method: init?.method ?? 'GET',
      actorHeader: headers.get(KIST_SITES_ACTOR_HEADER),
      body: bodyStr,
    });

    if (url.endsWith('/blueprints/install-all')) {
      return new Response(JSON.stringify({ installed: [], skipped: [], contentTypes: [] }), { status: 200 });
    }
    if (url.includes('/entries?contentType=page')) {
      return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 });
    }
    if (url.endsWith('/entries') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({ entry: { id: 'entry-home-1', slug: 'home', status: 'draft', fields: JSON.parse(bodyStr ?? '{}').fields } }),
        { status: 201 },
      );
    }
    if (url.endsWith('/entries/entry-home-1/publish')) {
      return new Response(
        JSON.stringify({ entry: { id: 'entry-home-1', slug: 'home', status: 'published' } }),
        { status: 200 },
      );
    }
    if (url.endsWith('/assets')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'asset-logo-1',
              filename: 'logo.png',
              mimeType: 'image/png',
              url: '/api/media/forth-pantry/asset-logo-1',
            },
          ],
          total: 1,
        }),
        { status: 200 },
      );
    }
    if (url.includes('/api/media/forth-pantry/asset-logo-1')) {
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }
    if (url.endsWith('/content-types')) {
      return new Response(JSON.stringify({ items: [{ apiId: 'org_profile', name: 'Org' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;

  const app = createApp({
    controlHost: CONTROL_HOST,
    subdomainSuffix: 'sites.kistcms.uk',
    previewSigningSecret: PREVIEW_SECRET,
    ssoSecret: SSO_SECRET,
    isProduction: false,
    store,
    authStore,
    cipher,
    purger: createNoopPurger(),
    createContentClient: mockContentFactory,
    fetchImpl: fetchMock,
  });

  async function mintSession(role: 'editor' | 'admin' | 'super_admin' = opts.role ?? 'editor') {
    const raw = `tok-${role}-${Math.random()}`;
    await authStore.createAdminSession({
      tokenHash: hashOpaqueToken(raw),
      siteId: siteA.site.id,
      userId: '33333333-3333-4333-8333-333333333333',
      email: `${role}@forthpantry.org.uk`,
      role,
      expiresAt: new Date(Date.now() + 3600_000),
    });
    return `__kist_admin_session=${raw}`;
  }

  return { app, siteA, siteB, upstreamCalls, mintSession };
}

describe('All-in-One Editor CMS proxy, RBAC & convert-homepage', () => {
  it('allows editor on /cms/* and /preview/*, blocks editor on /theme and /domains with 403', async () => {
    const { app, siteA, mintSession, upstreamCalls } = makeFixture();
    const cookie = await mintSession('editor');

    const schemaRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/cms/schema`, {
      headers: { Host: CONTROL_HOST, Cookie: cookie },
    });
    expect(schemaRes.status).toBe(200);
    expect(upstreamCalls[0]?.actorHeader).toBeTruthy();

    const themeRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/theme`, {
      method: 'PUT',
      headers: { Host: CONTROL_HOST, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...DEFAULT_THEME_CONFIG }),
    });
    expect(themeRes.status).toBe(403);

    const domRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/domains`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostname: 'www.forthpantry.org.uk' }),
    });
    expect(domRes.status).toBe(403);
  });

  it('rejects cross-tenant /cms/* access with 403 and invalid page builder blocks with 422', async () => {
    const { app, siteA, siteB, mintSession } = makeFixture();
    const cookie = await mintSession('admin');

    const crossRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteB.site.id}/cms/schema`, {
      headers: { Host: CONTROL_HOST, Cookie: cookie },
    });
    expect(crossRes.status).toBe(403);

    const badPageRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/cms/entries`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contentType: 'page',
        fields: {
          title: { 'en-GB': 'Unsafe' },
          slug: 'unsafe',
          sections: {
            'en-GB': [{ type: 'hero', heading: 'Hi', ctaLabel: 'Bad', ctaUrl: 'javascript:alert(1)' }],
          },
        },
      }),
    });
    expect(badPageRes.status).toBe(422);
  });

  it('converts default charity homepage to an editable published page with slug "home"', async () => {
    const { app, siteA, mintSession, upstreamCalls } = makeFixture();
    const cookie = await mintSession('editor');

    const res = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/cms/convert-homepage`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, Cookie: cookie },
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { created: boolean; entry: { slug: string; status: string } };
    expect(json.created).toBe(true);
    expect(json.entry.slug).toBe('home');
    expect(json.entry.status).toBe('published');
    expect(upstreamCalls.some((c) => c.url.endsWith('/blueprints/install-all'))).toBe(true);
    expect(upstreamCalls.some((c) => c.url.endsWith('/entries') && c.method === 'POST')).toBe(true);
    expect(upstreamCalls.some((c) => c.url.endsWith('/entries/entry-home-1/publish'))).toBe(true);
  });

  it('renders draft converted homepage inside /_admin/preview/:siteId?mode=draft and published fallback in mode=published', async () => {
    const { app, siteA, mintSession } = makeFixture();
    const cookie = await mintSession('editor');

    const draftRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}?path=/&mode=draft`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(draftRes.status).toBe(200);
    expect(await draftRes.text()).toContain('Converted Draft Hero');

    const pubRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}?path=/&mode=published`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(pubRes.status).toBe(200);
    expect(await pubRes.text()).toContain('Live Tagline');
  });

  it('rewrites asset and preview media URLs through /_admin/preview/:siteId/_media/:assetId with tenant isolation', async () => {
    const { app, siteA, siteB, mintSession } = makeFixture();
    const cookie = await mintSession('editor');

    // Asset listing rewrites relative Kist CMS URL to same-origin authenticated proxy
    const assetsRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${siteA.site.id}/cms/assets`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(assetsRes.status).toBe(200);
    const assetsJson = (await assetsRes.json()) as { items: Array<{ url: string }> };
    expect(assetsJson.items[0]?.url).toBe(`/_admin/preview/${siteA.site.id}/_media/asset-logo-1`);

    // Preview HTML rewrites /_media/ image src to /_admin/preview/:siteId/_media/
    const previewRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}?path=/&mode=published`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(previewRes.status).toBe(200);
    const html = await previewRes.text();
    expect(html).toContain(`src="/_admin/preview/${siteA.site.id}/_media/asset-logo-1?w=240`);

    // Authenticated proxy serves PNG bytes with sandbox CSP
    const mediaRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}/_media/asset-logo-1`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toBe('image/png');
    expect(mediaRes.headers.get('content-security-policy')).toContain("sandbox; default-src 'none'");

    // Cross-tenant media proxy access rejected with 403
    const crossRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteB.site.id}/_media/asset-logo-1`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(crossRes.status).toBe(403);
  });

  it('renders detail routes, switches locale from /gd/ prefix, and injects nonce-signed preview bridge with edit=1', async () => {
    const { app, siteA, mintSession } = makeFixture();
    const cookie = await mintSession('editor');

    const svcRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}?path=/services/community-food-hub`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(svcRes.status).toBe(200);
    const svcHtml = await svcRes.text();
    expect(svcHtml).toContain('Community Food Hub');
    expect(svcHtml).toContain('kist-preview:navigate');
    expect(svcHtml).toContain('"initialEditMode":false');

    const gdRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteA.site.id}?path=/gd/services/community-food-hub&edit=1`,
      { headers: { Host: CONTROL_HOST, Cookie: cookie } },
    );
    expect(gdRes.status).toBe(200);
    const gdHtml = await gdRes.text();
    expect(gdHtml).toContain('Ionad Bidhe Coimhearsnachd');
    expect(gdHtml).toContain('"initialEditMode":true');
    expect(gdHtml).toContain('kist-preview-hover-badge');
  });
});


