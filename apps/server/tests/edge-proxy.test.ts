import { describe, expect, it, vi } from 'vitest';
import { handleRequest } from '../../../deploy/cloudflare-worker/src/index.js';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import {
  createInMemoryAuthStore,
  type ResolvedSiteRecord,
  type SiteStore,
} from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG, type CustomDomainRow, type SiteRow } from '../src/db/schema.js';
import type { ContentClientFactory, KistSiteContentClient } from '../src/kist/blueprinted.js';
import { EDGE_PROXY_SECRET_HEADER } from '../src/middleware/host.js';
import { RESERVED_SUBDOMAINS } from '../src/routes/provision.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const PROVISION_SECRET = 'prov_secret_edge_proxy_test_1234567890abcdef';
const EDGE_SECRET = 'edge_secret_cloudflare_worker_test_1234567890abcdef';
const CONTROL_HOST = 'sites.kistcms.uk';
const SUBDOMAIN_SUFFIX = 'kistcms.uk';
const CUSTOM_HOST = 'www.forthpantry.org.uk';

function makeFixture() {
  const cipher = createSecretCipher(KEK);
  const site: SiteRow = {
    id: '22222222-2222-2222-2222-222222222222',
    subdomain: 'forth-pantry',
    kistBaseUrl: 'https://kistcms.uk',
    kistSpaceSlug: 'forth-community-pantry',
    kistDeliveryKeyEnc: cipher.encrypt('DELIVERY_KEY'),
    kistPreviewKeyEnc: cipher.encrypt('PREVIEW_KEY'),
    kistWebhookSecretEnc: cipher.encrypt('WEBHOOK_SECRET'),
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB'],
    themeConfig: { ...DEFAULT_THEME_CONFIG },
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const customDomain: CustomDomainRow = {
    id: '33333333-3333-3333-3333-333333333333',
    siteId: site.id,
    hostname: CUSTOM_HOST,
    isCanonical: true,
    cloudflareHostnameId: null,
    status: 'active',
    dcvTxtName: null,
    dcvTxtValue: null,
    lastError: null,
    lastCheckedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const record: ResolvedSiteRecord = {
    site,
    customDomains: [customDomain],
    canonicalHost: CUSTOM_HOST,
  };

  const store: SiteStore = {
    ping: async () => true,
    findById: async (id) => (id === site.id ? record : null),
    findBySubdomain: async (sub) => (sub === site.subdomain ? record : null),
    findByCustomDomain: async (host) => (host === CUSTOM_HOST ? record : null),
    findBySpaceSlug: async (slug) => (slug === site.kistSpaceSlug ? record : null),
    listSites: async () => [record],
    createSite: async () => record,
    updateSiteThemeConfig: async () => site,
    updateSiteKistKeys: async () => site,
    deleteSite: async () => true,
    listCustomDomains: async () => [customDomain],
    getCustomDomain: async () => customDomain,
    createCustomDomain: async () => customDomain,
    updateCustomDomain: async () => customDomain,
    setCanonicalCustomDomain: async () => customDomain,
    deleteCustomDomain: async () => true,
    recordWebhookDelivery: async () => 'recorded',
  };

  const contentClient: KistSiteContentClient = {
    getOrgProfile: async () => ({
      sys: { id: 'org-1', contentType: 'org_profile', createdAt: '', updatedAt: '' },
      fields: { name: 'Forth Community Pantry', tagline: 'Helping Edinburgh' },
    }),
    getServices: async () => [],
    getServiceBySlug: async () => null,
    getEvents: async () => [],
    getEventBySlug: async () => null,
    getNews: async () => [],
    getNewsBySlug: async () => null,
    getAppeals: async () => [],
    getAppealBySlug: async () => null,
    getTeam: async () => [],
    getPolicies: async () => [],
    getPages: async () => [],
    getPageBySlug: async () => null,
    getNavigation: async () => null,
    listAllSlugs: async () => ({ services: [], events: [], news: [], appeals: [], pages: [] }),
  };

  const createContentClient: ContentClientFactory = () => contentClient;

  const app = createApp({
    controlHost: CONTROL_HOST,
    subdomainSuffix: SUBDOMAIN_SUFFIX,
    previewSigningSecret: PREVIEW_SECRET,
    provisioningSecret: PROVISION_SECRET,
    edgeProxySecret: EDGE_SECRET,
    isProduction: true,
    store,
    authStore: createInMemoryAuthStore(),
    cipher,
    purger: createNoopPurger(),
    createContentClient,
  });

  return { app };
}

describe('EDGE_PROXY_SECRET host resolution in production', () => {
  it('ignores spoofed X-Forwarded-Host when X-Kist-Edge-Secret is missing', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://kist-sites-wde7ula5kq-nw.a.run.app/', {
      headers: {
        Host: 'kist-sites-wde7ula5kq-nw.a.run.app',
        'X-Forwarded-Host': 'forth-pantry.kistcms.uk',
      },
    });
    expect(res.status).toBe(404);
  });

  it('ignores spoofed X-Forwarded-Host when X-Kist-Edge-Secret is wrong', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://kist-sites-wde7ula5kq-nw.a.run.app/', {
      headers: {
        Host: 'kist-sites-wde7ula5kq-nw.a.run.app',
        'X-Forwarded-Host': 'forth-pantry.kistcms.uk',
        [EDGE_PROXY_SECRET_HEADER]: 'wrong_secret_value_that_does_not_match_123456',
      },
    });
    expect(res.status).toBe(404);
  });

  it('resolves tenant subdomain via X-Forwarded-Host when X-Kist-Edge-Secret matches', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://kist-sites-wde7ula5kq-nw.a.run.app/', {
      headers: {
        Host: 'kist-sites-wde7ula5kq-nw.a.run.app',
        'X-Forwarded-Host': 'forth-pantry.kistcms.uk',
        [EDGE_PROXY_SECRET_HEADER]: EDGE_SECRET,
      },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Forth Community Pantry');
  });

  it('resolves control plane via X-Forwarded-Host when X-Kist-Edge-Secret matches', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://kist-sites-wde7ula5kq-nw.a.run.app/', {
      headers: {
        Host: 'kist-sites-wde7ula5kq-nw.a.run.app',
        'X-Forwarded-Host': CONTROL_HOST,
        [EDGE_PROXY_SECRET_HEADER]: EDGE_SECRET,
      },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('Site not found');
    expect(html).toContain('kistcms.uk');
  });

  it('resolves custom domain tenant via X-Forwarded-Host when X-Kist-Edge-Secret matches', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://kist-sites-wde7ula5kq-nw.a.run.app/', {
      headers: {
        Host: 'kist-sites-wde7ula5kq-nw.a.run.app',
        'X-Forwarded-Host': CUSTOM_HOST,
        [EDGE_PROXY_SECRET_HEADER]: EDGE_SECRET,
      },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Forth Community Pantry');
  });

  it('still resolves direct Host header without X-Kist-Edge-Secret for zero-downtime cutover', async () => {
    const { app } = makeFixture();
    const res = await app.request('http://forth-pantry.kistcms.uk/', {
      headers: {
        Host: 'forth-pantry.kistcms.uk',
      },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Forth Community Pantry');
  });
});

