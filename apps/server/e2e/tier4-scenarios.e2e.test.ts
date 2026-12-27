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

describe('Tier 4 — Real-World UK Charity End-to-End Lifecycles', () => {
  it('Scenario 1: Forth Community Pantry (SC049812) full lifecycle from SSO customisation and custom domain to draft preview, webhook purge, and public delivery', async () => {
    const { request, sites, secrets, dnsResolver, domainProvider, purger } = await createE2EApp();
    const subdomainHost = 'forth-community-pantry.kistsites.org.uk';

    // 1. Charity admin arrives from Kist CMS Studio via signed SSO handoff
    const now = Math.floor(Date.now() / 1000);
    const ssoToken = signSsoHandoffToken({
      payload: {
        userId: 'usr-mairi-macleod',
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

    // 2. Customise site: switch to Beacon theme with accessible Scottish woodland green + Gift Aid Donate CTA
    const themeRes = await request(`/_admin/api/sites/${sites.forth.id}/theme`, {
      host: CONTROL_HOST,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie!,
      },
      body: JSON.stringify({
        themeId: 'beacon',
        primaryColor: '#1B4332',
        accentColor: '#7F2B1D',
        showDonateCta: true,
        donateCtaLabel: 'Donate to Leith Pantry',
      }),
    });
    expect(themeRes.status).toBe(200);

    // 3. Connect custom domain www.forthpantry.org.uk, configure DNS, verify live DNS & activate
    const addDomainRes = await request(`/_admin/api/sites/${sites.forth.id}/domains`, {
      host: CONTROL_HOST,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie!,
      },
      body: JSON.stringify({ hostname: 'www.forthpantry.org.uk', isCanonical: true }),
    });
    expect([200, 201]).toContain(addDomainRes.status);
    const domain = (await addDomainRes.json()) as {
      id: string;
      cloudflareHostnameId?: string;
      verificationTxtName?: string;
      verificationTxtValue?: string;
    };

    dnsResolver.setCname('www.forthpantry.org.uk', [subdomainHost]);
    if (domain.verificationTxtName && domain.verificationTxtValue) {
      dnsResolver.setTxt(domain.verificationTxtName, [domain.verificationTxtValue]);
    }
    if (domain.cloudflareHostnameId) {
      domainProvider.activateHostname(domain.cloudflareHostnameId);
    }

    const verifyRes = await request(
      `/_admin/api/sites/${sites.forth.id}/domains/${domain.id}/verify`,
      {
        host: CONTROL_HOST,
        method: 'POST',
        headers: { Cookie: sessionCookie! },
      },
    );
    expect(verifyRes.status).toBe(200);

    // 4. Inspect 8-block custom page on live domain
    const hubRes = await request('/community-hub', { host: 'www.forthpantry.org.uk' });
    expect(hubRes.status).toBe(200);
    const hubHtml = await hubRes.text();
    expect(hubHtml).toContain('data-theme="beacon"');
    expect(hubHtml).toContain('Welcome to Leith Community Hub');
    expect(hubHtml).toContain('<dl');
    expect(hubHtml).toContain('<details');

    // 5. Enter Live Draft Preview, verify draft headline, and exit preview
    const previewToken = createTestPreviewToken({ siteId: sites.forth.id });
    const enterRes = await request(
      `/_preview/enter?token=${encodeURIComponent(previewToken)}&redirect=/news`,
      { host: 'www.forthpantry.org.uk' },
    );
    expect(enterRes.status).toBe(302);
    const previewCookie = extractCookiePair(enterRes, '__kist_preview');
    expect(previewCookie).not.toBeNull();

    const draftNews = await request('/news', {
      host: 'www.forthpantry.org.uk',
      headers: { Cookie: previewCookie! },
    });
    expect(draftNews.status).toBe(200);
    expect(draftNews.headers.get('cache-control')).toContain('no-store');
    expect(await draftNews.text()).toContain('[DRAFT] Winter Warmth Hub Opening Early');

    const exitRes = await request('/_preview/exit', {
      host: 'www.forthpantry.org.uk',
      method: 'POST',
      headers: { Cookie: previewCookie! },
    });
    expect(exitRes.status).toBe(303);

    // 6. Editor publishes entry in Kist CMS -> signed webhook purges edge cache
    const whPayload = JSON.stringify({
      id: 'evt-forth-lifecycle-1',
      event: 'entry.published',
      timestamp: new Date().toISOString(),
      space: { id: 'sp-forth', slug: 'forth-pantry' },
      data: { contentTypeApiId: 'news_story', slug: 'winter-warmth-hub-opens' },
    });
    const { timestamp, signature } = signWebhook({
      secret: secrets.forthWebhookSecret,
      rawBody: whPayload,
    });
    const whRes = await request('/_webhooks/kist', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Kist-Timestamp': timestamp,
        'X-Kist-Signature-256': signature,
        'X-Kist-Delivery': 'deliv-forth-lifecycle-001',
        'X-Kist-Event': 'entry.published',
      },
      body: whPayload,
    });
    expect(whRes.status).toBe(200);
    expect(purger.allPurgedUrls()).toContain(
      'https://www.forthpantry.org.uk/news/winter-warmth-hub-opens',
    );

    // 7. Public visitor verifies HTML, JSON-LD SC049812, Gaelic /gd, /sitemap.xml, /rss.xml, and /_media
    const publicHome = await request('/', { host: 'www.forthpantry.org.uk' });
    expect(publicHome.status).toBe(200);
    const homeHtml = await publicHome.text();
    expect(homeHtml).toContain('Forth Community Pantry');
    expect(homeHtml).toContain('SC049812');
    expect(homeHtml).toContain('application/ld+json');

    const gdHome = await request('/gd', { host: 'www.forthpantry.org.uk' });
    expect(gdHome.status).toBe(200);
    expect(await gdHome.text()).toContain('Pantraidh Coimhearsnachd Foirthe');

    const sitemap = await request('/sitemap.xml', { host: 'www.forthpantry.org.uk' });
    expect(sitemap.status).toBe(200);
    expect(await sitemap.text()).toContain('https://www.forthpantry.org.uk/gd/');

    const rss = await request('/rss.xml', { host: 'www.forthpantry.org.uk' });
    expect(rss.status).toBe(200);
    expect(await rss.text()).toContain('Winter Warmth Hub Opens in Leith');

    const media = await request('/_media/asset_forth_hero?w=800&fm=webp', {
      host: 'www.forthpantry.org.uk',
    });
    expect(media.status).toBe(200);
    expect(media.headers.get('content-type')).toBe('image/webp');
  });

  it('Scenario 2: Cymru Advice Hub (1184290) bilingual Civic AAA site, statutory UK pages, and clean offboarding', async () => {
    const { request, secrets } = await createE2EApp();
    const host = 'cymru-advice-hub.kistsites.org.uk';

    // 1. Verify English & Welsh (Cymraeg) homepage and services with Civic theme
    const enHome = await request('/', { host });
    expect(enHome.status).toBe(200);
    const enHtml = await enHome.text();
    expect(enHtml).toContain('<html lang="en-GB"');
    expect(enHtml).toContain('Cymru Advice Hub');
    expect(enHtml).toContain('1184290');
    expect(enHtml).toContain('data-theme="civic"');

    const cyHome = await request('/cy', { host });
    expect(cyHome.status).toBe(200);
    const cyHtml = await cyHome.text();
    expect(cyHtml).toContain('<html lang="cy"');
    expect(cyHtml).toContain('Canolfan Cyngor Cymru');

    const cyServices = await request('/cy/services', { host });
    expect(cyServices.status).toBe(200);
    expect(await cyServices.text()).toContain('Cyngor Hawliau Lles a Budd-daliadau');

    // 2. Verify statutory UK charity pages (/accessibility & /privacy) and bilingual sitemap
    const accessibility = await request('/accessibility', { host });
    expect(accessibility.status).toBe(200);
    expect(await accessibility.text()).toContain('Accessibility');

    const privacy = await request('/privacy', { host });
    expect(privacy.status).toBe(200);
    expect(await privacy.text()).toContain('Privacy');

    const sitemap = await request('/sitemap.xml', { host });
    expect(sitemap.status).toBe(200);
    const sitemapXml = await sitemap.text();
    expect(sitemapXml).toContain('hreflang="en-GB"');
    expect(sitemapXml).toContain('hreflang="cy"');

    // 3. Clean charity graduation / offboarding via Provisioning API
    const offboardRes = await request('/api/v1/provision/cymru-advice', {
      host: CONTROL_HOST,
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${secrets.provisioningSecret}`,
      },
    });
    expect(offboardRes.status).toBe(200);

    // 4. Confirm site is no longer served
    const afterOffboard = await request('/', { host });
    expect(afterOffboard.status).toBe(404);
  });
});
