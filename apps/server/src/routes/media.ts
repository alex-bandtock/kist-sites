import { Hono } from 'hono';
import type { HostVariables } from '../middleware/host.js';

const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_FORMATS = new Set(['webp', 'avif', 'jpeg', 'png']);

/**
 * First-party edge-cached media proxy (`/_media/:assetId`).
 * Streams on-the-fly WebP/AVIF transforms from Kist CMS `/api/media/:space/:assetId`
 * without duplicating storage and while keeping CSP `img-src 'self'`.
 */
export function createMediaProxyRoutes(deps: { fetchImpl?: typeof fetch } = {}) {
  const fetchFn = deps.fetchImpl ?? fetch;
  const router = new Hono<{ Variables: HostVariables }>();

  router.get('/_media/:assetId', async (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Not found', 404);

    const assetId = c.req.param('assetId');
    if (!SAFE_ASSET_ID_RE.test(assetId)) {
      return c.text('Invalid asset ID', 400);
    }

    const upstream = new URL(
      `/api/media/${encodeURIComponent(tenant.site.kistSpaceSlug)}/${encodeURIComponent(assetId)}`,
      tenant.site.kistBaseUrl,
    );

    const w = c.req.query('w');
    if (w && /^\d{2,4}$/.test(w)) {
      upstream.searchParams.set('w', w);
    }
    const fmt = c.req.query('fmt');
    if (fmt && ALLOWED_FORMATS.has(fmt)) {
      upstream.searchParams.set('format', fmt);
    }
    const q = c.req.query('q');
    if (q && /^\d{1,3}$/.test(q)) {
      upstream.searchParams.set('q', q);
    }

    const res = await fetchFn(upstream.toString(), {
      headers: { Accept: c.req.header('accept') ?? '*/*' },
    });

    if (!res.ok) {
      return c.text('Asset not found', res.status === 404 ? 404 : 502);
    }

    const headers = new Headers();
    const contentType = res.headers.get('content-type');
    if (contentType) headers.set('Content-Type', contentType);
    const etag = res.headers.get('etag');
    if (etag) headers.set('ETag', etag);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');

    return new Response(res.body, { status: 200, headers });
  });

  return router;
}
