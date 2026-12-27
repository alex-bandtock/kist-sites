import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CONTROL_HOST,
  createE2EApp,
  createTestPreviewToken,
  extractCookiePair,
  signSsoHandoffToken,
  signWebhook,
} from './helpers/harness.js';

describe('Tier 3 — Cross-Feature Pairwise Combinations', () => {
  it('Phase 1: active custom domain + multi-locale (en-GB/gd) + webhook purge hits both subdomain and custom domain across locales', async () => {
    const { request, purger, secrets } = await createE2EApp({ withForthCustomDomains: true });

    // Confirm both locales render on canonical custom domain
    const enRes = await request('/services/weekly-community-pantry', {
      host: 'www.forthpantry.org.uk',
    });
    expect(enRes.status).toBe(200);
    expect(await enRes.text()).toContain('Weekly Community Pantry');

    const gdRes = await request('/gd/services/weekly-community-pantry', {
      host: 'www.forthpantry.org.uk',
    });
    expect(gdRes.status).toBe(200);
    expect(await gdRes.text()).toContain('Pantraidh Seachdaineil na Coimhearsnachd');

    // Trigger signed webhook for support_service
    const payload = {
      id: 'evt-combo-1',
      event: 'entry.published',
      timestamp: new Date().toISOString(),
      space: { id: 'sp-forth', slug: 'forth-pantry' },
      data: { contentTypeApiId: 'support_service', slug: 'weekly-community-pantry' },
    };
    const rawBody = JSON.stringify(payload);
    const { timestamp, signature } = signWebhook({
      secret: secrets.forthWebhookSecret,
      rawBody,
    });

    const whRes = await request('/_webhooks/kist', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Kist-Timestamp': timestamp,
        'X-Kist-Signature-256': signature,
        'X-Kist-Delivery': 'deliv-combo-001',
        'X-Kist-Event': 'entry.published',
      },
      body: rawBody,
    });
    expect(whRes.status).toBe(200);

    const purged = purger.allPurgedUrls();
    // Both platform subdomain and active custom domain must be purged for both locales
    expect(purged).toContain(
      'https://forth-community-pantry.kistsites.org.uk/services/weekly-community-pantry',
    );
    expect(purged).toContain(
      'https://forth-community-pantry.kistsites.org.uk/gd/services/weekly-community-pantry',
    );
    expect(purged).toContain(
      'https://www.forthpantry.org.uk/services/weekly-community-pantry',
    );
    expect(purged).toContain(
      'https://www.forthpantry.org.uk/gd/services/weekly-community-pantry',
    );
    expect(purged).toContain('https://www.forthpantry.org.uk/sitemap.xml');
    expect(purged).toContain('https://www.forthpantry.org.uk/rss.xml');
  });

  it('Phase 1: non-canonical custom domain alias redirects public pages (301) but bypasses redirect on /_preview/enter and /_media/:assetId', async () => {
    const { request, sites } = await createE2EApp({ withForthCustomDomains: true });
    const aliasHost = 'forthpantry.org.uk';

    // Public route redirects 301 to canonical www.forthpantry.org.uk
    const homeRes = await request('/about', { host: aliasHost });
    expect(homeRes.status).toBe(301);
    expect(homeRes.headers.get('location')).toBe('https://www.forthpantry.org.uk/about');

    // /_preview/enter bypasses canonical redirect and sets preview cookie
    const token = createTestPreviewToken({ siteId: sites.forth.id });
    const previewRes = await request(
      `/_preview/enter?token=${encodeURIComponent(token)}&redirect=/about`,
      { host: aliasHost },
    );
    expect(previewRes.status).toBe(302);
    expect(previewRes.headers.get('location')).toBe('/about');
    expect(extractCookiePair(previewRes, '__kist_preview')).not.toBeNull();

    // /_media/:assetId bypasses canonical redirect and proxies bytes directly
    const mediaRes = await request('/_media/asset_forth_hero?w=400', { host: aliasHost });
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toBe('image/webp');
  });

  it('Phase 3A + 3B: theme switch (cairn -> beacon) + accessible colour + 8-block page + preview CSP vs public CSP', async () => {
    const { request, sites } = await createE2EApp();
    const now = Math.floor(Date.now() / 1000);
    const ssoToken = signSsoHandoffToken({
      payload: {
        userId: 'usr-mairi',
        email: 'mairi@forthpantry.org.uk',
        spaceId: 'sp-forth',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: now,
        exp: now + 60,
        jti: crypto.randomUUID(),
      },
    });

    const handoff = await request(`/auth/handoff?token=${encodeURIComponent(ssoToken)}`, {
      host: CONTROL_HOST,
    });
    expect(handoff.status).toBe(302);
    const sessionCookie = extractCookiePair(handoff, '__kist_admin_session');
    expect(sessionCookie).not.toBeNull();

    const patch = await request(`/_admin/api/sites/${sites.forth.id}/theme`, {
      host: CONTROL_HOST,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie!,
      },
      body: JSON.stringify({
        themeId: 'beacon',
        primaryColor: '#1B4332',
        showDonateCta: true,
        donateCtaLabel: 'Give Now',
      }),
    });
    expect(patch.status).toBe(200);

    // Live preview iframe route allows same-origin framing
    const previewRes = await request(`/_admin/preview/${sites.forth.id}`, {
      host: CONTROL_HOST,
      headers: { Cookie: sessionCookie! },
    });
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    const previewHtml = await previewRes.text();
    expect(previewHtml).toContain('data-theme="beacon"');

    // Public 8-block page strictly forbids framing and reflects updated Beacon theme
    const publicRes = await request('/community-hub', {
      host: 'forth-community-pantry.kistsites.org.uk',
    });
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    const publicHtml = await publicRes.text();
    expect(publicHtml).toContain('data-theme="beacon"');
    expect(publicHtml).toContain('Welcome to Leith Community Hub');
  });

  it('Phase 4 + 3B + 1: SSO handoff -> Admin API theme update evicts tenant cache so public SSR reflects update immediately', async () => {
    const { request, sites } = await createE2EApp();
    const tenantHost = 'forth-community-pantry.kistsites.org.uk';

    // Warm tenant cache with initial cairn theme
    const beforeRes = await request('/', { host: tenantHost });
    expect(beforeRes.status).toBe(200);

    // Authenticate via SSO and switch theme to civic
    const now = Math.floor(Date.now() / 1000);
    const token = signSsoHandoffToken({
      payload: {
        userId: 'usr-mairi',
        email: 'mairi@forthpantry.org.uk',
        spaceId: 'sp-forth',
        spaceSlug: 'forth-pantry',
        role: 'admin',
        iat: now,
        exp: now + 60,
        jti: crypto.randomUUID(),
      },
    });
    const handoff = await request(`/auth/handoff?token=${encodeURIComponent(token)}`, {
      host: CONTROL_HOST,
    });
    expect(handoff.status).toBe(302);
    const sessionCookie = extractCookiePair(handoff, '__kist_admin_session');
    expect(sessionCookie).not.toBeNull();

    const updateRes = await request(`/_admin/api/sites/${sites.forth.id}/theme`, {
      host: CONTROL_HOST,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie!,
      },
      body: JSON.stringify({
        themeId: 'civic',
        primaryColor: '#1D4E89',
        showDonateCta: true,
      }),
    });
    expect(updateRes.status).toBe(200);

    // Public SSR must immediately reflect civic (not stale cached cairn)
    const afterRes = await request('/', { host: tenantHost });
    expect(afterRes.status).toBe(200);
    const afterHtml = await afterRes.text();
    expect(afterHtml).toContain('data-theme="civic"');
  });

  it('Phase 4 + 1: self-serve provisioning -> instant subdomain SSR -> offboarding -> 404', async () => {
    const { request, secrets } = await createE2EApp();
    const newHost = 'highland-tool-library.kistsites.org.uk';

    // Before provisioning: 404
    const preRes = await request('/', { host: newHost });
    expect(preRes.status).toBe(404);

    // Provision
    const provRes = await request('/api/v1/provision', {
      host: CONTROL_HOST,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secrets.provisioningSecret}`,
      },
      body: JSON.stringify({
        subdomain: 'highland-tool-library',
        kistBaseUrl: 'https://cms.kistcms.org.uk',
        kistSpaceSlug: 'highland-tools',
        deliveryKey: 'kist_live_htl',
        previewKey: 'kist_preview_htl',
        webhookSecret: 'whsec_htl_2026',
        defaultLocale: 'en-GB',
        enabledLocales: ['en-GB', 'gd'],
      }),
    });
    expect([200, 201]).toContain(provRes.status);

    // Immediately live on subdomain
    const liveRes = await request('/', { host: newHost });
    expect(liveRes.status).toBe(200);

    // Offboard
    const delRes = await request('/api/v1/provision/highland-tools', {
      host: CONTROL_HOST,
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${secrets.provisioningSecret}`,
      },
    });
    expect(delRes.status).toBe(200);

    // Subsequent public request returns 404
    const postRes = await request('/', { host: newHost });
    expect(postRes.status).toBe(404);
  });
});
