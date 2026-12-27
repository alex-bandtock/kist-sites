import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { loadEnv } from '../src/config/env.js';
import {
  createSecretCipher,
  signKistSitesHandoffToken,
  verifyKistSitesHandoffToken,
  type KistSitesHandoffPayload,
} from '../src/crypto/secrets.js';
import {
  computeCanonicalHost,
  createInMemoryAuthStore,
  type ResolvedSiteRecord,
  type SiteStore,
} from '../src/db/index.js';
import {
  DEFAULT_THEME_CONFIG,
  type CustomDomainRow,
  type SiteRow,
} from '../src/db/schema.js';
import { ADMIN_SESSION_COOKIE_NAME } from '../src/middleware/auth.js';
import type { EmailSender, MagicLinkEmailPayload } from '../src/routes/auth.js';

const TEST_KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const TEST_SSO_SECRET = 'cairn-cms-utf8-shared-sso-secret-not-hex-32+chars!';
const CONTROL_HOST = 'sites.kistcms.org.uk';
const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';

function makeSiteRow(id: string, slug: string, cipher: ReturnType<typeof createSecretCipher>): SiteRow {
  const now = new Date();
  return {
    id,
    subdomain: slug,
    kistBaseUrl: 'https://cms.kistcms.org.uk',
    kistSpaceSlug: slug,
    kistDeliveryKeyEnc: cipher.encrypt(`delivery_${slug}`),
    kistPreviewKeyEnc: cipher.encrypt(`preview_${slug}`),
    kistWebhookSecretEnc: cipher.encrypt(`whsec_${slug}`),
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB'],
    themeConfig: { ...DEFAULT_THEME_CONFIG },
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

function makeInMemorySiteStore(initialSites: SiteRow[]): SiteStore {
  const sites = new Map<string, SiteRow>(initialSites.map((s) => [s.id, s]));
  const domains = new Map<string, CustomDomainRow>();

  function hydrate(site: SiteRow | undefined): ResolvedSiteRecord | null {
    if (!site || !site.isActive) return null;
    const siteDomains = [...domains.values()].filter((d) => d.siteId === site.id);
    return {
      site,
      customDomains: siteDomains,
      canonicalHost: computeCanonicalHost(site, siteDomains, SUBDOMAIN_SUFFIX),
    };
  }

  return {
    async ping() {
      return true;
    },
    async findById(siteId) {
      return hydrate(sites.get(siteId));
    },
    async findBySubdomain(subdomain) {
      return hydrate([...sites.values()].find((s) => s.subdomain === subdomain));
    },
    async findByCustomDomain(hostname) {
      const dom = [...domains.values()].find((d) => d.hostname === hostname && d.status === 'active');
      return dom ? hydrate(sites.get(dom.siteId)) : null;
    },
    async findBySpaceSlug(spaceSlug) {
      return hydrate([...sites.values()].find((s) => s.kistSpaceSlug === spaceSlug));
    },
    async listSites() {
      return [...sites.values()].map((s) => hydrate(s)).filter((r): r is ResolvedSiteRecord => r !== null);
    },
    async createSite(input) {
      const now = new Date();
      const row: SiteRow = {
        id: crypto.randomUUID(),
        subdomain: input.subdomain,
        kistBaseUrl: input.kistBaseUrl,
        kistSpaceSlug: input.kistSpaceSlug,
        kistDeliveryKeyEnc: input.kistDeliveryKeyEnc,
        kistPreviewKeyEnc: input.kistPreviewKeyEnc,
        kistWebhookSecretEnc: input.kistWebhookSecretEnc,
        defaultLocale: input.defaultLocale ?? 'en-GB',
        enabledLocales: input.enabledLocales ?? ['en-GB'],
        themeConfig: input.themeConfig ?? { ...DEFAULT_THEME_CONFIG },
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      sites.set(row.id, row);
      return hydrate(row)!;
    },
    async updateSiteThemeConfig(siteId, themeConfig) {
      const existing = sites.get(siteId);
      if (!existing) return null;
      const updated = { ...existing, themeConfig, updatedAt: new Date() };
      sites.set(siteId, updated);
      return updated;
    },
    async updateSiteKistKeys(siteId, keys) {
      const existing = sites.get(siteId);
      if (!existing) return null;
      const updated = { ...existing, ...keys, updatedAt: new Date() };
      sites.set(siteId, updated);
      return updated;
    },
    async deleteSite(siteId) {
      return sites.delete(siteId);
    },
    async listCustomDomains(siteId) {
      return [...domains.values()].filter((d) => d.siteId === siteId);
    },
    async getCustomDomain(siteId, domainId) {
      const d = domains.get(domainId);
      return d && d.siteId === siteId ? d : null;
    },
    async createCustomDomain() {
      throw new Error('not used');
    },
    async updateCustomDomain() {
      return null;
    },
    async setCanonicalCustomDomain() {
      return null;
    },
    async deleteCustomDomain() {
      return false;
    },
    async recordWebhookDelivery() {
      return 'recorded';
    },
  };
}

function extractSessionCookie(setCookieHeader: string | null): string {
  expect(setCookieHeader).toBeTruthy();
  const match = new RegExp(`${ADMIN_SESSION_COOKIE_NAME}=([^;]+)`).exec(setCookieHeader ?? '');
  expect(match?.[1]).toBeTruthy();
  return match![1]!;
}

describe('Phase 4B Auth, SSO Handoff, Magic Link & Session Middleware', () => {
  const cipher = createSecretCipher(TEST_KEK);

  function buildFixture(opts?: {
    ssoSecret?: string;
    isProduction?: boolean;
    nowMs?: () => number;
    isAuthorizedMagicLinkEmail?: (params: {
      email: string;
      siteId: string;
      spaceSlug: string;
    }) => Promise<boolean> | boolean;
  }) {
    const siteA = makeSiteRow('site-a', 'forth-pantry', cipher);
    const siteB = makeSiteRow('site-b', 'clyde-shelter', cipher);
    const store = makeInMemorySiteStore([siteA, siteB]);
    const authStore = createInMemoryAuthStore(opts?.nowMs);
    const sentEmails: MagicLinkEmailPayload[] = [];
    const emailSender: EmailSender = {
      async sendMagicLink(payload) {
        sentEmails.push(payload);
      },
    };

    const app = createApp({
      controlHost: CONTROL_HOST,
      subdomainSuffix: SUBDOMAIN_SUFFIX,
      previewSigningSecret: TEST_PREVIEW_SECRET,
      ssoSecret: opts && 'ssoSecret' in opts ? opts.ssoSecret : TEST_SSO_SECRET,
      isProduction: opts?.isProduction ?? false,
      store,
      authStore,
      emailSender,
      isAuthorizedMagicLinkEmail: opts?.isAuthorizedMagicLinkEmail,
      authNowMs: opts?.nowMs,
      cipher,
      purger: createNoopPurger(),
    });

    return { app, store, authStore, sentEmails, siteA, siteB };
  }

  it('signs and verifies SSO handoff tokens identically to cairn-cms raw UTF-8 HMAC-SHA256', () => {
    const nowSec = 1_750_000_000;
    const payload: KistSitesHandoffPayload = {
      userId: 'user-1',
      email: 'admin@forthpantry.org.uk',
      spaceId: 'space-1',
      spaceSlug: 'forth-pantry',
      role: 'admin',
      iat: nowSec,
      exp: nowSec + 60,
      jti: 'jti-exact-match',
    };

    // Replicate cairn-cms/apps/api/src/auth/sites-handoff.ts byte-for-byte
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const expectedSig = crypto
      .createHmac('sha256', TEST_SSO_SECRET)
      .update(encoded, 'utf8')
      .digest('base64url');
    const cairnToken = `${encoded}.${expectedSig}`;

    expect(signKistSitesHandoffToken(payload, TEST_SSO_SECRET)).toBe(cairnToken);
    expect(verifyKistSitesHandoffToken(cairnToken, TEST_SSO_SECRET, nowSec + 10)).toEqual(payload);
    expect(verifyKistSitesHandoffToken(cairnToken, TEST_SSO_SECRET, nowSec + 60)).toBeNull();
    expect(verifyKistSitesHandoffToken(cairnToken, 'wrong-secret-00000000000000000000', nowSec + 10)).toBeNull();
  });

  it('completes SSO handoff, sets HttpOnly cookie, redirects 302 to /_admin, and enforces single-use jti replay protection', async () => {
    let clockMs = 1_750_000_000_000;
    const { app, siteA } = buildFixture({ isProduction: true, nowMs: () => clockMs });

    const nowSec = Math.floor(clockMs / 1000);
    const token = signKistSitesHandoffToken(
      {
        userId: 'user-42',
        email: 'trustee@forthpantry.org.uk',
        spaceId: 'space-a',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-single-use-1',
      },
      TEST_SSO_SECRET,
    );

    const res = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${encodeURIComponent(token)}`,
      { headers: { Host: CONTROL_HOST } },
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/_admin');
    expect(res.headers.get('cache-control')).toBe('private, no-store');

    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Secure');

    // Replaying the exact same jti must fail with 401
    const replayRes = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${encodeURIComponent(token)}`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(replayRes.status).toBe(401);

    // /auth/me returns authenticated session
    const rawCookie = extractSessionCookie(setCookie);
    const meRes = await app.request(`https://${CONTROL_HOST}/auth/me`, {
      headers: {
        Host: CONTROL_HOST,
        Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${rawCookie}`,
      },
    });
    expect(meRes.status).toBe(200);
    expect(meRes.headers.get('cache-control')).toBe('private, no-store');
    const meJson = (await meRes.json()) as {
      authenticated: boolean;
      userId: string;
      email: string;
      role: string;
      siteId: string;
      spaceSlug: string;
      session: { userId: string; email: string; role: string; siteId: string; spaceSlug: string };
    };
    expect(meJson).toEqual({
      authenticated: true,
      userId: 'user-42',
      email: 'trustee@forthpantry.org.uk',
      role: 'admin',
      canManageDesign: true,
      siteId: siteA.id,
      spaceSlug: 'forth-pantry',
      session: {
        userId: 'user-42',
        email: 'trustee@forthpantry.org.uk',
        role: 'admin',
        canManageDesign: true,
        siteId: siteA.id,
        spaceSlug: 'forth-pantry',
      },
    });

    // POST /auth/logout revokes session and clears cookie
    const logoutRes = await app.request(`https://${CONTROL_HOST}/auth/logout`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${rawCookie}`,
      },
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');

    // Subsequent /auth/me must return 401
    const meAfterLogout = await app.request(`https://${CONTROL_HOST}/auth/me`, {
      headers: {
        Host: CONTROL_HOST,
        Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${rawCookie}`,
      },
    });
    expect(meAfterLogout.status).toBe(401);
  });

  it('rejects SSO handoff with 501 unconfigured, 401 invalid/expired, 403 editor/reviewer role, and 404 unknown space', async () => {
    const unconfigured = buildFixture({ ssoSecret: undefined });
    const res501 = await unconfigured.app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=abc`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(res501.status).toBe(501);

    const nowSec = Math.floor(Date.now() / 1000);
    const { app } = buildFixture();

    const expiredToken = signKistSitesHandoffToken(
      {
        userId: 'u1',
        email: 'a@b.org.uk',
        spaceId: 's1',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec - 120,
        exp: nowSec - 1,
        jti: 'jti-expired',
      },
      TEST_SSO_SECRET,
    );
    expect(
      (
        await app.request(`https://${CONTROL_HOST}/auth/handoff?token=${expiredToken}`, {
          headers: { Host: CONTROL_HOST },
        })
      ).status,
    ).toBe(401);

    const badSigToken = signKistSitesHandoffToken(
      {
        userId: 'u1',
        email: 'a@b.org.uk',
        spaceId: 's1',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-badsig',
      },
      'different-secret-00000000000000000000000',
    );
    expect(
      (
        await app.request(`https://${CONTROL_HOST}/auth/handoff?token=${badSigToken}`, {
          headers: { Host: CONTROL_HOST },
        })
      ).status,
    ).toBe(401);

    for (const disallowedRole of ['reviewer', 'viewer']) {
      const roleToken = signKistSitesHandoffToken(
        {
          userId: 'u1',
          email: 'ed@b.org.uk',
          spaceId: 's1',
          spaceSlug: 'forth-pantry',
          role: disallowedRole,
          iat: nowSec,
          exp: nowSec + 60,
          jti: `jti-${disallowedRole}`,
        },
        TEST_SSO_SECRET,
      );
      const roleRes = await app.request(
        `https://${CONTROL_HOST}/auth/handoff?token=${roleToken}`,
        { headers: { Host: CONTROL_HOST } },
      );
      expect(roleRes.status).toBe(403);
    }

    const editorToken = signKistSitesHandoffToken(
      {
        userId: 'u1',
        email: 'ed@b.org.uk',
        spaceId: 's1',
        spaceSlug: 'forth-pantry',
        role: 'editor',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-editor-allowed',
      },
      TEST_SSO_SECRET,
    );
    const editorRes = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${editorToken}`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(editorRes.status).toBe(302);

    const unknownSpaceToken = signKistSitesHandoffToken(
      {
        userId: 'u1',
        email: 'a@b.org.uk',
        spaceId: 's-missing',
        spaceSlug: 'nonexistent-charity',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-missing-space',
      },
      TEST_SSO_SECRET,
    );
    expect(
      (
        await app.request(`https://${CONTROL_HOST}/auth/handoff?token=${unknownSpaceToken}`, {
          headers: { Host: CONTROL_HOST },
        })
      ).status,
    ).toBe(404);
  });

  it('supports non-enumerating Magic Link request, single-use verify, replay rejection, and expiration', async () => {
    let clockMs = 1_750_000_000_000;
    const { app, sentEmails } = buildFixture({ nowMs: () => clockMs });

    // Unknown space still returns 200 without sending email
    const unknownReq = await app.request(`https://${CONTROL_HOST}/auth/magic-link/request`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.org.uk', spaceSlug: 'unknown-space' }),
    });
    expect(unknownReq.status).toBe(200);
    expect(sentEmails).toHaveLength(0);

    // Valid space sends email with verify URL
    const validReq = await app.request(`https://${CONTROL_HOST}/auth/magic-link/request`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@forthpantry.org.uk', spaceSlug: 'forth-pantry' }),
    });
    expect(validReq.status).toBe(200);
    expect(sentEmails).toHaveLength(1);
    const verifyUrl = new URL(sentEmails[0]!.verifyUrl);
    expect(verifyUrl.pathname).toBe('/auth/magic-link/verify');

    // First verify succeeds with 302 + session cookie
    const verifyRes = await app.request(
      `https://${CONTROL_HOST}${verifyUrl.pathname}${verifyUrl.search}`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(verifyRes.status).toBe(302);
    expect(verifyRes.headers.get('location')).toBe('/_admin');
    expect(verifyRes.headers.get('set-cookie')).toContain(`${ADMIN_SESSION_COOKIE_NAME}=`);

    // Second verify (replay) returns 401
    const replayRes = await app.request(
      `https://${CONTROL_HOST}${verifyUrl.pathname}${verifyUrl.search}`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(replayRes.status).toBe(401);

    // Request another link, advance clock > 15m, verify returns 401
    await app.request(`https://${CONTROL_HOST}/auth/magic-link/request`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@forthpantry.org.uk', spaceSlug: 'forth-pantry' }),
    });
    const expiredUrl = new URL(sentEmails[1]!.verifyUrl);
    clockMs += 16 * 60 * 1000;
    const expiredVerify = await app.request(
      `https://${CONTROL_HOST}${expiredUrl.pathname}${expiredUrl.search}`,
      { headers: { Host: CONTROL_HOST } },
    );
    expect(expiredVerify.status).toBe(401);
  });

  it('enforces default adminAuthMiddleware (401 unauth, 200 own site, 403 cross-tenant, 200 super_admin)', async () => {
    const { app, siteA, siteB } = buildFixture();

    // Unauthenticated request to /_admin/api/sites -> 401
    const unauthRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(unauthRes.status).toBe(401);

    const nowSec = Math.floor(Date.now() / 1000);
    // Log in as charity admin for siteA
    const adminToken = signKistSitesHandoffToken(
      {
        userId: 'admin-a',
        email: 'admin@forthpantry.org.uk',
        spaceId: 'space-a',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-admin-a',
      },
      TEST_SSO_SECRET,
    );
    const adminHandoff = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${adminToken}`,
      { headers: { Host: CONTROL_HOST } },
    );
    const adminCookie = extractSessionCookie(adminHandoff.headers.get('set-cookie'));

    // GET /_admin/api/sites filters to siteA only
    const listRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}` },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { sites: Array<{ id: string }> };
    expect(listJson.sites.map((s) => s.id)).toEqual([siteA.id]);

    // Own site -> 200
    const ownSiteRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteA.id}`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}` },
    });
    expect(ownSiteRes.status).toBe(200);

    // Cross-tenant siteB -> 403
    const crossSiteRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteB.id}`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}` },
    });
    expect(crossSiteRes.status).toBe(403);

    // Log in as super_admin -> can access both sites and list all
    const superToken = signKistSitesHandoffToken(
      {
        userId: 'super-1',
        email: 'ops@kistcms.org.uk',
        spaceId: 'space-a',
        spaceSlug: 'forth-pantry',
        role: 'super_admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-super-1',
      },
      TEST_SSO_SECRET,
    );
    const superHandoff = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${superToken}`,
      { headers: { Host: CONTROL_HOST } },
    );
    const superCookie = extractSessionCookie(superHandoff.headers.get('set-cookie'));

    const superCrossRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites/${siteB.id}`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${superCookie}` },
    });
    expect(superCrossRes.status).toBe(200);

    const superListRes = await app.request(`https://${CONTROL_HOST}/_admin/api/sites`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${superCookie}` },
    });
    const superListJson = (await superListRes.json()) as { sites: Array<{ id: string }> };
    expect(superListJson.sites).toHaveLength(2);
  });

  it('returns 404 for /auth/* on tenant hosts and validates production SESSION_SIGNING_SECRET in loadEnv', async () => {
    const { app } = buildFixture();
    const tenantRes = await app.request(`https://forth-pantry.${SUBDOMAIN_SUFFIX}/auth/me`, {
      headers: { Host: `forth-pantry.${SUBDOMAIN_SUFFIX}` },
    });
    expect(tenantRes.status).toBe(404);

    // loadEnv requires SESSION_SIGNING_SECRET in production and normalizes blank optional secrets
    const baseEnv = {
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/kist_sites',
      SITE_SECRETS_KEK: TEST_KEK,
      PREVIEW_SIGNING_SECRET: TEST_PREVIEW_SECRET,
      KIST_SITES_SSO_SECRET: '   ',
      PROVISIONING_API_SECRET: '',
    };
    const devEnv = loadEnv({ ...baseEnv, NODE_ENV: 'development' });
    expect(devEnv.KIST_SITES_SSO_SECRET).toBeUndefined();
    expect(devEnv.PROVISIONING_API_SECRET).toBeUndefined();

    expect(() => loadEnv({ ...baseEnv, NODE_ENV: 'production' })).toThrow(
      /SESSION_SIGNING_SECRET/,
    );
    const prodEnv = loadEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      SESSION_SIGNING_SECRET: 'a-strong-production-session-secret-32-chars-minimum',
    });
    expect(prodEnv.SESSION_SIGNING_SECRET).toBe(
      'a-strong-production-session-secret-32-chars-minimum',
    );
  });

  it('prevents X-Forwarded-Proto header injection in magic link verifyUrl (dev and production)', async () => {
    // Development mode: malicious header must be ignored and fall back to request URL protocol (http)
    const devFixture = buildFixture({ isProduction: false });
    const devRes = await devFixture.app.request(`http://${CONTROL_HOST}/auth/magic-link/request`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https://evil.attacker.example/?leak=',
      },
      body: JSON.stringify({ email: 'alice@forthpantry.org.uk', spaceSlug: 'forth-pantry' }),
    });
    expect(devRes.status).toBe(200);
    expect(devFixture.sentEmails).toHaveLength(1);
    const devVerifyUrl = devFixture.sentEmails[0]!.verifyUrl;
    expect(devVerifyUrl).toMatch(
      new RegExp(`^http://${CONTROL_HOST.replace(/\./g, '\\.')}/auth/magic-link/verify\\?token=`),
    );
    expect(devVerifyUrl).not.toContain('evil.attacker.example');

    // Production mode: always forces https regardless of X-Forwarded-Proto or http request URL
    const prodFixture = buildFixture({
      isProduction: true,
      isAuthorizedMagicLinkEmail: ({ email }) => email === 'alice@forthpantry.org.uk',
    });
    const prodRes = await prodFixture.app.request(`http://${CONTROL_HOST}/auth/magic-link/request`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https://evil.attacker.example/?leak=',
      },
      body: JSON.stringify({ email: 'alice@forthpantry.org.uk', spaceSlug: 'forth-pantry' }),
    });
    expect(prodRes.status).toBe(200);
    expect(prodFixture.sentEmails).toHaveLength(1);
    const prodVerifyUrl = prodFixture.sentEmails[0]!.verifyUrl;
    expect(prodVerifyUrl).toMatch(
      new RegExp(`^https://${CONTROL_HOST.replace(/\./g, '\\.')}/auth/magic-link/verify\\?token=`),
    );
    expect(prodVerifyUrl).not.toContain('evil.attacker.example');
  });

  it('returns 400 on malformed percent-encoded siteId and 403 on cross-tenant preview and theme updates', async () => {
    const { app, siteB } = buildFixture();
    const nowSec = Math.floor(Date.now() / 1000);
    const adminToken = signKistSitesHandoffToken(
      {
        userId: 'admin-a',
        email: 'admin@forthpantry.org.uk',
        spaceId: 'space-a',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-admin-regression',
      },
      TEST_SSO_SECRET,
    );
    const handoffRes = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${adminToken}`,
      { headers: { Host: CONTROL_HOST } },
    );
    const adminCookie = extractSessionCookie(handoffRes.headers.get('set-cookie'));

    // Malformed percent-encoding in :siteId must return 400 (never 500)
    const malformedRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/%E0%A4%A`,
      {
        headers: {
          Host: CONTROL_HOST,
          Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}`,
        },
      },
    );
    expect(malformedRes.status).toBe(400);
    expect(malformedRes.headers.get('cache-control')).toBe('private, no-store');
    expect(await malformedRes.json()).toEqual({ error: 'Invalid siteId parameter' });

    // Cross-tenant /_admin/preview/:siteB -> 403
    const crossPreviewRes = await app.request(
      `https://${CONTROL_HOST}/_admin/preview/${siteB.id}`,
      {
        headers: {
          Host: CONTROL_HOST,
          Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}`,
        },
      },
    );
    expect(crossPreviewRes.status).toBe(403);

    // Cross-tenant PUT /_admin/api/sites/:siteB/theme -> 403
    const crossThemeRes = await app.request(
      `https://${CONTROL_HOST}/_admin/api/sites/${siteB.id}/theme`,
      {
        method: 'PUT',
        headers: {
          Host: CONTROL_HOST,
          'Content-Type': 'application/json',
          Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${adminCookie}`,
        },
        body: JSON.stringify({ ...DEFAULT_THEME_CONFIG, themeId: 'civic' }),
      },
    );
    expect(crossThemeRes.status).toBe(403);
  });

  it('serves animated HTML landing page on GET / reflecting auth state and strict nonce CSP', async () => {
    const { app } = buildFixture();

    const unauthRes = await app.request(`https://${CONTROL_HOST}/`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(unauthRes.status).toBe(200);
    expect(unauthRes.headers.get('content-type')).toContain('text/html');
    expect(unauthRes.headers.get('cache-control')).toContain('no-store');
    const csp = unauthRes.headers.get('content-security-policy') ?? '';
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
    expect(csp).toMatch(/style-src 'self' 'nonce-[^']+'/);
    const unauthHtml = await unauthRes.text();
    expect(unauthHtml).toContain('Sign in with Kist CMS');
    expect(unauthHtml).toContain('href="/auth/login"');
    expect(unauthHtml).not.toContain('Open Site Editor');

    // Show accessible banner on ?authError=no_access
    const errRes = await app.request(`https://${CONTROL_HOST}/?authError=no_access`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(await errRes.text()).toContain('role="alert"');

    // Sign in via handoff and verify landing page switches to authenticated state
    const nowSec = Math.floor(Date.now() / 1000);
    const token = signKistSitesHandoffToken(
      {
        userId: 'usr-landing',
        email: 'landing-admin@forthpantry.org.uk',
        spaceId: 'sp-forth',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-landing-1',
      },
      TEST_SSO_SECRET,
    );
    const handoffRes = await app.request(`https://${CONTROL_HOST}/auth/handoff?token=${token}`, {
      headers: { Host: CONTROL_HOST },
    });
    const sessionCookie = extractSessionCookie(handoffRes.headers.get('set-cookie'));

    const authRes = await app.request(`https://${CONTROL_HOST}/`, {
      headers: { Host: CONTROL_HOST, Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${sessionCookie}` },
    });
    expect(authRes.status).toBe(200);
    const authHtml = await authRes.text();
    expect(authHtml).toContain('Open Site Editor');
    expect(authHtml).toContain('landing-admin@forthpantry.org.uk');
    expect(authHtml).toContain('Sign out');
  });

  it('serves companion favicons on control-plane routes without intercepting tenant /favicon.ico', async () => {
    const { app } = buildFixture();

    const landingRes = await app.request(`https://${CONTROL_HOST}/`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(landingRes.status).toBe(200);
    const html = await landingRes.text();
    expect(html).toContain('href="/favicon.svg"');
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('href="/favicon-32x32.png"');
    expect(html).toContain('href="/apple-touch-icon.png"');

    const svgRes = await app.request(`https://${CONTROL_HOST}/favicon.svg`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get('content-type')).toContain('image/svg+xml');
    const svgText = await svgRes.text();
    expect(svgText).toContain('aria-label="Kist Sites"');

    const icoRes = await app.request(`https://${CONTROL_HOST}/favicon.ico`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(icoRes.status).toBe(200);
    expect(icoRes.headers.get('content-type')).toContain('image/x-icon');
    expect((await icoRes.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const png32Res = await app.request(`https://${CONTROL_HOST}/favicon-32x32.png`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(png32Res.status).toBe(200);
    expect(png32Res.headers.get('content-type')).toContain('image/png');
    expect((await png32Res.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const touchRes = await app.request(`https://${CONTROL_HOST}/apple-touch-icon.png`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(touchRes.status).toBe(200);
    expect(touchRes.headers.get('content-type')).toContain('image/png');
    expect((await touchRes.arrayBuffer()).byteLength).toBeGreaterThan(0);

    // Tenant host must fall through to public charity /favicon.ico handler, not control-plane icon
    const tenantIcoRes = await app.request('https://forth-pantry.sites.kistcms.uk/favicon.ico', {
      headers: { Host: 'forth-pantry.sites.kistcms.uk' },
    });
    expect(tenantIcoRes.headers.get('content-type') ?? '').not.toContain('image/x-icon');
  });

  it('initiates OAuth-style login via GET /auth/login and enforces matching state cookie on /auth/handoff', async () => {
    const { app } = buildFixture();

    const loginRes = await app.request(`https://${CONTROL_HOST}/auth/login`, {
      headers: { Host: CONTROL_HOST },
    });
    expect(loginRes.status).toBe(302);
    expect(loginRes.headers.get('cache-control')).toContain('no-store');
    const location = loginRes.headers.get('location') ?? '';
    const authUrl = new URL(location);
    expect(authUrl.pathname).toBe('/api/auth/sites-authorize');
    const state = authUrl.searchParams.get('state') ?? '';
    expect(state.length).toBeGreaterThanOrEqual(20);

    const setCookieHeader = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain(`kist_sites_oauth_state=${state}`);
    expect(setCookieHeader).toContain('HttpOnly');

    const nowSec = Math.floor(Date.now() / 1000);
    const token = signKistSitesHandoffToken(
      {
        userId: 'usr-oauth',
        email: 'oauth@forthpantry.org.uk',
        spaceId: 'sp-forth',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: nowSec,
        exp: nowSec + 60,
        jti: 'jti-oauth-1',
      },
      TEST_SSO_SECRET,
    );

    // Mismatched state -> 401
    const badStateRes = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${token}&state=wrong-state`,
      {
        headers: {
          Host: CONTROL_HOST,
          Cookie: `kist_sites_oauth_state=${state}`,
        },
      },
    );
    expect(badStateRes.status).toBe(401);

    // Matching state -> 302 to /_admin
    const okRes = await app.request(
      `https://${CONTROL_HOST}/auth/handoff?token=${token}&state=${encodeURIComponent(state)}`,
      {
        headers: {
          Host: CONTROL_HOST,
          Cookie: `kist_sites_oauth_state=${state}`,
        },
      },
    );
    expect(okRes.status).toBe(302);
    expect(okRes.headers.get('location')).toBe('/_admin');

    // Already authenticated GET /auth/login redirects straight to /_admin
    const sessionCookie = extractSessionCookie(okRes.headers.get('set-cookie'));
    const alreadyRes = await app.request(`https://${CONTROL_HOST}/auth/login`, {
      headers: {
        Host: CONTROL_HOST,
        Cookie: `${ADMIN_SESSION_COOKIE_NAME}=${sessionCookie}`,
      },
    });
    expect(alreadyRes.status).toBe(302);
    expect(alreadyRes.headers.get('location')).toBe('/_admin');
  });
});

