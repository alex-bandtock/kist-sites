import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import {
  computeCanonicalHost,
  type ResolvedSiteRecord,
  type SiteStore,
} from '../src/db/index.js';
import {
  DEFAULT_THEME_CONFIG,
  type CustomDomainRow,
  type SiteRow,
} from '../src/db/schema.js';
import type { DomainProvider } from '../src/domains/provider.js';

const TEST_KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const TEST_PROVISION_SECRET = 'kist-sites-provisioning-bearer-secret-32+chars!';
const CONTROL_HOST = 'sites.kistcms.org.uk';
const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';

function makeInMemoryStore() {
  const sites = new Map<string, SiteRow>();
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

  const store: SiteStore = {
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
      for (const [id, d] of domains.entries()) {
        if (d.siteId === siteId) domains.delete(id);
      }
      return sites.delete(siteId);
    },
    async listCustomDomains(siteId) {
      return [...domains.values()].filter((d) => d.siteId === siteId);
    },
    async getCustomDomain(siteId, domainId) {
      const d = domains.get(domainId);
      return d && d.siteId === siteId ? d : null;
    },
    async createCustomDomain(input) {
      const now = new Date();
      const row: CustomDomainRow = {
        id: crypto.randomUUID(),
        siteId: input.siteId,
        hostname: input.hostname,
        isCanonical: input.isCanonical ?? false,
        status: input.status ?? 'pending',
        cloudflareHostnameId: input.cloudflareHostnameId ?? null,
        sslStatus: input.sslStatus ?? 'pending',
        verificationTxtName: input.verificationTxtName ?? null,
        verificationTxtValue: input.verificationTxtValue ?? null,
        lastCheckedAt: input.lastCheckedAt ?? null,
        lastError: input.lastError ?? null,
        dnsVerifiedAt: input.dnsVerifiedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      domains.set(row.id, row);
      return row;
    },
    async updateCustomDomain() {
      return null;
    },
    async setCanonicalCustomDomain() {
      return null;
    },
    async deleteCustomDomain(siteId, domainId) {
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

describe('Phase 4B Provisioning & Offboarding API (/api/v1/provision)', () => {
  const cipher = createSecretCipher(TEST_KEK);

  function buildFixture(opts?: { provisioningSecret?: string }) {
    const { store, sites, domains } = makeInMemoryStore();
    const deleteHostname = vi.fn(async (_id: string) => ({ ok: true }));
    const domainProvider: DomainProvider = {
      async registerHostname(hostname) {
        return {
          providerHostnameId: `cf_${hostname}`,
          status: 'pending',
          sslStatus: 'pending_validation',
        };
      },
      async getHostnameStatus() {
        return { status: 'active', sslStatus: 'active' };
      },
      deleteHostname,
    };

    const app = createApp({
      controlHost: CONTROL_HOST,
      subdomainSuffix: SUBDOMAIN_SUFFIX,
      previewSigningSecret: TEST_PREVIEW_SECRET,
      provisioningSecret:
        opts && 'provisioningSecret' in opts ? opts.provisioningSecret : TEST_PROVISION_SECRET,
      isProduction: false,
      store,
      cipher,
      purger: createNoopPurger(),
      domainProvider,
    });

    return { app, store, sites, domains, deleteHostname };
  }

  const validPayload = {
    subdomain: 'forth-pantry',
    kistBaseUrl: 'https://cms.kistcms.org.uk/',
    kistSpaceSlug: 'forth-pantry',
    deliveryKey: 'crn_live_delivery_key_123',
    previewKey: 'crn_prev_preview_key_456',
    webhookSecret: 'whsec_charity_789',
  };

  it('returns 501 when unconfigured and 401 for missing or wrong Bearer token', async () => {
    const unconfigured = buildFixture({ provisioningSecret: undefined });
    const res501 = await unconfigured.app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });
    expect(res501.status).toBe(501);

    const { app } = buildFixture();
    const missingAuth = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: { Host: CONTROL_HOST, 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: 'Bearer wrong-token-value',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });
    expect(wrongAuth.status).toBe(401);
  });

  it('provisions a new site (201) with encrypted keys, supports idempotent updates (200), and rejects subdomain conflicts (409) and invalid payloads (400)', async () => {
    const { app, sites } = buildFixture();

    const createRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      siteId: string;
      subdomain: string;
      url: string;
      status: string;
    };
    expect(createdJson).toMatchObject({
      subdomain: 'forth-pantry',
      url: `https://forth-pantry.${SUBDOMAIN_SUFFIX}`,
      status: 'provisioned',
    });

    const stored = sites.get(createdJson.siteId);
    expect(stored).toBeDefined();
    expect(stored!.kistBaseUrl).toBe('https://cms.kistcms.org.uk');
    expect(cipher.decrypt(stored!.kistDeliveryKeyEnc)).toBe('crn_live_delivery_key_123');
    expect(cipher.decrypt(stored!.kistPreviewKeyEnc)).toBe('crn_prev_preview_key_456');
    expect(cipher.decrypt(stored!.kistWebhookSecretEnc)).toBe('whsec_charity_789');

    // Idempotent re-provision updates keys and returns 200
    const updateRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        deliveryKey: 'crn_live_rotated_key_999',
      }),
    });
    expect(updateRes.status).toBe(200);
    expect(cipher.decrypt(sites.get(createdJson.siteId)!.kistDeliveryKeyEnc)).toBe(
      'crn_live_rotated_key_999',
    );

    // Different spaceSlug attempting to take the same subdomain -> 409
    const conflictRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        kistSpaceSlug: 'another-charity',
      }),
    });
    expect(conflictRes.status).toBe(409);

    // Reserved subdomain -> 400
    const reservedRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        subdomain: 'admin',
        kistSpaceSlug: 'admin-charity',
      }),
    });
    expect(reservedRes.status).toBe(400);

    // Non-http(s) kistBaseUrl -> 400
    const badUrlRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        subdomain: 'good-sub',
        kistSpaceSlug: 'good-sub',
        kistBaseUrl: 'ftp://cms.kistcms.org.uk',
      }),
    });
    expect(badUrlRes.status).toBe(400);

    // Uppercase subdomain -> 400 (must not silently lowercase)
    const upperRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        subdomain: 'UPPER',
        kistSpaceSlug: 'upper-charity',
      }),
    });
    expect(upperRes.status).toBe(400);

    // 1-char subdomain -> 400 (must be 2..63 chars)
    const singleCharRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...validPayload,
        subdomain: 'a',
        kistSpaceSlug: 'single-char-charity',
      }),
    });
    expect(singleCharRes.status).toBe(400);
  });

  it('offboards via DELETE /api/v1/provision/:spaceSlug, removes Cloudflare hostnames, evicts cache, and returns 404 on unknown space or tenant host', async () => {
    const { app, store, sites, deleteHostname } = buildFixture();

    // Provision site
    const createRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });
    const { siteId } = (await createRes.json()) as { siteId: string };

    // Attach a custom domain with a Cloudflare hostname ID
    await store.createCustomDomain({
      siteId,
      hostname: 'www.forthpantry.org.uk',
      status: 'active',
      isCanonical: true,
      cloudflareHostnameId: 'cf-hostname-123',
      sslStatus: 'active',
    });

    // Tenant host must receive 404 on /api/v1/provision
    const tenantHostRes = await app.request(`https://forth-pantry.${SUBDOMAIN_SUFFIX}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: `forth-pantry.${SUBDOMAIN_SUFFIX}`,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });
    expect(tenantHostRes.status).toBe(404);

    // Delete site
    const delRes = await app.request(`https://${CONTROL_HOST}/api/v1/provision/forth-pantry`, {
      method: 'DELETE',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
      },
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true, deletedSpaceSlug: 'forth-pantry' });
    expect(deleteHostname).toHaveBeenCalledWith('cf-hostname-123');
    expect(sites.has(siteId)).toBe(false);

    // Deleting unknown space returns 404
    const missingDel = await app.request(`https://${CONTROL_HOST}/api/v1/provision/forth-pantry`, {
      method: 'DELETE',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
      },
    });
    expect(missingDel.status).toBe(404);
  });

  it('reports hosted status via GET /api/v1/provision/:spaceSlug', async () => {
    const { app } = buildFixture();

    const before = await app.request(`https://${CONTROL_HOST}/api/v1/provision/forth-pantry`, {
      method: 'GET',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
      },
    });
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ hosted: false, site: null });

    await app.request(`https://${CONTROL_HOST}/api/v1/provision`, {
      method: 'POST',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validPayload),
    });

    const after = await app.request(`https://${CONTROL_HOST}/api/v1/provision/forth-pantry`, {
      method: 'GET',
      headers: {
        Host: CONTROL_HOST,
        Authorization: `Bearer ${TEST_PROVISION_SECRET}`,
      },
    });
    expect(after.status).toBe(200);
    const json = (await after.json()) as {
      hosted: boolean;
      site: { subdomain: string; canonicalHost: string; url: string } | null;
    };
    expect(json.hosted).toBe(true);
    expect(json.site).toMatchObject({
      subdomain: 'forth-pantry',
      canonicalHost: `forth-pantry.${SUBDOMAIN_SUFFIX}`,
      url: `https://forth-pantry.${SUBDOMAIN_SUFFIX}`,
    });
  });
});

