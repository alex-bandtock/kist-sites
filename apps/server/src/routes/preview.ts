import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { verifyPreviewToken } from '../crypto/secrets.js';
import type { HostVariables } from '../middleware/host.js';
import { PREVIEW_COOKIE_NAME } from '../middleware/preview.js';

const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

function sanitizeRedirectPath(raw: string | undefined): string {
  if (!raw || CONTROL_CHARS_RE.test(raw)) return '/';
  const trimmed = raw.trim();
  // Strict relative path only (prevent open redirects, HTAB bypasses, and CRLF header injection)
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    CONTROL_CHARS_RE.test(trimmed)
  ) {
    return '/';
  }
  try {
    const parsed = new URL(trimmed, 'https://placeholder.invalid');
    if (parsed.origin !== 'https://placeholder.invalid' || !parsed.pathname.startsWith('/')) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

export function createPreviewRoutes(deps: {
  previewSigningSecret: string;
  isProduction: boolean;
}) {
  const router = new Hono<{ Variables: HostVariables }>();

  router.get('/_preview/enter', (c) => {
    const tenant = c.get('tenant');
    if (!tenant) return c.text('Site not found', 404);

    const token = c.req.query('token');
    if (!token || !verifyPreviewToken(deps.previewSigningSecret, token, tenant.site.id)) {
      c.header('Cache-Control', 'private, no-store');
      return c.text('Invalid or expired preview token', 401);
    }

    setCookie(c, PREVIEW_COOKIE_NAME, token, {
      httpOnly: true,
      secure: deps.isProduction,
      sameSite: 'Lax',
      path: '/',
      maxAge: 900,
    });

    c.header('Cache-Control', 'private, no-store');
    const target = sanitizeRedirectPath(c.req.query('redirect'));
    return c.redirect(target, 302);
  });

  router.post('/_preview/exit', (c) => {
    deleteCookie(c, PREVIEW_COOKIE_NAME, { path: '/' });
    c.header('Cache-Control', 'private, no-store');
    const referer = c.req.header('referer');
    let target = '/';
    if (referer) {
      try {
        const refUrl = new URL(referer);
        target = sanitizeRedirectPath(refUrl.pathname);
      } catch {
        target = '/';
      }
    }
    return c.redirect(target, 303);
  });

  return router;
}
