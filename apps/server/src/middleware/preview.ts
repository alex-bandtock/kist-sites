import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import { verifyPreviewToken } from '../crypto/secrets.js';
import type { HostVariables } from './host.js';

export const PREVIEW_COOKIE_NAME = '__kist_preview';

export interface PreviewVariables {
  isPreview: boolean;
}

/**
 * Detects valid signed preview sessions (`__kist_preview` cookie) and guarantees
 * zero edge caching (`Cache-Control: private, no-store`, `CDN-Cache-Control: no-store`,
 * `X-Robots-Tag: noindex, nofollow`) whenever preview mode is active.
 */
export function createPreviewMiddleware(deps: {
  previewSigningSecret: string;
}): MiddlewareHandler<{ Variables: HostVariables & PreviewVariables }> {
  return async (c, next) => {
    const tenant = c.get('tenant');
    const cookieVal = getCookie(c, PREVIEW_COOKIE_NAME);
    const hasQueryPreview = c.req.query('preview') === '1';

    let isPreview = false;
    if (tenant && cookieVal) {
      isPreview = verifyPreviewToken(
        deps.previewSigningSecret,
        cookieVal,
        tenant.site.id,
      );
    }

    c.set('isPreview', isPreview);

    await next();

    if (isPreview || hasQueryPreview) {
      c.header('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      c.header('CDN-Cache-Control', 'no-store');
      c.header('Cloudflare-CDN-Cache-Control', 'no-store');
      c.header('X-Robots-Tag', 'noindex, nofollow');
    }
  };
}
