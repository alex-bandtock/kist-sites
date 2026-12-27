import crypto from 'node:crypto';
import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { normalizeRichTextHeadings, renderNormalizedRichText } from '../src/blocks/headings.js';
import { PageBlocksRenderer } from '../src/blocks/renderer.tsx';
import type { CachePurger } from '../src/cache/purger.js';
import { createNoopPurger } from '../src/cache/purger.js';
import {
  createSecretCipher,
  signPreviewToken,
} from '../src/crypto/secrets.js';
import {
  createInMemoryAuthStore,
  type ResolvedSiteRecord,
  type SiteStore,
} from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG, type SiteRow } from '../src/db/schema.js';
import type { ContentClientFactory, KistSiteContentClient } from '../src/kist/blueprinted.js';
import {
  isReservedPageSlug,
  isSafeKistBaseUrl,
  planPurgeUrls,
  type KistWebhookPayload,
} from '../src/kist/urls.js';
import type { EmailSender, MagicLinkEmailPayload } from '../src/routes/auth.js';
import { SiteLayout } from '../src/themes/SiteLayout.tsx';
import { ContactPage, HomePage, ServiceDetailPage } from '../src/themes/cairn/pages.tsx';
import { resolveThemeTokens, validateBrandColorForTheme } from '../src/themes/tokens.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const PROVISION_SECRET = 'prov_secret_tier5_hardening_test_1234567890';
const CONTROL_HOST = 'sites.kistcms.org.uk';
const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';
const WEBHOOK_SECRET = 'whsec_tier5_hardening_secret';

