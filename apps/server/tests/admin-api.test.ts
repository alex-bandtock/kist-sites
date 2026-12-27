import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher, verifyPreviewToken } from '../src/crypto/secrets.js';
import {
  computeCanonicalHost,
  type CreateCustomDomainInput,
  type CreateSiteInput,
  type ResolvedSiteRecord,
  type SiteStore,
  type UpdateCustomDomainInput,
  type UpdateSiteKistKeysInput,
} from '../src/db/index.js';
import {
  DEFAULT_THEME_CONFIG,
  type CustomDomainRow,
  type SiteRow,
  type SiteThemeConfig,
} from '../src/db/schema.js';
import type { DnsResolver } from '../src/domains/dns.js';
import { createMockDomainProvider } from '../src/domains/provider.js';
import type { ContentClientFactory, SiteContentClient } from '../src/kist/blueprinted.js';

const TEST_KEK = 'a'.repeat(64);
const TEST_PREVIEW_SECRET = 'b'.repeat(64);
const CONTROL_HOST = 'sites.kistcms.org.uk';
const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';
const FALLBACK_ORIGIN = 'fallback.kistsites.org.uk';

function makeInMemoryStore(initialSite: SiteRow): {
  store: SiteStore;
  sites: Map<string, SiteRow>;
  domains: Map<string, CustomDomainRow>;
} {
  const sites = new Map<string, SiteRow>([[initialSite.id, { ...initialSite }]]);
  const domains = new Map<string, CustomDomainRow>();
  let domainSeq = 1;

  function resolveRecord(site: SiteRow): ResolvedSiteRecord {
    const siteDomains = [...domains.values()].filter((d) => d.siteId === site.id);
    return {
      site,
      customDomains: siteDomains,
      canonicalHost: computeCanonicalHost(site, siteDomains, SUBDOMAIN_SUFFIX),
    };
  }

  const store: SiteStore = {
    async ping() {
      return true;
    },
    async findById(siteId: string) {
      const s = sites.get(siteId);
      return s ? resolveRecord(s) : null;
    },
    async findBySubdomain(subdomain: string) {
      for (const s of sites.values()) {
        if (s.subdomain === subdomain && s.isActive) return resolveRecord(s);
      }
      return null;
    },
    async findByCustomDomain(hostname: string) {
      for (const d of domains.values()) {
        if (d.hostname === hostname && d.status === 'active') {
          const s = sites.get(d.siteId);
          if (s && s.isActive) return resolveRecord(s);
        }
      }
      return null;
    },
    async findBySpaceSlug(spaceSlug: string) {
      for (const s of sites.values()) {
        if (s.kistSpaceSlug === spaceSlug) return resolveRecord(s);
      }
      return null;
    },
    async listSites() {
      return [...sites.values()].map(resolveRecord);
    },
    async createSite(input: CreateSiteInput) {
      const now = new Date();
      const row: SiteRow = {
        id: `site-${sites.size + 1}`,
        subdomain: input.subdomain,
        kistBaseUrl: input.kistBaseUrl,
        kistSpaceSlug: input.kistSpaceSlug,
        kistDeliveryKeyEnc: input.kistDeliveryKeyEnc,
        kistPreviewKeyEnc: input.kistPreviewKeyEnc,
        kistWebhookSecretEnc: input.kistWebhookSecretEnc,
        defaultLocale: input.defaultLocale ?? 'en-GB',
        enabledLocales: input.enabledLocales ?? ['en-GB'],
        themeConfig: input.themeConfig ?? DEFAULT_THEME_CONFIG,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      sites.set(row.id, row);
      return resolveRecord(row);
    },
    async updateSiteThemeConfig(siteId: string, themeConfig: SiteThemeConfig) {
      const s = sites.get(siteId);
      if (!s) return null;
      const updated: SiteRow = { ...s, themeConfig, updatedAt: new Date() };
      sites.set(siteId, updated);
      return updated;
    },
    async updateSiteKistKeys(siteId: string, keys: UpdateSiteKistKeysInput) {
      const s = sites.get(siteId);
      if (!s) return null;
      const updated: SiteRow = {
        ...s,
        ...(keys.kistBaseUrl !== undefined ? { kistBaseUrl: keys.kistBaseUrl } : {}),
        ...(keys.kistDeliveryKeyEnc !== undefined
          ? { kistDeliveryKeyEnc: keys.kistDeliveryKeyEnc }
          : {}),
        ...(keys.kistPreviewKeyEnc !== undefined
          ? { kistPreviewKeyEnc: keys.kistPreviewKeyEnc }
          : {}),
        ...(keys.kistWebhookSecretEnc !== undefined
          ? { kistWebhookSecretEnc: keys.kistWebhookSecretEnc }
          : {}),
        updatedAt: new Date(),
      };
      sites.set(siteId, updated);
      return updated;
    },
    async deleteSite(siteId: string) {
      return sites.delete(siteId);
    },
    async listCustomDomains(siteId: string) {
      return [...domains.values()].filter((d) => d.siteId === siteId);
    },
    async getCustomDomain(siteId: string, domainId: string) {
      const d = domains.get(domainId);
      return d && d.siteId === siteId ? d : null;
    },
    async createCustomDomain(input: CreateCustomDomainInput) {
      for (const existing of domains.values()) {
        if (existing.hostname === input.hostname) {
          const err = new Error('duplicate key value violates unique constraint') as Error & {
            code?: string;
          };
          err.code = '23505';
          throw err;
        }
      }
      const now = new Date();
      const row: CustomDomainRow = {
        id: `dom-${domainSeq++}`,
        siteId: input.siteId,
        hostname: input.hostname,
        isCanonical: input.isCanonical ?? false,
        status: input.status ?? 'pending',
        cloudflareHostnameId: input.cloudflareHostnameId ?? null,
        sslStatus: input.sslStatus ?? null,
        verificationTxtName: input.verificationTxtName ?? null,
        verificationTxtValue: input.verificationTxtValue ?? null,
        lastCheckedAt: null,
        lastError: null,
        dnsVerifiedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      domains.set(row.id, row);
      return row;
    },
    async updateCustomDomain(
      siteId: string,
      domainId: string,
      patch: UpdateCustomDomainInput,
    ) {
      const d = domains.get(domainId);
      if (!d || d.siteId !== siteId) return null;
      const updated: CustomDomainRow = {
        ...d,
        ...patch,
        updatedAt: new Date(),
      };
      domains.set(domainId, updated);
      return updated;
    },
    async setCanonicalCustomDomain(siteId: string, domainId: string) {
      const target = domains.get(domainId);
      if (!target || target.siteId !== siteId) return null;
      for (const [id, d] of domains.entries()) {
        if (d.siteId === siteId) {
          domains.set(id, { ...d, isCanonical: id === domainId, updatedAt: new Date() });
        }
      }
      return domains.get(domainId) ?? null;
    },
    async deleteCustomDomain(siteId: string, domainId: string) {
      const d = domains.get(domainId);
      if (!d || d.siteId !== siteId) return false;
      return domains.delete(domainId);
    },
    async recordWebhookDelivery() {
      return 'recorded';
    },
  };

  return { store, sites, domains };
}

function makeFakeContentClient(): ContentClientFactory {
  const client: SiteContentClient = {
    async getOrgProfile() {
      return {
        id: 'org-1',
        slug: 'org-profile',
        contentType: 'org_profile',
        fields: {
          name: 'Forth Community Pantry',
          tagline: 'Dignified community food support in Edinburgh.',
          charityNumber: 'SC049999',
          regulator: 'oscr',
          donateUrl: 'https://donate.forthpantry.org.uk',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    },
    async getServices() {
      return [];
    },
    async getServiceBySlug() {
      return null;
    },
    async getEvents() {
      return [];
    },
    async getEventBySlug() {
      return null;
    },
    async getNews() {
      return [];
    },
    async getNewsBySlug() {
      return null;
    },
    async getAppeals() {
      return [];
    },
    async getAppealBySlug() {
      return null;
    },
    async getTeam() {
      return [];
    },
    async getPolicies() {
      return [];
    },
    async getPages() {
      return [];
    },
    async getPageBySlug() {
      return null;
    },
  };
  return () => client;
}

describe('Admin REST API, Same-Origin Live Preview & Static SPA Serving', () => {
  const cipher = createSecretCipher(TEST_KEK);
  let tmpRoot = '';
  let distDir = '';
  let outsideSecretFile = '';

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kist-customiser-test-'));
    distDir = path.join(tmpRoot, 'dist');
    fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(distDir, 'index.html'),
      '<!doctype html><html><head><title>Kist Sites Customiser</title></head><body><div id="root"></div></body></html>',
    );
    fs.writeFileSync(
      path.join(distDir, 'assets', 'app-abc123.js'),
      'console.log("customiser");',
    );
    outsideSecretFile = path.join(tmpRoot, 'package.json');
    fs.writeFileSync(outsideSecretFile, '{"secret":"do-not-leak"}');
    fs.symlinkSync(outsideSecretFile, path.join(distDir, 'assets', 'escape.json'));
  });

  afterAll(() => {
    if (tmpRoot) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  function buildFixture(opts?: {
    fetchImpl?: typeof fetch;
    dnsResolver?: DnsResolver;
    adminAuthMiddleware?: Parameters<typeof createApp>[0]['adminAuthMiddleware'];
  }) {
    const now = new Date();
    const initialSite: SiteRow = {
      id: 'site-1',
      subdomain: 'forth-pantry',
      kistBaseUrl: 'https://cms.kistcms.org.uk',
      kistSpaceSlug: 'forth-pantry',
      kistDeliveryKeyEnc: cipher.encrypt('kist_live_delivery_secret_123'),
      kistPreviewKeyEnc: cipher.encrypt('kist_live_preview_secret_456'),
      kistWebhookSecretEnc: cipher.encrypt('whsec_secret_789'),
      defaultLocale: 'en-GB',
      enabledLocales: ['en-GB', 'gd'],
      themeConfig: { ...DEFAULT_THEME_CONFIG },
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const { store, sites, domains } = makeInMemoryStore(initialSite);
    const domainProvider = createMockDomainProvider();

    const app = createApp({
      controlHost: CONTROL_HOST,
      subdomainSuffix: SUBDOMAIN_SUFFIX,
      previewSigningSecret: TEST_PREVIEW_SECRET,
      isProduction: false,
      store,
      cipher,
      purger: createNoopPurger(),
      domainProvider,
      fallbackOrigin: FALLBACK_ORIGIN,
      dnsResolver: opts?.dnsResolver,
      adminAuthMiddleware: opts?.adminAuthMiddleware ?? (async (_c, next) => next()),
      customiserDistDir: distDir,
      createContentClient: makeFakeContentClient(),
      fetchImpl: opts?.fetchImpl,
    });

    return { app, store, sites, domains, domainProvider };
  }

  it('lists and retrieves sanitized site DTOs without leaking encrypted or decrypted keys', async () => {
    const { app } = buildFixture();

    const listRes = await app.request('http://sites.kistcms.org.uk/_admin/api/sites', {
      headers: { Host: CONTROL_HOST },
    });
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain('kistDeliveryKeyEnc');
    expect(listText).not.toContain('kistPreviewKeyEnc');
    expect(listText).not.toContain('kistWebhookSecretEnc');
    expect(listText).not.toContain('kist_live_delivery_secret_123');
    expect(listText).not.toContain('whsec_secret_789');

    const listJson = JSON.parse(listText) as { sites: Array<Record<string, unknown>> };
    expect(listJson.sites).toHaveLength(1);
    expect(listJson.sites[0]?.hasDeliveryKey).toBe(true);
    expect(listJson.sites[0]?.canonicalHost).toBe('forth-pantry.kistsites.org.uk');

    const detailRes = await app.request('http://sites.kistcms.org.uk/_admin/api/sites/site-1', {
      headers: { Host: CONTROL_HOST },
    });
    expect(detailRes.status).toBe(200);
    const detailText = await detailRes.text();
    expect(detailText).not.toContain('kistDeliveryKeyEnc');
    expect(detailText).not.toContain('kist_live_delivery_secret_123');

    const detailJson = JSON.parse(detailText) as {
      themes: Array<Record<string, unknown>>;
      registrars: unknown[];
      contrastReport: { primary: { valid: boolean } };
    };
    expect(detailJson.themes).toHaveLength(3);
    expect(detailJson.themes[0]).not.toHaveProperty('css');
    expect(detailJson.registrars).toHaveLength(6);
    expect(detailJson.contrastReport.primary.valid).toBe(true);
  });

  it('enforces server-side WCAG 2.1 AA contrast guardrail on PUT /theme, rejects unsafe nav URLs, and evicts tenantCache on save', async () => {
    const { app } = buildFixture();

    // Prime tenantCache by requesting tenant homepage
    const beforeHtml = await (
      await app.request('http://forth-pantry.kistsites.org.uk/', {
        headers: { Host: 'forth-pantry.kistsites.org.uk' },
      })
    ).text();
    expect(beforeHtml).toContain('data-theme="cairn"');

    // Low-contrast primary colour -> 422
    const badPrimary = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/theme',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...DEFAULT_THEME_CONFIG,
          primaryColor: '#FFFF00',
        }),
      },
    );
    expect(badPrimary.status).toBe(422);
    const badPrimaryJson = (await badPrimary.json()) as { field: string; contrast: { valid: boolean } };
    expect(badPrimaryJson.field).toBe('primaryColor');
    expect(badPrimaryJson.contrast.valid).toBe(false);

    // Low-contrast accent colour -> 422
    const badAccent = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/theme',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...DEFAULT_THEME_CONFIG,
          primaryColor: '#1B4D3E',
          accentColor: '#E5E7EB',
        }),
      },
    );
    expect(badAccent.status).toBe(422);
    const badAccentJson = (await badAccent.json()) as { field: string };
    expect(badAccentJson.field).toBe('accentColor');

    // Unsafe navItems URL -> 422
    const badNav = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/theme',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...DEFAULT_THEME_CONFIG,
          navItems: [
            { id: 'xss', href: 'javascript:alert(1)', labels: { 'en-GB': 'Click' } },
          ],
        }),
      },
    );
    expect(badNav.status).toBe(422);

    // Valid AA/AAA Civic save -> 200 and evicts tenantCache
    const okRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/theme',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...DEFAULT_THEME_CONFIG,
          themeId: 'civic',
          primaryColor: '#0B3D91',
          accentColor: '#7A2021',
          headerWordmark: 'Forth Pantry Civic',
          footerNote: 'Registered Scottish Charity SC049999',
        }),
      },
    );
    expect(okRes.status).toBe(200);

    // Immediately requesting tenant homepage should reflect updated theme (cache evicted)
    const afterHtml = await (
      await app.request('http://forth-pantry.kistsites.org.uk/', {
        headers: { Host: 'forth-pantry.kistsites.org.uk' },
      })
    ).text();
    expect(afterHtml).toContain('data-theme="civic"');
    expect(afterHtml).toContain('Forth Pantry Civic');
  });

  it('pre-flight validates Kist API keys before encrypting and persisting', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const auth = headers.get('Authorization');
      calls.push({ url, auth });
      if (auth === 'Bearer valid_new_delivery_key') {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    };

    const { app, sites } = buildFixture({ fetchImpl: mockFetch });
    const originalEnc = sites.get('site-1')!.kistDeliveryKeyEnc;

    // Invalid key -> 422 and DB unchanged
    const failRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/keys',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryKey: 'bad_key' }),
      },
    );
    expect(failRes.status).toBe(422);
    expect(sites.get('site-1')!.kistDeliveryKeyEnc).toBe(originalEnc);

    // Valid key -> 200, encrypted & stored
    const okRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/keys',
      {
        method: 'PUT',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({ deliveryKey: 'valid_new_delivery_key' }),
      },
    );
    expect(okRes.status).toBe(200);
    expect(calls.some((c) => c.url.includes('/api/v1/spaces/forth-pantry/content-types'))).toBe(
      true,
    );
    const updatedEnc = sites.get('site-1')!.kistDeliveryKeyEnc;
    expect(updatedEnc).not.toBe(originalEnc);
    expect(cipher.decrypt(updatedEnc)).toBe('valid_new_delivery_key');
  });

  it('handles full custom domains lifecycle: add, DNS verify transitions, canonical toggle, delete, and registrar guides', async () => {
    let dnsCnameTargets: string[] = [];
    let dnsTxtRecords: string[][] = [];

    const resolver: DnsResolver = {
      async resolveCname() {
        return dnsCnameTargets;
      },
      async resolveTxt() {
        return dnsTxtRecords;
      },
    };

    const { app, domainProvider } = buildFixture({ dnsResolver: resolver });

    // Reject platform subdomain
    const badHost = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains',
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: 'foo.kistsites.org.uk' }),
      },
    );
    expect(badHost.status).toBe(422);

    // Add valid domain
    const addRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains',
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: 'www.forthpantry.org.uk', registrarId: 'mythic-beasts' }),
      },
    );
    expect(addRes.status).toBe(201);
    const addJson = (await addRes.json()) as {
      domain: CustomDomainRow;
      instructions: { registrar: { id: string } };
      volunteerEmail: { subject: string };
    };
    const domainId = addJson.domain.id;
    expect(addJson.instructions.registrar.id).toBe('mythic-beasts');
    expect(addJson.volunteerEmail.subject).toContain('www.forthpantry.org.uk');

    // Duplicate domain -> 409
    const dupRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains',
      {
        method: 'POST',
        headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostname: 'www.forthpantry.org.uk' }),
      },
    );
    expect(dupRes.status).toBe(409);

    // Canonical before active -> 422
    const earlyCanonical = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}/canonical`,
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(earlyCanonical.status).toBe(422);

    // Verify 1: waiting_dns
    const v1 = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}/verify`,
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(v1.status).toBe(200);
    expect(((await v1.json()) as { verification: { status: string } }).verification.status).toBe(
      'waiting_dns',
    );

    // Verify 2: DNS configured -> issuing_ssl
    dnsCnameTargets = [FALLBACK_ORIGIN];
    dnsTxtRecords = [[addJson.domain.verificationTxtValue!]];
    const v2 = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}/verify`,
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(v2.status).toBe(200);
    expect(((await v2.json()) as { verification: { status: string } }).verification.status).toBe(
      'issuing_ssl',
    );

    // Verify 3: Provider activates SSL -> active
    domainProvider.setStatus(addJson.domain.cloudflareHostnameId!, {
      status: 'active',
      sslStatus: 'active',
    });
    const v3 = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}/verify`,
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(v3.status).toBe(200);
    const v3Json = (await v3.json()) as {
      domain: CustomDomainRow;
      verification: { status: string };
    };
    expect(v3Json.verification.status).toBe('active');
    expect(v3Json.domain.status).toBe('active');

    // Canonical now succeeds -> 200
    const okCanonical = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}/canonical`,
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(okCanonical.status).toBe(200);
    expect(((await okCanonical.json()) as { domain: CustomDomainRow }).domain.isCanonical).toBe(
      true,
    );

    // Registrar guide endpoint
    const regRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/registrars?hostname=www.forthpantry.org.uk&registrarId=123-reg',
      { headers: { Host: CONTROL_HOST } },
    );
    expect(regRes.status).toBe(200);
    const regJson = (await regRes.json()) as {
      registrars: unknown[];
      guide: { registrar: { id: string } };
      volunteerEmail: { body: string };
    };
    expect(regJson.registrars).toHaveLength(6);
    expect(regJson.guide.registrar.id).toBe('123-reg');
    expect(regJson.volunteerEmail.body).toContain(FALLBACK_ORIGIN);

    // Delete domain -> provider cleaned up
    const delRes = await app.request(
      `http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains/${domainId}`,
      { method: 'DELETE', headers: { Host: CONTROL_HOST } },
    );
    expect(delRes.status).toBe(200);
    expect(domainProvider.listRecords()).toHaveLength(0);
  });

  it('issues valid 15m preview tokens and renders same-origin live preview with draft overrides and frame-ancestors self', async () => {
    const { app } = buildFixture();

    const tokenRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/api/sites/site-1/preview-token',
      { method: 'POST', headers: { Host: CONTROL_HOST } },
    );
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as {
      token: string;
      expiresInSeconds: number;
      url: string;
    };
    expect(tokenJson.expiresInSeconds).toBe(900);
    expect(verifyPreviewToken(TEST_PREVIEW_SECRET, tokenJson.token, 'site-1')).toBe(true);
    expect(tokenJson.url).toContain('https://forth-pantry.kistsites.org.uk/_preview/enter?token=');

    const previewRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/preview/site-1?themeId=beacon&primaryColor=%237A2021&headerWordmark=Draft%20Beacon%20Title&footerNote=Draft%20Footer',
      { headers: { Host: CONTROL_HOST } },
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('Cache-Control')).toContain('no-store');
    expect(previewRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(previewRes.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'self'");

    const previewHtml = await previewRes.text();
    expect(previewHtml).toContain('data-theme="beacon"');
    expect(previewHtml).toContain('Draft Beacon Title');
    expect(previewHtml).toContain('Draft Footer');

    // Public tenant route MUST still enforce frame-ancestors 'none'
    const publicRes = await app.request('http://forth-pantry.kistsites.org.uk/', {
      headers: { Host: 'forth-pantry.kistsites.org.uk' },
    });
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  });

  it('enforces control plane only (404 on tenant hosts) and supports optional adminAuthMiddleware seam', async () => {
    const { app } = buildFixture();

    for (const reqPath of ['/_admin/api/sites', '/_admin/preview/site-1', '/_admin']) {
      const res = await app.request(`http://forth-pantry.kistsites.org.uk${reqPath}`, {
        headers: { Host: 'forth-pantry.kistsites.org.uk' },
      });
      expect(res.status).toBe(404);
    }

    // Optional authMiddleware blocks unauthenticated requests on control plane
    const { app: authedApp } = buildFixture({
      adminAuthMiddleware: async (c, next) => {
        if (c.req.header('x-test-auth') !== 'ok') {
          return c.json({ error: 'Unauthorized' }, 401);
        }
        return next();
      },
    });

    const unauthApi = await authedApp.request('http://sites.kistcms.org.uk/_admin/api/sites', {
      headers: { Host: CONTROL_HOST },
    });
    expect(unauthApi.status).toBe(401);

    const unauthPreview = await authedApp.request(
      'http://sites.kistcms.org.uk/_admin/preview/site-1',
      { headers: { Host: CONTROL_HOST } },
    );
    expect(unauthPreview.status).toBe(401);

    const authApi = await authedApp.request('http://sites.kistcms.org.uk/_admin/api/sites', {
      headers: { Host: CONTROL_HOST, 'x-test-auth': 'ok' },
    });
    expect(authApi.status).toBe(200);
  });

  it('serves static SPA safely with immutable assets, SPA fallback, and traversal/symlink rejection', async () => {
    const { app } = buildFixture();

    // Root SPA shell
    const indexRes = await app.request('http://sites.kistcms.org.uk/_admin', {
      headers: { Host: CONTROL_HOST },
    });
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get('Cache-Control')).toBe('no-cache');
    expect(indexRes.headers.get('Content-Security-Policy')).toContain("frame-src 'self'");
    expect(await indexRes.text()).toContain('Kist Sites Customiser');

    // Client-side route fallback
    const spaRouteRes = await app.request('http://sites.kistcms.org.uk/_admin/sites/site-1', {
      headers: { Host: CONTROL_HOST },
    });
    expect(spaRouteRes.status).toBe(200);
    expect(await spaRouteRes.text()).toContain('Kist Sites Customiser');

    // Hashed asset -> immutable
    const assetRes = await app.request(
      'http://sites.kistcms.org.uk/_admin/assets/app-abc123.js',
      { headers: { Host: CONTROL_HOST } },
    );
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(assetRes.headers.get('Content-Type')).toContain('application/javascript');

    // Missing asset -> 404 (NOT index.html)
    const missingAsset = await app.request(
      'http://sites.kistcms.org.uk/_admin/assets/missing.js',
      { headers: { Host: CONTROL_HOST } },
    );
    expect(missingAsset.status).toBe(404);

    // Path traversal attempts -> rejected (400/404, never leaks package.json)
    for (const evilPath of [
      '/_admin/..%2fpackage.json',
      '/_admin/../package.json',
      '/_admin/assets/escape.json',
    ]) {
      const evilRes = await app.request(`http://sites.kistcms.org.uk${evilPath}`, {
        headers: { Host: CONTROL_HOST },
      });
      expect([400, 404]).toContain(evilRes.status);
      expect(await evilRes.text()).not.toContain('do-not-leak');
    }
  });

  it('hardens CSP boundaries: non-200/traversal preview routes and tenant-host /_admin routes never leak frame-ancestors self or unsafe-inline', async () => {
    const { app } = buildFixture();

    // Control-plane preview 404 & traversal must emit frame-ancestors 'none' and no 'unsafe-inline'
    for (const previewPath of ['/_admin/preview/..%2f', '/_admin/preview/nonexistent']) {
      const res = await app.request(`http://sites.kistcms.org.uk${previewPath}`, {
        headers: { Host: CONTROL_HOST },
      });
      expect([400, 404]).toContain(res.status);
      const csp = res.headers.get('Content-Security-Policy') ?? '';
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("frame-ancestors 'self'");
      expect(csp).not.toContain("'unsafe-inline'");
    }

    // Tenant host /_admin and /_admin/preview/site-1 must emit frame-ancestors 'none' and no 'unsafe-inline'
    for (const tenantPath of ['/_admin', '/_admin/preview/site-1']) {
      const res = await app.request(`http://forth-pantry.kistsites.org.uk${tenantPath}`, {
        headers: { Host: 'forth-pantry.kistsites.org.uk' },
      });
      expect(res.status).toBe(404);
      const csp = res.headers.get('Content-Security-Policy') ?? '';
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("frame-ancestors 'self'");
      expect(csp).not.toContain("'unsafe-inline'");
    }
  });

  it('rejects malformed custom domains (commas, ports, IPv4, .localhost) with 422 without calling domainProvider.registerHostname', async () => {
    const { app, domainProvider } = buildFixture();
    let registerCalls = 0;
    const origRegister = domainProvider.registerHostname.bind(domainProvider);
    domainProvider.registerHostname = async (hostname: string) => {
      registerCalls++;
      return origRegister(hostname);
    };

    const invalidHostnames = [
      'comma.org.uk,evil.com',
      'withport.org.uk:8080',
      '192.168.1.1',
      '10.0.0.1',
      'foo.localhost',
    ];

    for (const hostname of invalidHostnames) {
      const res = await app.request(
        'http://sites.kistcms.org.uk/_admin/api/sites/site-1/domains',
        {
          method: 'POST',
          headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostname }),
        },
      );
      expect(res.status).toBe(422);
    }

    expect(registerCalls).toBe(0);
    expect(domainProvider.listRecords()).toHaveLength(0);
  });

  it('rejects borderline WCAG 2.1 AA rounding-bypass colours (#006cf0 and #707376 on Cairn #FAF8F5) with 422 without mutating DB', async () => {
    const { app, sites } = buildFixture();
    const initialPrimary = sites.get('site-1')!.themeConfig.primaryColor;

    for (const borderlineHex of ['#006cf0', '#707376']) {
      const res = await app.request(
        'http://sites.kistcms.org.uk/_admin/api/sites/site-1/theme',
        {
          method: 'PUT',
          headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...DEFAULT_THEME_CONFIG,
            themeId: 'cairn',
            primaryColor: borderlineHex,
          }),
        },
      );
      expect(res.status).toBe(422);
      const json = (await res.json()) as {
        field: string;
        contrast: { valid: boolean; level: string; ratioOnSurface: number };
      };
      expect(json.field).toBe('primaryColor');
      expect(json.contrast.valid).toBe(false);
      expect(json.contrast.level).toBe('FAIL');
      expect(json.contrast.ratioOnSurface).toBe(4.49);
      expect(sites.get('site-1')!.themeConfig.primaryColor).toBe(initialPrimary);
    }
  });
});
