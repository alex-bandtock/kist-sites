import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createNoopPurger } from '../src/cache/purger.js';
import { createSecretCipher } from '../src/crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../src/db/index.js';
import { DEFAULT_THEME_CONFIG } from '../src/db/schema.js';
import { buildProxiedMediaUrl } from '../src/kist/blueprinted.js';

const KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function makeMediaApp(fetchImpl: typeof fetch) {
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
      enabledLocales: ['en-GB'],
      themeConfig: DEFAULT_THEME_CONFIG,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    customDomains: [],
    canonicalHost: 'forth-pantry.kistsites.org.uk',
  };

  const store: SiteStore = {
    ping: async () => true,
    findById: async () => record,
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
      throw new Error('not implemented');
    },
    updateCustomDomain: async () => null,
    setCanonicalCustomDomain: async () => null,
    deleteCustomDomain: async () => false,
    recordWebhookDelivery: async () => 'recorded',
  };

  return createApp({
    controlHost: 'sites.kistcms.org.uk',
    subdomainSuffix: 'kistsites.org.uk',
    previewSigningSecret: PREVIEW_SECRET,
    isProduction: false,
    store,
    cipher,
    purger: createNoopPurger(),
    fetchImpl,
  });
}

describe('First-party media proxy (/_media/:assetId)', () => {
  it('sends fm (NOT format) upstream and forwards w, h, fit, q, v while ignoring invalid values', async () => {
    const requestedUrls: URL[] = [];
    const app = makeMediaApp(async (input) => {
      requestedUrls.push(new URL(typeof input === 'string' ? input : input.toString()));
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          'Content-Type': 'image/webp',
          ETag: '"etag-img-1"',
        },
      });
    });

    const res = await app.request(
      'https://forth-pantry.kistsites.org.uk/_media/asset-123?w=800&h=600&fit=cover&fmt=webp&q=85&v=2026-01-15T10:30:00Z',
      { headers: { Host: 'forth-pantry.kistsites.org.uk' } },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('etag')).toBe('"etag-img-1"');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(requestedUrls).toHaveLength(1);

    const upstream = requestedUrls[0]!;
    expect(upstream.pathname).toBe('/api/media/forth-community-pantry/asset-123');
    expect(upstream.searchParams.get('fm')).toBe('webp');
    expect(upstream.searchParams.get('format')).toBeNull();
    expect(upstream.searchParams.get('w')).toBe('800');
    expect(upstream.searchParams.get('h')).toBe('600');
    expect(upstream.searchParams.get('fit')).toBe('cover');
    expect(upstream.searchParams.get('q')).toBe('85');
    expect(upstream.searchParams.get('v')).toBe('2026-01-15T10:30:00Z');

    // Invalid params should be ignored (not forwarded upstream)
    const resInvalid = await app.request(
      'https://forth-pantry.kistsites.org.uk/_media/asset-123?w=99999&h=4&fit=stretch&fm=svg&q=999&v=bad%20space',
      { headers: { Host: 'forth-pantry.kistsites.org.uk' } },
    );
    expect(resInvalid.status).toBe(200);
    const secondUpstream = requestedUrls[1]!;
    expect(secondUpstream.searchParams.toString()).toBe('');
  });

  it('forwards If-None-Match and returns 304 Not Modified with ETag and Cache-Control', async () => {
    let seenIfNoneMatch: string | null = null;
    const app = makeMediaApp(async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenIfNoneMatch = headers.get('if-none-match');
      return new Response(null, {
        status: 304,
        headers: {
          ETag: '"etag-abc"',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    });

    const res = await app.request('https://forth-pantry.kistsites.org.uk/_media/asset-123', {
      headers: {
        Host: 'forth-pantry.kistsites.org.uk',
        'If-None-Match': '"etag-abc"',
      },
    });

    expect(seenIfNoneMatch).toBe('"etag-abc"');
    expect(res.status).toBe(304);
    expect(res.headers.get('etag')).toBe('"etag-abc"');
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('passes through Content-Disposition for PDF policy downloads', async () => {
    const app = makeMediaApp(async () => {
      return new Response('%PDF-1.7', {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="safeguarding-policy.pdf"',
          ETag: '"etag-pdf-1"',
        },
      });
    });

    const res = await app.request('https://forth-pantry.kistsites.org.uk/_media/policy-pdf-1', {
      headers: { Host: 'forth-pantry.kistsites.org.uk' },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="safeguarding-policy.pdf"',
    );
  });

  it('buildProxiedMediaUrl includes ?v=<updatedAt> alongside transform params', () => {
    const url = buildProxiedMediaUrl(
      {
        sys: {
          id: 'asset-42',
          filename: 'hero.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 12000,
          width: 1600,
          height: 900,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-02-10T12:00:00Z',
        },
        url: 'https://cms.kistcms.org.uk/api/media/space/asset-42',
        altText: 'Community volunteers',
        isDecorative: false,
        title: null,
        description: null,
      },
      { width: 1200, height: 675, fit: 'cover', format: 'webp', quality: 82 },
    );

    expect(url).toBe(
      '/_media/asset-42?v=2026-02-10T12%3A00%3A00Z&w=1200&h=675&fit=cover&fmt=webp&q=82',
    );
  });
});
