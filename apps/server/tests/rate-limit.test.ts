import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import type { SiteStore } from '../src/db/index.js';
import { createRateLimitMiddleware } from '../src/middleware/rate-limit.js';

const TEST_KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const CONTROL_HOST = 'sites.kistcms.org.uk';
const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';

function makeStubStore(): SiteStore {
  return {
    async ping() {
      return true;
    },
    async findById() {
      return null;
    },
    async findBySubdomain() {
      return null;
    },
    async findByCustomDomain() {
      return null;
    },
    async findBySpaceSlug() {
      return null;
    },
    async listSites() {
      return [];
    },
    async createSite() {
      throw new Error('not used');
    },
    async updateSiteThemeConfig() {
      return null;
    },
    async updateSiteKistKeys() {
      return null;
    },
    async deleteSite() {
      return false;
    },
    async listCustomDomains() {
      return [];
    },
    async getCustomDomain() {
      return null;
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

describe('Phase 4B In-App IP Token-Bucket Rate Limiter', () => {
  it('allows up to capacity, returns 429 + Retry-After when exhausted, refills over time, and isolates IPs', async () => {
    let clockMs = 1_000_000;
    const app = new Hono();
    app.use(
      '/limited',
      createRateLimitMiddleware({
        bucket: 'test',
        capacity: 2,
        refillPerSecond: 0.5, // 1 token every 2 seconds
        nowMs: () => clockMs,
      }),
    );
    app.get('/limited', (c) => c.json({ ok: true }));

    // IP 1: 2 requests succeed
    expect(
      (await app.request('http://localhost/limited', { headers: { 'cf-connecting-ip': '198.51.100.1' } }))
        .status,
    ).toBe(200);
    expect(
      (await app.request('http://localhost/limited', { headers: { 'cf-connecting-ip': '198.51.100.1' } }))
        .status,
    ).toBe(200);

    // IP 1: 3rd request immediately hits 429 with Retry-After >= 2
    const blocked = await app.request('http://localhost/limited', {
      headers: { 'cf-connecting-ip': '198.51.100.1' },
    });
    expect(blocked.status).toBe(429);
    const retryAfter = Number.parseInt(blocked.headers.get('retry-after') ?? '0', 10);
    expect(retryAfter).toBeGreaterThanOrEqual(2);
    expect(await blocked.json()).toEqual({ error: 'Too many requests' });

    // IP 2 is isolated and still allowed
    expect(
      (await app.request('http://localhost/limited', { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } }))
        .status,
    ).toBe(200);

    // Advance clock by 2 seconds -> IP 1 refills 1 token and succeeds
    clockMs += 2_000;
    expect(
      (await app.request('http://localhost/limited', { headers: { 'cf-connecting-ip': '198.51.100.1' } }))
        .status,
    ).toBe(200);
  });

  it('enforces rate limiting on /_webhooks/kist, /auth/*, /_preview/enter, and /api/v1/provision in createApp()', async () => {
    const clockMs = 2_000_000;
    const app = createApp({
      controlHost: CONTROL_HOST,
      subdomainSuffix: SUBDOMAIN_SUFFIX,
      previewSigningSecret: TEST_PREVIEW_SECRET,
      isProduction: false,
      store: makeStubStore(),
      cipher: createSecretCipher(TEST_KEK),
      purger: createNoopPurger(),
      rateLimit: {
        webhooks: { capacity: 1, refillPerSecond: 0.1, nowMs: () => clockMs },
        auth: { capacity: 1, refillPerSecond: 0.1, nowMs: () => clockMs },
        preview: { capacity: 1, refillPerSecond: 0.1, nowMs: () => clockMs },
        provision: { capacity: 1, refillPerSecond: 0.1, nowMs: () => clockMs },
      },
    });

    const ipHeaders = { Host: CONTROL_HOST, 'cf-connecting-ip': '198.51.100.55' };

    // 1. /_webhooks/kist
    expect(
      (await app.request(`https://${CONTROL_HOST}/_webhooks/kist`, { method: 'POST', headers: ipHeaders }))
        .status,
    ).not.toBe(429);
    expect(
      (await app.request(`https://${CONTROL_HOST}/_webhooks/kist`, { method: 'POST', headers: ipHeaders }))
        .status,
    ).toBe(429);

    // 2. /auth/*
    expect(
      (await app.request(`https://${CONTROL_HOST}/auth/me`, { headers: ipHeaders })).status,
    ).not.toBe(429);
    expect(
      (await app.request(`https://${CONTROL_HOST}/auth/me`, { headers: ipHeaders })).status,
    ).toBe(429);

    // 3. /_preview/enter
    expect(
      (await app.request(`https://${CONTROL_HOST}/_preview/enter`, { headers: ipHeaders })).status,
    ).not.toBe(429);
    expect(
      (await app.request(`https://${CONTROL_HOST}/_preview/enter`, { headers: ipHeaders })).status,
    ).toBe(429);

    // 4. /api/v1/provision
    expect(
      (await app.request(`https://${CONTROL_HOST}/api/v1/provision`, { method: 'POST', headers: ipHeaders }))
        .status,
    ).not.toBe(429);
    expect(
      (await app.request(`https://${CONTROL_HOST}/api/v1/provision`, { method: 'POST', headers: ipHeaders }))
        .status,
    ).toBe(429);
  });
});
