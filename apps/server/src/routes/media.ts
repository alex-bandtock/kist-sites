import { Hono, type Context } from 'hono';
import type { HostVariables } from '../middleware/host.js';

const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_VERSION_RE = /^[a-zA-Z0-9._:-]{1,64}$/;
const ALLOWED_FORMATS = new Set(['webp', 'avif', 'jpeg', 'png']);
const ALLOWED_FITS = new Set(['cover', 'contain', 'inside', 'outside', 'fill']);
const SAFE_INLINE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'application/pdf',
]);
const MEDIA_SANDBOX_CSP = "sandbox; default-src 'none'";

function parseBoundedInt(raw: string | undefined, min: number, max: number): string | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return String(num);
}

export async function proxyKistAsset(
  c: Context,
  params: {
    kistBaseUrl: string;
    kistSpaceSlug: string;
    assetId: string;
    fetchImpl?: typeof fetch;
    cacheControl?: string;
  },
): Promise<Response> {
  const fetchFn = params.fetchImpl ?? fetch;
  if (!SAFE_ASSET_ID_RE.test(params.assetId)) {
    return c.text('Invalid asset ID', 400);
  }

  const upstream = new URL(
    `/api/media/${encodeURIComponent(params.kistSpaceSlug)}/${encodeURIComponent(params.assetId)}`,
    params.kistBaseUrl,
  );

  const w = parseBoundedInt(c.req.query('w'), 16, 4096);
  if (w) upstream.searchParams.set('w', w);

  const h = parseBoundedInt(c.req.query('h'), 16, 4096);
  if (h) upstream.searchParams.set('h', h);

  const fit = c.req.query('fit');
  if (fit && ALLOWED_FITS.has(fit)) {
    upstream.searchParams.set('fit', fit);
  }

  // Kist CMS expects `fm` (not `format`); accept either `fm` or `fmt` from callers
  const fm = c.req.query('fm') ?? c.req.query('fmt');
  if (fm && ALLOWED_FORMATS.has(fm)) {
    upstream.searchParams.set('fm', fm);
  }

  const q = parseBoundedInt(c.req.query('q'), 1, 100);
  if (q) upstream.searchParams.set('q', q);

  const v = c.req.query('v');
  if (v && SAFE_VERSION_RE.test(v)) {
    upstream.searchParams.set('v', v);
  }

  const upstreamHeaders: Record<string, string> = {
    Accept: c.req.header('accept') ?? '*/*',
  };
  const ifNoneMatch = c.req.header('if-none-match');
  if (ifNoneMatch) {
    upstreamHeaders['If-None-Match'] = ifNoneMatch;
  }

  const res = await fetchFn(upstream.toString(), {
    headers: upstreamHeaders,
  });

  const cacheControl = params.cacheControl ?? 'public, max-age=31536000, immutable';

  if (res.status === 304) {
    const headers = new Headers();
    const etag = res.headers.get('etag');
    if (etag) headers.set('ETag', etag);
    headers.set('Cache-Control', res.headers.get('cache-control') ?? cacheControl);
    headers.set('Content-Security-Policy', MEDIA_SANDBOX_CSP);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(null, { status: 304, headers });
  }

  if (!res.ok) {
    return c.text('Asset not found', res.status === 404 ? 404 : 502);
  }

  const headers = new Headers();
  const rawContentType = res.headers.get('content-type') ?? '';
  const mimeEssence = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (SAFE_INLINE_MIME_TYPES.has(mimeEssence)) {
    headers.set('Content-Type', rawContentType);
    const contentDisposition = res.headers.get('content-disposition');
    if (contentDisposition) headers.set('Content-Disposition', contentDisposition);
  } else {
    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Disposition', 'attachment');
  }
  const etag = res.headers.get('etag');
  if (etag) headers.set('ETag', etag);
  headers.set('Cache-Control', cacheControl);
  headers.set('Content-Security-Policy', MEDIA_SANDBOX_CSP);
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(res.body, { status: 200, headers });
}

/**
 * First-party edge-cached media proxy (`/_media/:assetId`).
 * Streams on-the-fly WebP/AVIF transforms and document downloads from Kist CMS
 * `/api/media/:space/:assetId` without duplicating storage and while keeping CSP `img-src 'self'`.
 */
export function createMediaProxyRoutes(deps: { fetchImpl?: typeof fetch } = {}) {
  const router = new Hono<{ Variables: HostVariables }>();

  router.get('/_media/:assetId', async (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Not found', 404);

    return proxyKistAsset(c, {
      kistBaseUrl: tenant.site.kistBaseUrl,
      kistSpaceSlug: tenant.site.kistSpaceSlug,
      assetId: c.req.param('assetId'),
      fetchImpl: deps.fetchImpl,
    });
  });

  return router;
}

