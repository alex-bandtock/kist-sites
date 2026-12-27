import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { CachePurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG } from '../src/db/schema.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('Kist CMS webhook cache invalidation', () => {
  it('verifies HMAC, deduplicates delivery IDs, and purges localized + custom domain URLs', async () => {
    const cipher = createSecretCipher(KEK);
    const webhookSecret = 'whsec_forth_pantry_secret';
    const seenDeliveries = new Set<string>();
    const purgedBatches: string[][] = [];

    const record: ResolvedSiteRecord = {
      site: {
        id: '11111111-1111-1111-1111-111111111111',
        subdomain: 'forth-pantry',
        kistBaseUrl: 'https://cms.kistcms.org.uk',
        kistSpaceSlug: 'forth-community-pantry',
        kistDeliveryKeyEnc: cipher.encrypt('crn_live_abc'),
        kistPreviewKeyEnc: cipher.encrypt('crn_prev_xyz'),
        kistWebhookSecretEnc: cipher.encrypt(webhookSecret),
        defaultLocale: 'en-GB',
        enabledLocales: ['en-GB', 'gd'],
        themeConfig: DEFAULT_THEME_CONFIG,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      customDomains: [
        {
          id: '22222222-2222-2222-2222-222222222222',
          siteId: '11111111-1111-1111-1111-111111111111',
          hostname: 'www.forthpantry.org.uk',
          isCanonical: true,
          status: 'active',
          cloudflareHostnameId: 'cf_123',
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
      findBySubdomain: async () => record,
      findByCustomDomain: async () => record,
      findBySpaceSlug: async (slug) => (slug === 'forth-community-pantry' ? record : null),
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
      recordWebhookDelivery: async ({ deliveryId }) => {
        if (seenDeliveries.has(deliveryId)) return 'duplicate';
        seenDeliveries.add(deliveryId);
        return 'recorded';
      },
    };

    const purger: CachePurger = {
      purgeUrls: async (urls) => {
        purgedBatches.push([...urls]);
        return { provider: 'cloudflare', purgedCount: urls.length, ok: true };
      },
    };

    const app = createApp({
      controlHost: 'sites.kistcms.org.uk',
      subdomainSuffix: 'kistsites.org.uk',
      previewSigningSecret: PREVIEW_SECRET,
      isProduction: true,
      store,
      cipher,
      purger,
    });

    const ts = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      id: 'deliv-1',
      event: 'entry.published',
      timestamp: new Date().toISOString(),
      space: { id: 'sp-1', slug: 'forth-community-pantry' },
      data: { contentTypeApiId: 'event', slug: 'harvest-supper' },
    });
    const sig = `sha256=${crypto
      .createHmac('sha256', webhookSecret)
      .update(`${ts}.${body}`, 'utf8')
      .digest('hex')}`;

    const res = await app.request('https://sites.kistcms.org.uk/_webhooks/kist', {
      method: 'POST',
      headers: {
        Host: 'sites.kistcms.org.uk',
        'Content-Type': 'application/json',
        'X-Kist-Event': 'entry.published',
        'X-Kist-Delivery': 'deliv-1',
        'X-Kist-Timestamp': String(ts),
        'X-Kist-Signature-256': sig,
      },
      body,
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; purgedCount: number };
    expect(json.status).toBe('purged');
    expect(purgedBatches).toHaveLength(1);
    expect(purgedBatches[0]).toContain('https://www.forthpantry.org.uk/events/harvest-supper');
    expect(purgedBatches[0]).toContain('https://www.forthpantry.org.uk/gd/events/harvest-supper');
    expect(purgedBatches[0]).toContain('https://forth-pantry.kistsites.org.uk/events/harvest-supper');
    expect(purgedBatches[0]).toContain('https://www.forthpantry.org.uk/sitemap.xml');

    // Duplicate delivery is idempotent and does not re-purge
    const dupRes = await app.request('https://sites.kistcms.org.uk/_webhooks/kist', {
      method: 'POST',
      headers: {
        Host: 'sites.kistcms.org.uk',
        'Content-Type': 'application/json',
        'X-Kist-Event': 'entry.published',
        'X-Kist-Delivery': 'deliv-1',
        'X-Kist-Timestamp': String(ts),
        'X-Kist-Signature-256': sig,
      },
      body,
    });
    expect(dupRes.status).toBe(200);
    expect(purgedBatches).toHaveLength(1);
  });
});
