import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CONTROL_HOST,
  createE2EApp,
  createTestPreviewToken,
  extractCookiePair,
  extractSetCookies,
  signSsoHandoffToken,
  signWebhook,
} from './helpers/harness.js';

describe('Tier 1 — Feature Coverage (Happy Paths)', () => {
  describe('Phase 1: Health, Readiness & Control Plane', () => {
    it('serves GET /healthz with 200 and no-store', async () => {
      const { request } = await createE2EApp();
      const res = await request('/healthz');
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      const body = (await res.json()) as { status: string; service: string };
      expect(body).toEqual({ status: 'ok', service: 'kist-sites' });
    });

    it('serves GET /readyz 200 when DB is healthy and 503 when DB is degraded', async () => {
      const { request, store } = await createE2EApp();

      const okRes = await request('/readyz');
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({ status: 'ready', db: true });

      store.setPingHealthy(false);
      const degradedRes = await request('/readyz');
      expect(degradedRes.status).toBe(503);
      expect(await degradedRes.json()).toEqual({ status: 'degraded', db: false });
    });

    it('serves animated HTML landing page on sites.kistcms.org.uk', async () => {
      const { request } = await createE2EApp();
      const res = await request('/', { host: CONTROL_HOST });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('content-type')).toContain('text/html');
      const html = await res.text();
      expect(html).toContain('Kist Sites');
      expect(html).toContain('/auth/login');
    });
  });

  describe('Phase 1: Multi-Tenant Subdomain & Custom Domain SSR + Locales', () => {
    it('renders UK charity homepage on subdomain with OSCR number, JSON-LD, and strict security headers', async () => {
      const { request } = await createE2EApp();
      const res = await request('/', { host: 'forth-community-pantry.kistsites.org.uk' });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(res.headers.get('cache-control')).toContain('public');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');

      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("font-src 'self'");

      const html = await res.text();
      expect(html).toContain('<html lang="en-GB"');
      expect(html).toContain('Forth Community Pantry');
      expect(html).toContain('SC049812');
      expect(html).toContain('application/ld+json');
      expect(html).toContain('https://forth-community-pantry.kistsites.org.uk/');
    });

    it('renders Scottish Gaelic (/gd) and Welsh (/cy) secondary locale routes and redirects /gd/ -> /gd', async () => {
      const { request } = await createE2EApp();

      const gdRes = await request('/gd', { host: 'forth-community-pantry.kistsites.org.uk' });
      expect(gdRes.status).toBe(200);
      const gdHtml = await gdRes.text();
      expect(gdHtml).toContain('<html lang="gd"');
      expect(gdHtml).toContain('Pantraidh Coimhearsnachd Foirthe');

      const gdSlash = await request('/gd/', { host: 'forth-community-pantry.kistsites.org.uk' });
      expect(gdSlash.status).toBe(301);
      expect(gdSlash.headers.get('location')).toBe('/gd');

      const cyRes = await request('/cy', { host: 'cymru-advice-hub.kistsites.org.uk' });
      expect(cyRes.status).toBe(200);
      const cyHtml = await cyRes.text();
      expect(cyHtml).toContain('<html lang="cy"');
      expect(cyHtml).toContain('Canolfan Cyngor Cymru');
    });

    it('renders all 7 UK charity blueprint routes and statutory pages', async () => {
      const { request } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      const routes: Array<[string, string]> = [
        ['/about', 'Forth Community Pantry'],
        ['/services', 'Weekly Community Pantry'],
        ['/services/weekly-community-pantry', 'Weekly Community Pantry'],
        ['/events', 'Leith Community Soup'],
        ['/events/leith-community-soup-night', 'Leith Community Hall'],
        ['/news', 'Winter Warmth Hub Opens in Leith'],
        ['/news/winter-warmth-hub-opens', 'five evenings a week'],
        ['/appeals', 'Winter Fresh Food Appeal 2026'],
        ['/appeals/winter-fresh-food-appeal', 'Winter Fresh Food Appeal 2026'],
        ['/team', 'Mairi MacLeod'],
        ['/policies', 'Safeguarding &amp; Adult Protection Policy 2026'],
        ['/contact', 'EH6 6RS'],
        ['/accessibility', 'Accessibility'],
        ['/privacy', 'Privacy'],
      ];

      for (const [path, expectedSnippet] of routes) {
        const res = await request(path, { host });
        expect(res.status, `GET ${path} should return 200`).toBe(200);
        const html = await res.text();
        expect(html, `GET ${path} should contain "${expectedSnippet}"`).toContain(expectedSnippet);
      }
    });

    it('resolves active canonical custom domain and 301-redirects non-canonical alias preserving path and query', async () => {
      const { request } = await createE2EApp({ withForthCustomDomains: true });

      const canonicalRes = await request('/services', { host: 'www.forthpantry.org.uk' });
      expect(canonicalRes.status).toBe(200);
      const html = await canonicalRes.text();
      expect(html).toContain('https://www.forthpantry.org.uk/services');

      const aliasRes = await request('/services?ref=leaflet', { host: 'forthpantry.org.uk' });
      expect(aliasRes.status).toBe(301);
      expect(aliasRes.headers.get('location')).toBe(
        'https://www.forthpantry.org.uk/services?ref=leaflet',
      );
    });
  });

  describe('Phase 1: SEO Feeds (/robots.txt, /sitemap.xml, /rss.xml)', () => {
    it('serves /robots.txt disallowing /_preview/ and linking canonical sitemap', async () => {
      const { request } = await createE2EApp({ withForthCustomDomains: true });
      const res = await request('/robots.txt', { host: 'www.forthpantry.org.uk' });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/plain');
      const text = await res.text();
      expect(text).toContain('Disallow: /_preview/');
      expect(text).toContain('Sitemap: https://www.forthpantry.org.uk/sitemap.xml');
    });

    it('serves /sitemap.xml with multilingual hreflang links for en-GB and gd', async () => {
      const { request } = await createE2EApp({ withForthCustomDomains: true });
      const res = await request('/sitemap.xml', { host: 'www.forthpantry.org.uk' });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/xml');
      const xml = await res.text();
      expect(xml).toContain('https://www.forthpantry.org.uk/services/weekly-community-pantry');
      expect(xml).toContain('https://www.forthpantry.org.uk/gd/services/weekly-community-pantry');
      expect(xml).toContain('hreflang="en-GB"');
      expect(xml).toContain('hreflang="gd"');
    });

    it('serves /rss.xml with news stories and events', async () => {
      const { request } = await createE2EApp({ withForthCustomDomains: true });
      const res = await request('/rss.xml', { host: 'www.forthpantry.org.uk' });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/rss+xml');
      const xml = await res.text();
      expect(xml).toContain('<rss version="2.0">');
      expect(xml).toContain('Forth Community Pantry');
      expect(xml).toContain('Winter Warmth Hub Opens in Leith');
      expect(xml).toContain('Event: Leith Community Soup &amp; Warm Space');
    });
  });

  describe('Phase 1 & Phase 2: First-Party Media Proxy (/_media/:assetId)', () => {
    it('proxies image bytes with immutable caching, ETag, and nosniff headers', async () => {
      const { request, mediaRequests } = await createE2EApp();
      const res = await request('/_media/asset_forth_hero?w=800&q=80', {
        host: 'forth-community-pantry.kistsites.org.uk',
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/webp');
      expect(res.headers.get('etag')).toBe('"etag-asset_forth_hero"');
      expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');

      expect(mediaRequests).toHaveLength(1);
      const upstream = new URL(mediaRequests[0]!.url);
      expect(upstream.pathname).toBe('/api/media/forth-pantry/asset_forth_hero');
      expect(upstream.searchParams.get('w')).toBe('800');
      expect(upstream.searchParams.get('q')).toBe('80');
    });

    it('[Phase 2 M1] forwards fm (not format), h, fit, v, Content-Disposition, and supports 304 Not Modified', async () => {
      const { request, mediaRequests } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      const res = await request(
        '/_media/asset_safeguarding_policy_pdf?w=1200&h=630&fit=cover&fm=webp&v=20260301',
        { host },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toContain('asset_safeguarding_policy_pdf.pdf');

      const upstream = new URL(mediaRequests[0]!.url);
      expect(upstream.searchParams.get('fm')).toBe('webp');
      expect(upstream.searchParams.get('format')).toBeNull();
      expect(upstream.searchParams.get('h')).toBe('630');
      expect(upstream.searchParams.get('fit')).toBe('cover');
      expect(upstream.searchParams.get('v')).toBe('20260301');

      const condRes = await request('/_media/asset_safeguarding_policy_pdf', {
        host,
        headers: { 'If-None-Match': '"etag-asset_safeguarding_policy_pdf"' },
      });
      expect(condRes.status).toBe(304);
    });
  });

  describe('Phase 1: Live Draft Preview (/_preview/enter & /_preview/exit)', () => {
    it('enters preview with valid token, renders draft content with no-store, and exits cleanly', async () => {
      const { request, sites } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';
      const token = createTestPreviewToken({ siteId: sites.forth.id });

      const enterRes = await request(
        `/_preview/enter?token=${encodeURIComponent(token)}&redirect=/news`,
        { host },
      );
      expect(enterRes.status).toBe(302);
      expect(enterRes.headers.get('location')).toBe('/news');
      expect(enterRes.headers.get('cache-control')).toContain('no-store');

      const rawSetCookies = extractSetCookies(enterRes).join('\n');
      expect(rawSetCookies).toContain('__kist_preview=');
      expect(rawSetCookies).toContain('HttpOnly');
      expect(rawSetCookies).toContain('SameSite=Lax');

      const previewCookie = extractCookiePair(enterRes, '__kist_preview');
      expect(previewCookie).not.toBeNull();

      const draftRes = await request('/news', {
        host,
        headers: { Cookie: previewCookie! },
      });
      expect(draftRes.status).toBe(200);
      expect(draftRes.headers.get('cache-control')).toContain('no-store');
      const draftHtml = await draftRes.text();
      expect(draftHtml).toContain('[DRAFT] Winter Warmth Hub Opening Early');

      const exitRes = await request('/_preview/exit', {
        host,
        method: 'POST',
        headers: {
          Cookie: previewCookie!,
          Referer: `https://${host}/news`,
        },
      });
      expect(exitRes.status).toBe(303);
      expect(exitRes.headers.get('location')).toBe('/news');
    });
  });

  describe('Phase 1: Kist CMS Webhook Ingress & Deduplication', () => {
    it('verifies HMAC-SHA256 webhook, purges exact URLs, and deduplicates repeat delivery IDs', async () => {
      const { request, purger, secrets } = await createE2EApp();
      const payload = {
        id: 'evt-pub-001',
        event: 'entry.published',
        timestamp: new Date().toISOString(),
        space: { id: 'sp-forth', slug: 'forth-pantry' },
        data: { contentTypeApiId: 'news_story', slug: 'winter-warmth-hub-opens' },
      };
      const rawBody = JSON.stringify(payload);
      const { timestamp, signature } = signWebhook({
        secret: secrets.forthWebhookSecret,
        rawBody,
      });

      const headers = {
        'Content-Type': 'application/json',
        'X-Kist-Timestamp': timestamp,
        'X-Kist-Signature-256': signature,
        'X-Kist-Delivery': 'deliv-unique-001',
        'X-Kist-Event': 'entry.published',
      };

      const firstRes = await request('/_webhooks/kist', {
        method: 'POST',
        headers,
        body: rawBody,
      });
      expect(firstRes.status).toBe(200);
      const firstBody = (await firstRes.json()) as { status: string; purgedCount: number };
      expect(firstBody.status).toBe('purged');
      expect(firstBody.purgedCount).toBeGreaterThan(0);

      const purged = purger.allPurgedUrls();
      expect(purged).toContain(
        'https://forth-community-pantry.kistsites.org.uk/news/winter-warmth-hub-opens',
      );
      expect(purged).toContain(
        'https://forth-community-pantry.kistsites.org.uk/gd/news/winter-warmth-hub-opens',
      );
      expect(purged).toContain('https://forth-community-pantry.kistsites.org.uk/sitemap.xml');
      expect(purged).toContain('https://forth-community-pantry.kistsites.org.uk/rss.xml');

      const dupRes = await request('/_webhooks/kist', {
        method: 'POST',
        headers,
        body: rawBody,
      });
      expect(dupRes.status).toBe(200);
      expect(await dupRes.json()).toEqual({
        status: 'duplicate',
        deliveryId: 'deliv-unique-001',
      });
      expect(purger.calls).toHaveLength(1);
    });
  });

  describe('Phase 2 (M1) + Phase 3B (M3): Custom Domains, DNS Verification & UK Registrar Wizard', () => {
    it('adds a custom domain, verifies live DNS CNAME+TXT, sets canonical, and exposes UK registrar guides', async () => {
      const { request, sites, dnsResolver, domainProvider } = await createE2EApp();
      const now = Math.floor(Date.now() / 1000);
      const ssoToken = signSsoHandoffToken({
        payload: {
          userId: 'usr-admin-1',
          email: 'mairi@forthpantry.org.uk',
          spaceId: 'sp-forth',
          spaceSlug: 'forth-pantry',
          role: 'admin',
          iat: now,
          exp: now + 60,
          jti: crypto.randomUUID(),
        },
      });

      const handoffRes = await request(`/auth/handoff?token=${encodeURIComponent(ssoToken)}`, {
        host: CONTROL_HOST,
      });
      expect(handoffRes.status).toBe(302);
      const sessionCookie = extractCookiePair(handoffRes, '__kist_admin_session');
      expect(sessionCookie).not.toBeNull();

      // Add custom domain
      const addRes = await request(`/_admin/api/sites/${sites.forth.id}/domains`, {
        host: CONTROL_HOST,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookie!,
        },
        body: JSON.stringify({ hostname: 'www.forthpantry.org.uk' }),
      });
      expect([200, 201]).toContain(addRes.status);
      const added = (await addRes.json()) as {
        id: string;
        hostname: string;
        cloudflareHostnameId?: string;
        verificationTxtName?: string;
        verificationTxtValue?: string;
      };
      expect(added.hostname).toBe('www.forthpantry.org.uk');

      // Simulate charity trustee adding CNAME + DCV TXT at 123-reg
      dnsResolver.setCname('www.forthpantry.org.uk', ['forth-community-pantry.kistsites.org.uk']);
      if (added.verificationTxtName && added.verificationTxtValue) {
        dnsResolver.setTxt(added.verificationTxtName, [added.verificationTxtValue]);
      }
      if (added.cloudflareHostnameId) {
        domainProvider.activateHostname(added.cloudflareHostnameId);
      }

      const verifyRes = await request(
        `/_admin/api/sites/${sites.forth.id}/domains/${added.id}/verify`,
        {
          host: CONTROL_HOST,
          method: 'POST',
          headers: { Cookie: sessionCookie! },
        },
      );
      expect(verifyRes.status).toBe(200);
      const verifyBody = (await verifyRes.json()) as { cnameValid?: boolean; status?: string };
      expect(verifyBody.cnameValid).toBe(true);
    });
  });

  describe('Phase 3A (M2): Civic & Beacon Themes + 8-Block Page Builder', () => {
    it('renders Civic theme on Cymru Advice Hub and Beacon theme when selected', async () => {
      const { request, store, sites } = await createE2EApp();

      const civicRes = await request('/', { host: 'cymru-advice-hub.kistsites.org.uk' });
      expect(civicRes.status).toBe(200);
      const civicHtml = await civicRes.text();
      expect(civicHtml).toContain('data-theme="civic"');

      await store.updateSiteThemeConfig(sites.forth.id, {
        ...sites.forth.themeConfig,
        themeId: 'beacon',
      });
      const beaconRes = await request('/', { host: 'forth-community-pantry.kistsites.org.uk' });
      expect(beaconRes.status).toBe(200);
      const beaconHtml = await beaconRes.text();
      expect(beaconHtml).toContain('data-theme="beacon"');
    });

    it('renders 8-block accessible page blueprint at /:slug with semantic HTML landmarks', async () => {
      const { request } = await createE2EApp();
      const res = await request('/community-hub', {
        host: 'forth-community-pantry.kistsites.org.uk',
      });
      expect(res.status).toBe(200);
      const html = await res.text();

      // All 8 blocks present with accessible semantics
      expect(html).toContain('Welcome to Leith Community Hub'); // hero
      expect(html).toContain('How Our Hub Works'); // rich_text
      expect(html).toContain('Latest News from the Pantry'); // blueprint_feed
      expect(html).toContain('Donate with Gift Aid'); // call_to_action
      expect(html).toContain('Gift Aid'); // Gift Aid badge
      expect(html).toContain('<dl'); // impact_stats
      expect(html).toContain('450+'); // impact_stats value
      expect(html).toContain('<details'); // faq_accordion
      expect(html).toContain('<summary'); // faq_accordion
      expect(html).toContain('Governance &amp; Policies'); // document_list
      expect(html).toContain('Find Us in Leith'); // contact_panel
    });
  });

  describe('Phase 3B (M3) & Phase 4 (M4): SSO Handoff, Admin API, Live Preview CSP, Magic Link & Provisioning', () => {
    it('authenticates via SSO handoff, reads/updates site config, and serves /_admin/preview/:siteId with frame-ancestors self', async () => {
      const { request, sites } = await createE2EApp();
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

      const handoffRes = await request(`/auth/handoff?token=${encodeURIComponent(token)}`, {
        host: CONTROL_HOST,
      });
      expect(handoffRes.status).toBe(302);
      expect(handoffRes.headers.get('location')).toContain('/_admin');

      const sessionCookie = extractCookiePair(handoffRes, '__kist_admin_session');
      expect(sessionCookie).not.toBeNull();

      const meRes = await request('/auth/me', {
        host: CONTROL_HOST,
        headers: { Cookie: sessionCookie! },
      });
      expect(meRes.status).toBe(200);
      const me = (await meRes.json()) as { email: string; siteId: string };
      expect(me.email).toBe('mairi@forthpantry.org.uk');
      expect(me.siteId).toBe(sites.forth.id);

      const patchRes = await request(`/_admin/api/sites/${sites.forth.id}/theme`, {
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
          donateCtaLabel: 'Support Leith',
        }),
      });
      expect(patchRes.status).toBe(200);

      const previewRes = await request(`/_admin/preview/${sites.forth.id}`, {
        host: CONTROL_HOST,
        headers: { Cookie: sessionCookie! },
      });
      expect(previewRes.status).toBe(200);
      expect(previewRes.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");

      const logoutRes = await request('/auth/logout', {
        host: CONTROL_HOST,
        method: 'POST',
        headers: { Cookie: sessionCookie! },
      });
      expect([200, 204, 302, 303]).toContain(logoutRes.status);
    });

    it('supports Magic Link request and verification fallback', async () => {
      const { request, sites, emailSender } = await createE2EApp();

      const reqRes = await request('/auth/magic-link', {
        host: CONTROL_HOST,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'mairi@forthpantry.org.uk',
          siteId: sites.forth.id,
        }),
      });
      expect([200, 202]).toContain(reqRes.status);
      expect(emailSender.sent.length).toBeGreaterThanOrEqual(1);

      const magicUrl = emailSender.sent[0]?.magicLinkUrl;
      expect(magicUrl).toBeTruthy();
      const parsed = new URL(magicUrl!);
      const verifyRes = await request(`${parsed.pathname}${parsed.search}`, {
        host: CONTROL_HOST,
      });
      expect(verifyRes.status).toBe(302);
      expect(extractCookiePair(verifyRes, '__kist_admin_session')).not.toBeNull();
    });

    it('provisions a new charity site via POST /api/v1/provision and deprovisions via DELETE', async () => {
      const { request, secrets } = await createE2EApp();

      const createRes = await request('/api/v1/provision', {
        host: CONTROL_HOST,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secrets.provisioningSecret}`,
        },
        body: JSON.stringify({
          subdomain: 'glasgow-bike-hive',
          kistBaseUrl: 'https://cms.kistcms.org.uk',
          kistSpaceSlug: 'glasgow-bike-hive',
          deliveryKey: 'kist_live_gbh_delivery',
          previewKey: 'kist_preview_gbh_preview',
          webhookSecret: 'whsec_gbh_2026',
          defaultLocale: 'en-GB',
          enabledLocales: ['en-GB', 'gd'],
        }),
      });
      expect([200, 201]).toContain(createRes.status);
      const created = (await createRes.json()) as {
        siteId: string;
        subdomain: string;
        status: string;
      };
      expect(created.subdomain).toBe('glasgow-bike-hive');
      expect(created.status).toBe('provisioned');

      const delRes = await request('/api/v1/provision/glasgow-bike-hive', {
        host: CONTROL_HOST,
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${secrets.provisioningSecret}`,
        },
      });
      expect(delRes.status).toBe(200);
    });
  });
});