function makeFixture(opts?: {
  isProduction?: boolean;
  trustForwardedHost?: boolean;
  trustCloudflareHeader?: boolean;
  isAuthorizedMagicLinkEmail?: (params: {
    email: string;
    siteId: string;
    spaceSlug: string;
  }) => Promise<boolean> | boolean;
  fetchImpl?: typeof fetch;
  contentClient?: Partial<KistSiteContentClient>;
  rateLimit?: Parameters<typeof createApp>[0]['rateLimit'];
  bypassAdminAuth?: boolean;
}) {
  const cipher = createSecretCipher(KEK);
  const site: SiteRow = {
    id: '11111111-1111-1111-1111-111111111111',
    subdomain: 'forth-pantry',
    kistBaseUrl: 'https://cms.kistcms.org.uk',
    kistSpaceSlug: 'forth-community-pantry',
    kistDeliveryKeyEnc: cipher.encrypt('DELIVERY_SECRET_SITE_A'),
    kistPreviewKeyEnc: cipher.encrypt('PREVIEW_SECRET_SITE_A'),
    kistWebhookSecretEnc: cipher.encrypt(WEBHOOK_SECRET),
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB', 'gd', 'cy'],
    themeConfig: { ...DEFAULT_THEME_CONFIG },
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let currentSite: SiteRow = site;
  const seenDeliveries = new Set<string>();
  const purgedBatches: string[][] = [];
  const sentEmails: MagicLinkEmailPayload[] = [];

  const getRecord = (): ResolvedSiteRecord => ({
    site: currentSite,
    customDomains: [],
    canonicalHost: `${currentSite.subdomain}.${SUBDOMAIN_SUFFIX}`,
  });

  const store: SiteStore = {
    ping: async () => true,
    findById: async (id) => (id === currentSite.id ? getRecord() : null),
    findBySubdomain: async (sub) => (sub === currentSite.subdomain ? getRecord() : null),
    findByCustomDomain: async () => null,
    findBySpaceSlug: async (slug) => (slug === currentSite.kistSpaceSlug ? getRecord() : null),
    listSites: async () => [getRecord()],
    createSite: async (input) => {
      currentSite = {
        ...currentSite,
        subdomain: input.subdomain,
        kistBaseUrl: input.kistBaseUrl,
        kistSpaceSlug: input.kistSpaceSlug,
        kistDeliveryKeyEnc: input.kistDeliveryKeyEnc,
        kistPreviewKeyEnc: input.kistPreviewKeyEnc,
        kistWebhookSecretEnc: input.kistWebhookSecretEnc,
      };
      return getRecord();
    },
    updateSiteThemeConfig: async (id, cfg) => {
      if (id !== currentSite.id) return null;
      currentSite = { ...currentSite, themeConfig: cfg };
      return currentSite;
    },
    updateSiteKistKeys: async (id, keys) => {
      if (id !== currentSite.id) return null;
      currentSite = {
        ...currentSite,
        ...(keys.kistBaseUrl ? { kistBaseUrl: keys.kistBaseUrl } : {}),
        ...(keys.kistDeliveryKeyEnc ? { kistDeliveryKeyEnc: keys.kistDeliveryKeyEnc } : {}),
        ...(keys.kistPreviewKeyEnc ? { kistPreviewKeyEnc: keys.kistPreviewKeyEnc } : {}),
        ...(keys.kistWebhookSecretEnc ? { kistWebhookSecretEnc: keys.kistWebhookSecretEnc } : {}),
      };
      return currentSite;
    },
    deleteSite: async () => true,
    listCustomDomains: async () => [],
    getCustomDomain: async () => null,
    createCustomDomain: async () => {
      throw new Error('not used');
    },
    updateCustomDomain: async () => null,
    setCanonicalCustomDomain: async () => null,
    deleteCustomDomain: async () => false,
    recordWebhookDelivery: async ({ deliveryId }) => {
      if (seenDeliveries.has(deliveryId)) return 'duplicate';
      seenDeliveries.add(deliveryId);
      return 'recorded';
    },
  };

  const purger: CachePurger = {
    purgeUrls: async (urls) => {
      purgedBatches.push([...urls]);
      return { provider: 'mock', purgedCount: urls.length, ok: true };
    },
  };

  const emailSender: EmailSender = {
    async sendMagicLink(payload) {
      sentEmails.push(payload);
    },
  };

  const defaultContentClient: KistSiteContentClient = {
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
    ...opts?.contentClient,
  };

  const createContentClient: ContentClientFactory = () => defaultContentClient;

  const app = createApp({
    controlHost: CONTROL_HOST,
    subdomainSuffix: SUBDOMAIN_SUFFIX,
    previewSigningSecret: PREVIEW_SECRET,
    provisioningSecret: PROVISION_SECRET,
    isProduction: opts?.isProduction ?? false,
    trustForwardedHost: opts?.trustForwardedHost,
    trustCloudflareHeader: opts?.trustCloudflareHeader,
    store,
    authStore: createInMemoryAuthStore(),
    emailSender,
    isAuthorizedMagicLinkEmail: opts?.isAuthorizedMagicLinkEmail,
    cipher,
    purger,
    fetchImpl: opts?.fetchImpl,
    createContentClient,
    rateLimit: opts?.rateLimit,
    ...(opts?.bypassAdminAuth
      ? {
          adminAuthMiddleware: async (_c, next) => next(),
        }
      : {}),
  });

  return { app, site, store, purger, purgedBatches, sentEmails, cipher };
}

describe('Tier 5 Security & Accessibility Hardening Regressions', () => {
  // 1. Magic Link Authorization
  it('1. fails closed for Magic Link in production without authorizer and enforces allowlist when configured', async () => {
    // Production without authorizer -> fail closed (200 non-enumerating, 0 emails sent)
    const prodNoAuth = makeFixture({ isProduction: true });
    const resProd = await prodNoAuth.app.request(
      `https://${CONTROL_HOST}/auth/magic-link/request`,
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker@evil.example',
          spaceSlug: 'forth-community-pantry',
        }),
      },
    );
    expect(resProd.status).toBe(200);
    expect(await resProd.json()).toEqual({ ok: true });
    expect(prodNoAuth.sentEmails).toHaveLength(0);

    // Production WITH authorizer -> rejects unauthorized email, allows authorized email
    const prodWithAuth = makeFixture({
      isProduction: true,
      isAuthorizedMagicLinkEmail: ({ email, spaceSlug }) =>
        email === 'trustee@forthpantry.org.uk' && spaceSlug === 'forth-community-pantry',
    });

    const resDenied = await prodWithAuth.app.request(
      `https://${CONTROL_HOST}/auth/magic-link/request`,
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'attacker@evil.example',
          spaceSlug: 'forth-community-pantry',
        }),
      },
    );
    expect(resDenied.status).toBe(200);
    expect(await resDenied.json()).toEqual({ ok: true });
    expect(prodWithAuth.sentEmails).toHaveLength(0);

    const resAllowed = await prodWithAuth.app.request(
      `https://${CONTROL_HOST}/auth/magic-link/request`,
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'trustee@forthpantry.org.uk',
          spaceSlug: 'forth-community-pantry',
        }),
      },
    );
    expect(resAllowed.status).toBe(200);
    expect(prodWithAuth.sentEmails).toHaveLength(1);
    expect(prodWithAuth.sentEmails[0]!.to).toBe('trustee@forthpantry.org.uk');
  });

  // 2. SSRF & Key Exfiltration Guard
  it('2. blocks SSRF targets in isSafeKistBaseUrl, /keys, and /api/v1/provision, and refuses key exfil without new deliveryKey', async () => {
    const unsafeUrls = [
      'http://169.254.169.254/computeMetadata/v1',
      'http://metadata.google.internal/computeMetadata/v1',
      'http://metadata.goog/',
      'http://localhost:3000',
      'http://sub.localhost',
      'http://127.0.0.1:8080',
      'http://10.0.0.1',
      'http://172.16.0.1',
      'http://192.168.1.1',
      'http://0.0.0.0',
      'http://[::1]:8080',
      'http://[::]/',
      'http://[fc00::1]/',
      'http://[fe80::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
      'https://user:pass@cms.kistcms.org.uk',
      'ftp://cms.kistcms.org.uk',
    ];
    for (const u of unsafeUrls) {
      expect(isSafeKistBaseUrl(u, { isProduction: false }), `should reject ${u}`).toBe(false);
    }
    expect(isSafeKistBaseUrl('http://cms.kistcms.org.uk', { isProduction: true })).toBe(false);
    expect(isSafeKistBaseUrl('https://cms.kistcms.org.uk', { isProduction: true })).toBe(true);

    const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
    const { app, site } = makeFixture({
      bypassAdminAuth: true,
      fetchImpl: async (input, init) => {
        fetchCalls.push({ url: String(input), init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    // SSRF via PUT /keys -> 400 and 0 outbound fetches
    const ssrfKeysRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${site.id}/keys`,
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kistBaseUrl: 'http://169.254.169.254/computeMetadata/v1',
          deliveryKey: 'test_key',
        }),
      },
    );
    expect(ssrfKeysRes.status).toBe(400);
    expect(fetchCalls).toHaveLength(0);

    // Key exfil attempt: changing kistBaseUrl without providing deliveryKey -> 400 and 0 outbound fetches
    const exfilRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${site.id}/keys`,
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kistBaseUrl: 'https://attacker.evil.example',
        }),
      },
    );
    expect(exfilRes.status).toBe(400);
    expect(fetchCalls).toHaveLength(0);

    // Valid key rotation with new kistBaseUrl + deliveryKey passes redirect: 'error'
    const okKeysRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${site.id}/keys`,
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kistBaseUrl: 'https://new-cms.kistcms.org.uk',
          deliveryKey: 'new_valid_delivery_key',
        }),
      },
    );
    expect(okKeysRes.status).toBe(200);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]!.init?.redirect).toBe('error');

    // SSRF via POST /api/v1/provision -> 400
    const provRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        subdomain: 'new-charity',
        kistBaseUrl: 'http://169.254.169.254',
        kistSpaceSlug: 'new-charity-space',
        deliveryKey: 'del_1',
        previewKey: 'prev_1',
        webhookSecret: 'wh_1',
      }),
    });
    expect(provRes.status).toBe(400);
  });

  // 3. Media Proxy Active-Content Hardening
  it('3. forces attachment/octet-stream and sandbox CSP on active content in /_media/:assetId while allowing safe images/PDFs', async () => {
    const mimeByAsset: Record<string, string> = {
      'evil-html': 'text/html; charset=utf-8',
      'evil-svg': 'image/svg+xml',
      'evil-js': 'application/javascript',
      'evil-xhtml': 'application/xhtml+xml',
      'safe-webp': 'image/webp',
      'safe-pdf': 'application/pdf',
    };

    const { app } = makeFixture({
      fetchImpl: async (input) => {
        const u = new URL(String(input));
        const id = u.pathname.split('/').pop()!;
        return new Response('payload', {
          status: 200,
          headers: { 'Content-Type': mimeByAsset[id] ?? 'text/plain' },
        });
      },
    });

    for (const id of ['evil-html', 'evil-svg', 'evil-js', 'evil-xhtml']) {
      const res = await app.request(
        `https://forth-pantry.${SUBDOMAIN_SUFFIX}/_media/${id}`,
        { headers: { Host: `forth-pantry.${SUBDOMAIN_SUFFIX}` } },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/octet-stream');
      expect(res.headers.get('content-disposition')).toBe('attachment');
      expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    }

    for (const [id, expectedCt] of [
      ['safe-webp', 'image/webp'],
      ['safe-pdf', 'application/pdf'],
    ] as const) {
      const res = await app.request(
        `https://forth-pantry.${SUBDOMAIN_SUFFIX}/_media/${id}`,
        { headers: { Host: `forth-pantry.${SUBDOMAIN_SUFFIX}` } },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(expectedCt);
      expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  // 4. Preview Open Redirect & CRLF Fix
  it('4. blocks HTAB open redirect and CRLF header injection in /_preview/enter', async () => {
    const { app, site } = makeFixture();
    const token = signPreviewToken(PREVIEW_SECRET, site.id, 600);
    const tenantHost = `forth-pantry.${SUBDOMAIN_SUFFIX}`;

    // HTAB bypass attempt -> must redirect to /
    const tabRes = await app.request(
      `https://${tenantHost}/_preview/enter?token=${encodeURIComponent(token)}&redirect=%2F%09%2Fevil.com`,
      { headers: { Host: tenantHost } },
    );
    expect(tabRes.status).toBe(302);
    expect(tabRes.headers.get('location')).toBe('/');

    // CRLF injection attempt -> must not throw 500, must redirect to /
    const crlfRes = await app.request(
      `https://${tenantHost}/_preview/enter?token=${encodeURIComponent(token)}&redirect=%2Ffoo%0d%0aX-Injected:%201`,
      { headers: { Host: tenantHost } },
    );
    expect(crlfRes.status).toBe(302);
    expect(crlfRes.headers.get('location')).toBe('/');
    expect(crlfRes.headers.get('x-injected')).toBeNull();

    // Legitimate relative redirect still works
    const validRes = await app.request(
      `https://${tenantHost}/_preview/enter?token=${encodeURIComponent(token)}&redirect=%2Fevents%2Fspring%3Fview%3Dfull`,
      { headers: { Host: tenantHost } },
    );
    expect(validRes.status).toBe(302);
    expect(validRes.headers.get('location')).toBe('/events/spring?view=full');
  });

  // 5. Production Control-Plane Host Spoofing
  it('5. rejects Host: localhost and ignores X-Forwarded-Host spoofing in production', async () => {
    const { app } = makeFixture({ isProduction: true });

    const localhostRes = await app.request('https://localhost/', {
      headers: { Host: 'localhost' },
    });
    expect(localhostRes.status).toBe(404);

    const loopbackRes = await app.request('https://127.0.0.1/', {
      headers: { Host: '127.0.0.1' },
    });
    expect(loopbackRes.status).toBe(404);

    // Tenant Host with spoofed X-Forwarded-Host: sites.kistcms.org.uk must NOT reach control plane
    const spoofedRes = await app.request(`https://forth-pantry.${SUBDOMAIN_SUFFIX}/`, {
      headers: {
        Host: `forth-pantry.${SUBDOMAIN_SUFFIX}`,
        'X-Forwarded-Host': CONTROL_HOST,
      },
    });
    expect(spoofedRes.status).toBe(200);
    expect(spoofedRes.headers.get('content-type')).toContain('text/html');
    const html = await spoofedRes.text();
    expect(html).toContain('Forth Community Pantry');
    expect(html).not.toContain('Kist Sites multi-tenant control plane');
  });

  // 6. Webhook Replay, Stream Limit & payload.data Guard
  it('6. prevents webhook replay via mutated X-Kist-Delivery, aborts >64KB streams without Content-Length, and handles missing payload.data', async () => {
    const { app, purgedBatches, site } = makeFixture();

    const ts = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      id: 'deliv-orig',
      event: 'entry.published',
      timestamp: new Date().toISOString(),
      space: { id: 'sp-1', slug: 'forth-community-pantry' },
      data: { contentTypeApiId: 'news_story', slug: 'winter-update' },
    });
    const sig = `sha256=${crypto
      .createHmac('sha256', WEBHOOK_SECRET)
      .update(`${ts}.${body}`, 'utf8')
      .digest('hex')}`;

    const first = await app.request(`https://${CONTROL_HOST}/_webhooks/kist`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
        'X-Kist-Delivery': 'deliv-1',
        'X-Kist-Timestamp': String(ts),
        'X-Kist-Signature-256': sig,
      },
      body,
    });
    expect(first.status).toBe(200);
    expect(purgedBatches).toHaveLength(1);

    // Replay with mutated unsigned X-Kist-Delivery -> must return duplicate and NOT re-purge
    const replay = await app.request(`https://${CONTROL_HOST}/_webhooks/kist`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
        'X-Kist-Delivery': 'deliv-2-mutated',
        'X-Kist-Timestamp': String(ts),
        'X-Kist-Signature-256': sig,
      },
      body,
    });
    expect(replay.status).toBe(200);
    expect((await replay.json()) as { status: string }).toMatchObject({ status: 'duplicate' });
    expect(purgedBatches).toHaveLength(1);

    // Chunked stream > 64KB without Content-Length -> aborts early with 413
    let chunksPulled = 0;
    const bigStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 20) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(16 * 1024));
      },
    });
    const bigReq = new Request(`https://${CONTROL_HOST}/_webhooks/kist`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
      },
      body: bigStream,
      // @ts-expect-error Node fetch RequestInit supports duplex for ReadableStream
      duplex: 'half',
    });
    const bigRes = await app.request(bigReq);
    expect(bigRes.status).toBe(413);
    expect(chunksPulled).toBeLessThan(10);

    // Missing payload.data must not crash planPurgeUrls or webhook route
    const urls = planPurgeUrls({
      record: {
        site,
        customDomains: [],
        canonicalHost: `${site.subdomain}.${SUBDOMAIN_SUFFIX}`,
      },
      subdomainSuffix: SUBDOMAIN_SUFFIX,
      payload: {
        id: 'deliv-no-data',
        event: 'entry.published',
        timestamp: new Date().toISOString(),
        space: { id: 'sp-1', slug: 'forth-community-pantry' },
      } as unknown as KistWebhookPayload,
    });
    expect(urls.length).toBeGreaterThan(0);

    const noDataBody = JSON.stringify({
      id: 'deliv-no-data',
      event: 'entry.published',
      timestamp: new Date().toISOString(),
      space: { id: 'sp-1', slug: 'forth-community-pantry' },
    });
    const noDataSig = `sha256=${crypto
      .createHmac('sha256', WEBHOOK_SECRET)
      .update(`${ts}.${noDataBody}`, 'utf8')
      .digest('hex')}`;
    const noDataRes = await app.request(`https://${CONTROL_HOST}/_webhooks/kist`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
        'X-Kist-Delivery': 'deliv-no-data',
        'X-Kist-Timestamp': String(ts),
        'X-Kist-Signature-256': noDataSig,
      },
      body: noDataBody,
    });
    expect(noDataRes.status).toBe(200);
  });

  // 7. Rate Limiter Hardening & /_admin/api/* Coverage
  it('7. resists CF-Connecting-IP spoofing when trustCloudflareHeader=false and rate-limits /_admin/api/*', async () => {
    const clockMs = 3_000_000;
    const { app } = makeFixture({
      bypassAdminAuth: true,
      trustCloudflareHeader: false,
      rateLimit: {
        adminApi: { capacity: 2, refillPerSecond: 0.1, nowMs: () => clockMs },
      },
    });

    // Rotating CF-Connecting-IP with same rightmost X-Forwarded-For must still hit 429 on 3rd request
    const r1 = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: {
        Host: CONTROL_HOST,
        'CF-Connecting-IP': '198.51.100.1',
        'X-Forwarded-For': '198.51.100.1, 203.0.113.50',
      },
    });
    const r2 = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: {
        Host: CONTROL_HOST,
        'CF-Connecting-IP': '198.51.100.2',
        'X-Forwarded-For': '198.51.100.2, 203.0.113.50',
      },
    });
    const r3 = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: {
        Host: CONTROL_HOST,
        'CF-Connecting-IP': '198.51.100.3',
        'X-Forwarded-For': '198.51.100.3, 203.0.113.50',
      },
    });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
  });

  // 8. XML 1.0 Control Chars, Missing-Field Crash & Invalid Date in /rss.xml
  it('8. strips XML 1.0 illegal control chars, guards missing fields, and omits Invalid Date in /rss.xml', async () => {
    const { app } = makeFixture({
      contentClient: {
        getOrgProfile: async () => ({
          sys: { id: 'org-1', contentType: 'org_profile', createdAt: '', updatedAt: '' },
          fields: {
            name: 'Forth\u0000Pantry\u0007',
            tagline: 'Tag\u000bline\u001f',
          },
        }),
        getNews: async () => [
          {
            sys: { id: 'n1', contentType: 'news_story', createdAt: '', updatedAt: 'not-a-date' },
            fields: {
              title: undefined as unknown as string,
              slug: undefined as unknown as string,
              excerpt: 'Summary\u0008with\u000ccontrol\u007fchars',
              publishDate: 'not-a-valid-date',
            },
          },
        ],
        getEvents: async () => [
          {
            sys: {
              id: 'e1',
              contentType: 'event',
              createdAt: '',
              updatedAt: '2026-05-01T10:00:00Z',
            },
            fields: {
              title: 'Spring\u0001Fair',
              slug: 'spring-fair',
              summary: 'Fun\u0002day',
              startDate: 'invalid-date',
            },
          },
        ],
      },
    });

    const tenantHost = `forth-pantry.${SUBDOMAIN_SUFFIX}`;
    const res = await app.request(`https://${tenantHost}/rss.xml`, {
      headers: { Host: tenantHost },
    });
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/);
    expect(xml).not.toContain('Invalid Date');

    // Strict XML parsing via JSDOM DOMParser must succeed with zero parsererror
    const dom = new JSDOM('');
    const doc = new dom.window.DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('item').length).toBe(2);
  });

  // 9. WCAG 2.1 AA Contrast on BOTH surface and surfaceAlt
  it('9. enforces WCAG 2.1 AA (>= 4.5:1) on BOTH surface and surfaceAlt in admin theme API and resolveThemeTokens', async () => {
    // #767676 on Civic: 4.54:1 on #FFFFFF (surface), 4.13:1 on #F3F4F6 (surfaceAlt) -> must FAIL
    expect(validateBrandColorForTheme('#767676', 'civic').valid).toBe(false);
    // #727272 on Cairn: 4.54:1 on #FAF8F5 (surface), 4.09:1 on #F1ECE4 (surfaceAlt) -> must FAIL
    expect(validateBrandColorForTheme('#727272', 'cairn').valid).toBe(false);

    // resolveThemeTokens falls back to preset default when surfaceAlt contrast fails
    const resolvedCivic = resolveThemeTokens({
      ...DEFAULT_THEME_CONFIG,
      themeId: 'civic',
      primaryColor: '#767676',
    });
    expect(resolvedCivic.primary).toBe('#003078');

    const { app, site } = makeFixture({ bypassAdminAuth: true });
    const putRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${site.id}/theme`,
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...DEFAULT_THEME_CONFIG,
          themeId: 'civic',
          primaryColor: '#767676',
        }),
      },
    );
    expect(putRes.status).toBe(422);

    const patchRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${site.id}/theme`,
      {
        method: 'PATCH',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          themeId: 'cairn',
          primaryColor: '#727272',
        }),
      },
    );
    expect(patchRes.status).toBe(422);
  });

  // 10. Empty/Whitespace TipTap Headings (axe-core verified)
  it('10. strips empty and whitespace-only TipTap headings without skipping levels and passes axe-core', async () => {
    const doc = {
      type: 'doc' as const,
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [] },
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '   ' }] },
        { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Real Section' }] },
      ],
    };

    const normalized = normalizeRichTextHeadings(doc, 2);
    expect(normalized?.content).toHaveLength(1);
    expect(normalized?.content?.[0]?.attrs?.level).toBe(2);

    const html = renderNormalizedRichText(doc, 2);
    expect(html).not.toContain('<h2></h2>');
    expect(html).not.toContain('<h3>');
    expect(html).toContain('<h2>Real Section</h2>');

    const dom = new JSDOM(
      `<!doctype html><html lang="en-GB"><head><title>Heading Test</title></head><body><main><h1>Page Title</h1>${html}</main></body></html>`,
    );
    const axeResults = await axe.run(dom.window.document.documentElement as unknown as Element, {
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(axeResults.violations).toEqual([]);
  });

  // 11. Reserved Locale Slugs & Query/Fragment Chars
  it('11. rejects gd, cy, whitespace, ?, and # in isReservedPageSlug and omits them from /sitemap.xml', async () => {
    expect(isReservedPageSlug('gd')).toBe(true);
    expect(isReservedPageSlug('cy')).toBe(true);
    expect(isReservedPageSlug('foo?bar=1#baz')).toBe(true);
    expect(isReservedPageSlug('foo bar')).toBe(true);
    expect(isReservedPageSlug('volunteer-guide')).toBe(false);

    const { app } = makeFixture({
      contentClient: {
        getPages: async () => [
          {
            sys: { id: 'p1', contentType: 'page', createdAt: '', updatedAt: '' },
            fields: { title: 'Gaelic', slug: 'gd', sections: [] },
          },
          {
            sys: { id: 'p2', contentType: 'page', createdAt: '', updatedAt: '' },
            fields: { title: 'Welsh', slug: 'cy', sections: [] },
          },
          {
            sys: { id: 'p3', contentType: 'page', createdAt: '', updatedAt: '' },
            fields: { title: 'Bad', slug: 'foo?bar=1#baz', sections: [] },
          },
          {
            sys: { id: 'p4', contentType: 'page', createdAt: '', updatedAt: '' },
            fields: { title: 'Good', slug: 'volunteer-guide', sections: [] },
          },
        ],
      },
    });

    const tenantHost = `forth-pantry.${SUBDOMAIN_SUFFIX}`;
    const res = await app.request(`https://${tenantHost}/sitemap.xml`, {
      headers: { Host: tenantHost },
    });
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).not.toContain('/gd/gd');
    expect(xml).not.toContain('/cy/gd');
    expect(xml).not.toContain('/cy/cy');
    expect(xml).not.toContain('?bar=1#baz');
    expect(xml).toContain('/volunteer-guide');
  });

  // 12. Fundraising Appeal Progress Bar (£0 and negative raised)
  it('12. renders fundraising progress bar at 0% for £0 raised and clamps negative raised values to 0%', () => {
    const appeals = [
      {
        sys: { id: 'a-zero', contentType: 'fundraising_appeal', createdAt: '', updatedAt: '' },
        fields: {
          title: 'Zero Appeal',
          slug: 'zero-appeal',
          targetAmountGbp: 1000,
          raisedAmountGbp: 0,
        },
      },
      {
        sys: { id: 'a-neg', contentType: 'fundraising_appeal', createdAt: '', updatedAt: '' },
        fields: {
          title: 'Negative Appeal',
          slug: 'neg-appeal',
          targetAmountGbp: 1000,
          raisedAmountGbp: -50,
        },
      },
    ];

    const homeHtml = HomePage({
      org: null,
      services: [],
      events: [],
      news: [],
      appeals,
      locale: 'en-GB',
      defaultLocale: 'en-GB',
    }).toString();

    expect(homeHtml).toContain('aria-label="Zero Appeal fundraising progress"');
    expect(homeHtml).toContain('value="0"');
    expect(homeHtml).not.toContain('value="-');

    const blockHtml = PageBlocksRenderer({
      sections: [
        {
          type: 'blueprint_feed',
          heading: 'Appeals',
          contentType: 'fundraising_appeal',
          limit: 6,
        },
      ],
      data: {
        org: null,
        locale: 'en-GB',
        defaultLocale: 'en-GB',
        appeals,
      },
    }).toString();

    expect(blockHtml).toContain('aria-label="Zero Appeal fundraising progress"');
    expect(blockHtml).toContain('value="0"');
    expect(blockHtml).not.toContain('value="-');
  });

  // 13. Non-String org.phone Crash
  it('13. handles numeric and malformed non-string org.phone without crashing SSR', async () => {
    const { app, site } = makeFixture({
      contentClient: {
        getOrgProfile: async () => ({
          sys: { id: 'org-1', contentType: 'org_profile', createdAt: '', updatedAt: '' },
          fields: {
            name: 'Forth Community Pantry',
            phone: 1315550199 as unknown as string,
          },
        }),
      },
    });

    const tenantHost = `forth-pantry.${SUBDOMAIN_SUFFIX}`;
    const res = await app.request(`https://${tenantHost}/`, {
      headers: { Host: tenantHost },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('tel:1315550199');

    // Also check object phone across SiteLayout, ContactPage, ServiceDetailPage, and contact_panel
    const objOrg = {
      name: 'Forth Community Pantry',
      phone: { bad: true } as unknown as string,
    };
    const layoutHtml = SiteLayout({
      site,
      org: objOrg,
      locale: 'en-GB',
      currentPath: '/',
      canonicalUrl: `https://${tenantHost}/`,
      title: 'Home',
      cspNonce: 'nonce-123',
      isPreview: false,
      children: ContactPage({ org: objOrg }),
    }).toString();
    expect(layoutHtml).toContain('Forth Community Pantry');
    expect(layoutHtml).not.toContain('[object Object]');

    const serviceHtml = ServiceDetailPage({
      service: {
        sys: { id: 's1', contentType: 'support_service', createdAt: '', updatedAt: '' },
        fields: {
          title: 'Advice',
          slug: 'advice',
          contactPhone: 1315550100 as unknown as string,
        },
      },
    }).toString();
    expect(serviceHtml).toContain('tel:1315550100');

    const contactPanelHtml = PageBlocksRenderer({
      sections: [{ type: 'contact_panel', heading: 'Reach Us' }],
      data: { org: objOrg, locale: 'en-GB', defaultLocale: 'en-GB' },
    }).toString();
    expect(contactPanelHtml).toContain('Reach Us');
    expect(contactPanelHtml).not.toContain('[object Object]');
  });
});