describe('RESERVED_SUBDOMAINS for shared <slug>.kistcms.uk namespace', () => {
  it.each(['app', 'studio', 'docs', 'cdn', 'www', 'sites', 'cms'])(
    'rejects reserved subdomain "%s" with 400',
    async (subdomain) => {
      expect(RESERVED_SUBDOMAINS.has(subdomain)).toBe(true);
      const { app } = makeFixture();
      const res = await app.request(`http://${CONTROL_HOST}/api/v1/provision`, {
        method: 'POST',
        headers: {
          Host: CONTROL_HOST,
          Authorization: `Bearer ${PROVISION_SECRET}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          subdomain,
          kistBaseUrl: 'https://kistcms.uk',
          kistSpaceSlug: `space-${subdomain}`,
          deliveryKey: 'del_key',
          previewKey: 'pre_key',
          webhookSecret: 'wh_secret',
        }),
      });
      expect(res.status).toBe(400);
    },
  );
});

describe('Cloudflare Worker edge router (deploy/cloudflare-worker/src/index.ts)', () => {
  const workerEnv = {
    CMS_ORIGIN: 'https://cairn-cms-wde7ula5kq-nw.a.run.app',
    SITES_ORIGIN: 'https://kist-sites-wde7ula5kq-nw.a.run.app',
    CMS_APEX_HOST: 'kistcms.uk',
    CMS_WWW_HOST: 'www.kistcms.uk',
    EDGE_PROXY_SECRET: EDGE_SECRET,
  };

  it('redirects www.kistcms.uk to apex with 301 without calling upstream', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleRequest(
      new Request('https://www.kistcms.uk/studio?tab=1'),
      workerEnv,
      fetchMock,
    );
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://kistcms.uk/studio?tab=1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('routes apex CMS POST requests with Origin/Cookie/body and strips X-Kist-Edge-Secret', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{"ok":true}', { status: 200 }));
    const req = new Request('https://kistcms.uk/api/auth/login', {
      method: 'POST',
      headers: {
        Origin: 'https://kistcms.uk',
        Cookie: 'kist_session=abc123',
        'Content-Type': 'application/json',
        [EDGE_PROXY_SECRET_HEADER]: 'client-spoofed-secret',
      },
      body: JSON.stringify({ email: 'alex@bandtock.co.uk' }),
    });

    const res = await handleRequest(req, workerEnv, fetchMock);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [upstreamUrl, init] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe('https://cairn-cms-wde7ula5kq-nw.a.run.app/api/auth/login');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('manual');
    expect(init?.body).toBeTruthy();

    const headers = new Headers(init?.headers);
    expect(headers.get('host')).toBeNull();
    expect(headers.get('x-forwarded-host')).toBe('kistcms.uk');
    expect(headers.get('x-forwarded-proto')).toBe('https');
    expect(headers.get('origin')).toBe('https://kistcms.uk');
    expect(headers.get('cookie')).toBe('kist_session=abc123');
    expect(headers.get(EDGE_PROXY_SECRET_HEADER)).toBeNull();
  });

  it.each([
    ['https://sites.kistcms.uk/_admin', 'https://kist-sites-wde7ula5kq-nw.a.run.app/_admin', 'sites.kistcms.uk'],
    ['https://forth-pantry.kistcms.uk/services', 'https://kist-sites-wde7ula5kq-nw.a.run.app/services', 'forth-pantry.kistcms.uk'],
    ['https://www.forthpantry.org.uk/about', 'https://kist-sites-wde7ula5kq-nw.a.run.app/about', 'www.forthpantry.org.uk'],
  ])('routes %s to kist-sites with X-Forwarded-Host and X-Kist-Edge-Secret', async (inUrl, expectedUpstream, expectedHost) => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('ok', { status: 200 }));
    const res = await handleRequest(new Request(inUrl), workerEnv, fetchMock);
    expect(res.status).toBe(200);

    const [upstreamUrl, init] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(expectedUpstream);
    expect(init?.redirect).toBe('manual');
    expect(init?.body).toBeUndefined();

    const headers = new Headers(init?.headers);
    expect(headers.get('host')).toBeNull();
    expect(headers.get('x-forwarded-host')).toBe(expectedHost);
    expect(headers.get('x-forwarded-proto')).toBe('https');
    expect(headers.get(EDGE_PROXY_SECRET_HEADER)).toBe(EDGE_SECRET);
  });

  it('fails closed with 500 if EDGE_PROXY_SECRET is missing for non-CMS traffic', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleRequest(
      new Request('https://forth-pantry.kistcms.uk/'),
      {
        CMS_ORIGIN: workerEnv.CMS_ORIGIN,
        SITES_ORIGIN: workerEnv.SITES_ORIGIN,
      },
      fetchMock,
    );
    expect(res.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rewrites upstream Location header pointing at *.a.run.app and preserves Set-Cookie', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      const headers = new Headers({
        Location: 'https://kist-sites-wde7ula5kq-nw.a.run.app/_admin',
      });
      headers.append('Set-Cookie', 'kist_sites_session=xyz; Path=/; HttpOnly; Secure; SameSite=Lax');
      return new Response(null, { status: 302, headers });
    });

    const res = await handleRequest(
      new Request('https://sites.kistcms.uk/auth/login'),
      workerEnv,
      fetchMock,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://sites.kistcms.uk/_admin');
    expect(res.headers.get('set-cookie')).toContain('kist_sites_session=xyz');
  });
});
