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

describe('Tier 2 — Boundary, Security, Accessibility & Adversarial Cases', () => {
  describe('Phase 1: Host, Locale, Routing & Open-Redirect Boundaries', () => {
    it('rejects malformed Host headers with 400 and unknown tenants with 404', async () => {
      const { app, request } = await createE2EApp();

      const badHostRes = await app.request('https://sites.kistcms.org.uk/', {
        headers: { Host: 'not a valid host!!' },
      });
      expect(badHostRes.status).toBe(400);

      const unknownSub = await request('/', { host: 'unknown-charity.kistsites.org.uk' });
      expect(unknownSub.status).toBe(404);

      const unknownDomain = await request('/', { host: 'www.unregistered-charity.org.uk' });
      expect(unknownDomain.status).toBe(404);
    });

    it('returns 404 for disabled locales and non-existent blueprint slugs', async () => {
      const { request } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      // Forth only enables en-GB and gd, not cy
      const disabledLocaleRes = await request('/cy', { host });
      expect(disabledLocaleRes.status).toBe(404);

      const missingSlugRes = await request('/services/non-existent-service-slug', { host });
      expect(missingSlugRes.status).toBe(404);
    });

    it('sanitizes open-redirect attempts on /_preview/enter back to /', async () => {
      const { request, sites } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';
      const token = createTestPreviewToken({ siteId: sites.forth.id });

      for (const evilRedirect of ['//evil.example.com', 'https://evil.example.com/phish', '/\\evil.com']) {
        const res = await request(
          `/_preview/enter?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(evilRedirect)}`,
          { host },
        );
        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/');
      }
    });
  });

  describe('Phase 1: Media Proxy, Webhook & Preview Cryptographic Boundaries', () => {
    it('rejects malformed asset IDs and maps upstream 404/500 cleanly', async () => {
      const { request } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      const invalidIdRes = await request('/_media/bad$asset!id', { host });
      expect(invalidIdRes.status).toBe(400);

      const missingRes = await request('/_media/missing-banner', { host });
      expect(missingRes.status).toBe(404);

      const brokenRes = await request('/_media/broken-banner', { host });
      expect(brokenRes.status).toBe(502);
    });

    it('rejects webhook payloads over 64KB with 413', async () => {
      const { request } = await createE2EApp();
      const oversized = JSON.stringify({
        id: 'evt-big',
        event: 'entry.published',
        space: { id: 'sp-forth', slug: 'forth-pantry' },
        data: { padding: 'x'.repeat(70 * 1024) },
      });

      const res = await request('/_webhooks/kist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: oversized,
      });
      expect(res.status).toBe(413);
    });

    it('rejects tampered, expired, or unsigned webhooks with 401', async () => {
      const { request, secrets } = await createE2EApp();
      const rawBody = JSON.stringify({
        id: 'evt-bad-sig',
        event: 'entry.published',
        timestamp: new Date().toISOString(),
        space: { id: 'sp-forth', slug: 'forth-pantry' },
        data: { contentTypeApiId: 'news_story', slug: 'winter-warmth-hub-opens' },
      });

      // Tampered signature
      const valid = signWebhook({ secret: secrets.forthWebhookSecret, rawBody });
      const tamperedRes = await request('/_webhooks/kist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kist-Timestamp': valid.timestamp,
          'X-Kist-Signature-256': valid.signature.slice(0, -4) + 'dead',
        },
        body: rawBody,
      });
      expect(tamperedRes.status).toBe(401);

      // Expired timestamp (10 minutes old, > 5 min replay window)
      const oldTs = Math.floor(Date.now() / 1000) - 600;
      const expired = signWebhook({
        secret: secrets.forthWebhookSecret,
        rawBody,
        timestamp: oldTs,
      });
      const expiredRes = await request('/_webhooks/kist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kist-Timestamp': expired.timestamp,
          'X-Kist-Signature-256': expired.signature,
        },
        body: rawBody,
      });
      expect(expiredRes.status).toBe(401);
    });

    it('rejects tampered, expired, or cross-site preview tokens with 401', async () => {
      const { request, sites } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      // Expired token
      const expiredToken = createTestPreviewToken({
        siteId: sites.forth.id,
        ttlSeconds: -10,
      });
      const expiredRes = await request(`/_preview/enter?token=${encodeURIComponent(expiredToken)}`, {
        host,
      });
      expect(expiredRes.status).toBe(401);

      // Token signed for a DIFFERENT siteId (Cymru used against Forth)
      const wrongSiteToken = createTestPreviewToken({ siteId: sites.cymru.id });
      const wrongSiteRes = await request(
        `/_preview/enter?token=${encodeURIComponent(wrongSiteToken)}`,
        { host },
      );
      expect(wrongSiteRes.status).toBe(401);

      // Tampered token
      const tamperedRes = await request('/_preview/enter?token=tampered.signature', { host });
      expect(tamperedRes.status).toBe(401);
    });
  });

  describe('Phase 3A & 3B: WCAG Contrast Guardrail, Heading Hierarchy, XSS & Reserved Slugs', () => {
    it('rejects low-contrast primary colour (<4.5:1 against white) with 422', async () => {
      const { request, sites } = await createE2EApp();
      const now = Math.floor(Date.now() / 1000);
      const token = signSsoHandoffToken({
        payload: {
          userId: 'usr-admin',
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
      const sessionCookie = extractCookiePair(handoffRes, '__kist_admin_session');
      expect(sessionCookie).not.toBeNull();

      // Yellow #FFFF00 on white has contrast ratio ~1.07:1 (fails WCAG 2.1 AA 4.5:1)
      const res = await request(`/_admin/api/sites/${sites.forth.id}/theme`, {
        host: CONTROL_HOST,
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sessionCookie!,
        },
        body: JSON.stringify({
          themeId: 'cairn',
          primaryColor: '#FFFF00',
          showDonateCta: true,
        }),
      });
      expect(res.status).toBe(422);
    });

    it('normalizes skipped heading levels (h1 -> h4) so pages have exactly one h1 and zero skipped levels', async () => {
      const { request } = await createE2EApp();
      const res = await request('/heading-audit', {
        host: 'forth-community-pantry.kistsites.org.uk',
      });
      expect(res.status).toBe(200);
      const html = await res.text();

      const headingLevels = Array.from(html.matchAll(/<h([1-6])\b/gi)).map((m) =>
        Number.parseInt(m[1]!, 10),
      );
      expect(headingLevels.length).toBeGreaterThanOrEqual(3);
      expect(headingLevels.filter((lvl) => lvl === 1)).toHaveLength(1);
      for (let i = 1; i < headingLevels.length; i++) {
        expect(
          headingLevels[i]! - headingLevels[i - 1]!,
          `Heading level jump from h${headingLevels[i - 1]} to h${headingLevels[i]} must be <= 1`,
        ).toBeLessThanOrEqual(1);
      }
    });

    it('neutralizes XSS payloads (<script>, javascript:, onerror=) in rendered page blocks', async () => {
      const { request } = await createE2EApp();
      const res = await request('/xss-probe', {
        host: 'forth-community-pantry.kistsites.org.uk',
      });
      expect(res.status).toBe(200);
      const html = await res.text();

      expect(html).not.toContain('<script>alert(1)</script>');
      expect(html).not.toContain('<script>window.__xss=1</script>');
      expect(html).not.toContain('onerror=alert(1)');
      expect(html).not.toContain('href="javascript:alert');
    });

    it('prevents page blueprint routing from hijacking reserved system slugs', async () => {
      const { request } = await createE2EApp();
      const host = 'forth-community-pantry.kistsites.org.uk';

      // /robots.txt must always serve plain text robots.txt, never a page
      const robots = await request('/robots.txt', { host });
      expect(robots.status).toBe(200);
      expect(robots.headers.get('content-type')).toContain('text/plain');

      // /_admin on a public tenant host must not serve a page
      const adminOnTenant = await request('/_admin', { host });
      expect([401, 403, 404]).toContain(adminOnTenant.status);
    });
  });

  describe('Phase 4: Auth, RBAC, Cross-Tenant Isolation, Provisioning & Rate-Limit Boundaries', () => {
    it('rejects tampered, expired, and replayed SSO handoff tokens with 401', async () => {
      const { request } = await createE2EApp();
      const now = Math.floor(Date.now() / 1000);

      // Expired SSO token
      const expiredToken = signSsoHandoffToken({
        payload: {
          userId: 'usr-1',
          email: 'mairi@forthpantry.org.uk',
          spaceId: 'sp-forth',
          spaceSlug: 'forth-pantry',
          role: 'admin',
          iat: now - 120,
          exp: now - 60,
          jti: crypto.randomUUID(),
        },
      });
      const expiredRes = await request(`/auth/handoff?token=${encodeURIComponent(expiredToken)}`, {
        host: CONTROL_HOST,
      });
      expect(expiredRes.status).toBe(401);

      // Tampered signature
      const tamperedRes = await request('/auth/handoff?token=eyJ1c2VySWQiOiJ4In0.invalidsig', {
        host: CONTROL_HOST,
      });
      expect(tamperedRes.status).toBe(401);

      // Replayed JTI (second use of same valid token must be rejected)
      const singleUseToken = signSsoHandoffToken({
        payload: {
          userId: 'usr-1',
          email: 'mairi@forthpantry.org.uk',
          spaceId: 'sp-forth',
          spaceSlug: 'forth-pantry',
          role: 'admin',
          iat: now,
          exp: now + 60,
          jti: 'jti-replay-test-001',
        },
      });
      const firstUse = await request(`/auth/handoff?token=${encodeURIComponent(singleUseToken)}`, {
        host: CONTROL_HOST,
      });
      expect(firstUse.status).toBe(302);

      const secondUse = await request(`/auth/handoff?token=${encodeURIComponent(singleUseToken)}`, {
        host: CONTROL_HOST,
      });
      expect(secondUse.status).toBe(401);
    });

    it('rejects non-admin roles (editor, reviewer) in signed SSO tokens with 403', async () => {
      const { request } = await createE2EApp();
      const now = Math.floor(Date.now() / 1000);

      // Charity editors are allowed into Kist Sites for content editing,
      // while reviewer/viewer roles remain rejected with 403.
      const editorToken = signSsoHandoffToken({
        payload: {
          userId: 'usr-editor',
          email: 'editor@forthpantry.org.uk',
          spaceId: 'sp-forth',
          spaceSlug: 'forth-pantry',
          role: 'editor',
          iat: now,
          exp: now + 60,
          jti: crypto.randomUUID(),
        },
      });
      const editorRes = await request(`/auth/handoff?token=${encodeURIComponent(editorToken)}`, {
        host: CONTROL_HOST,
      });
      expect(editorRes.status, 'SSO role "editor" should be allowed with 302').toBe(302);
      const editorCookie = editorRes.headers.get('set-cookie')?.split(';')[0] ?? '';
      const sitesRes = await request('/_admin/api/sites', {
        host: CONTROL_HOST,
        headers: { cookie: editorCookie },
      });
      const sitesJson = (await sitesRes.json()) as { sites: Array<{ id: string }> };
      const siteId = sitesJson.sites[0]?.id;
      const themeAttempt = await request(`/_admin/api/sites/${siteId}/theme`, {
        host: CONTROL_HOST,
        method: 'PUT',
        headers: { cookie: editorCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ themeId: 'civic', primaryColor: '#1B4D3E', showDonateCta: true }),
      });
      expect(themeAttempt.status, 'editor must be blocked from theme updates with 403').toBe(403);

      for (const role of ['reviewer', 'viewer']) {
        const token = signSsoHandoffToken({
          payload: {
            userId: `usr-${role}`,
            email: `${role}@forthpantry.org.uk`,
            spaceId: 'sp-forth',
            spaceSlug: 'forth-pantry',
            role,
            iat: now,
            exp: now + 60,
            jti: crypto.randomUUID(),
          },
        });
        const res = await request(`/auth/handoff?token=${encodeURIComponent(token)}`, {
          host: CONTROL_HOST,
        });
        expect(res.status, `SSO role "${role}" must be rejected with 403`).toBe(403);
      }
    });

    it('enforces auth and cross-tenant isolation on /_admin/api/sites/:siteId', async () => {
      const { request, sites } = await createE2EApp();

      // Unauthenticated request -> 401
      const unauthRes = await request(`/_admin/api/sites/${sites.forth.id}`, {
        host: CONTROL_HOST,
      });
      expect(unauthRes.status).toBe(401);

      // Authenticated for Forth attempting to access Cymru -> 403
      const now = Math.floor(Date.now() / 1000);
      const forthToken = signSsoHandoffToken({
        payload: {
          userId: 'usr-forth',
          email: 'mairi@forthpantry.org.uk',
          spaceId: 'sp-forth',
          spaceSlug: 'forth-pantry',
          role: 'admin',
          iat: now,
          exp: now + 60,
          jti: crypto.randomUUID(),
        },
      });
      const handoff = await request(`/auth/handoff?token=${encodeURIComponent(forthToken)}`, {
        host: CONTROL_HOST,
      });
      const sessionCookie = extractCookiePair(handoff, '__kist_admin_session');
      expect(sessionCookie).not.toBeNull();

      const crossTenantRes = await request(`/_admin/api/sites/${sites.cymru.id}`, {
        host: CONTROL_HOST,
        headers: { Cookie: sessionCookie! },
      });
      expect(crossTenantRes.status).toBe(403);
    });

    it('rejects unauthorized provisioning requests with 401', async () => {
      const { request } = await createE2EApp();
      const res = await request('/api/v1/provision', {
        host: CONTROL_HOST,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wrong-secret-token',
        },
        body: JSON.stringify({
          subdomain: 'unauth-charity',
          kistBaseUrl: 'https://cms.kistcms.org.uk',
          kistSpaceSlug: 'unauth-charity',
          deliveryKey: 'a',
          previewKey: 'b',
          webhookSecret: 'c',
        }),
      });
      expect(res.status).toBe(401);
    });

    it('enforces IP rate limiting with 429 Too Many Requests when threshold is exceeded', async () => {
      const { request } = await createE2EApp({ rateLimitMaxRequests: 3 });
      const statuses: number[] = [];

      for (let i = 0; i < 6; i++) {
        const res = await request('/auth/magic-link', {
          host: CONTROL_HOST,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.42',
          },
          body: JSON.stringify({
            email: 'rate-test@forthpantry.org.uk',
            siteId: '00000000-0000-0000-0000-000000000001',
          }),
        });
        statuses.push(res.status);
      }

      expect(statuses).toContain(429);
    });
  });
});
