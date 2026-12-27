import crypto from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

export interface SecurityVariables {
  cspNonce: string;
  allowSameOriginFrame?: boolean;
}

export function createSecurityHeadersMiddleware(): MiddlewareHandler<{
  Variables: SecurityVariables & { isControlPlane?: boolean };
}> {
  return async (c, next) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    c.set('cspNonce', nonce);

    await next();

    const path = c.req.path;
    const isControlPlane = Boolean(c.get('isControlPlane'));
    const allowSameOriginFrame = isControlPlane && c.get('allowSameOriginFrame') === true;
    const isAdminSpa =
      isControlPlane &&
      c.res.status < 400 &&
      (path === '/_admin' ||
        (path.startsWith('/_admin/') &&
          !path.startsWith('/_admin/preview/') &&
          !path.startsWith('/_admin/api/')));

    const csp = isAdminSpa
      ? [
          "default-src 'self'",
          "img-src 'self' data: https:",
          "style-src 'self' 'unsafe-inline'",
          "script-src 'self'",
          "font-src 'self'",
          "frame-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'",
        ].join('; ')
      : [
          "default-src 'self'",
          "img-src 'self' data:",
          `style-src 'self' 'nonce-${nonce}'`,
          `script-src 'self' 'nonce-${nonce}'`,
          "font-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          allowSameOriginFrame ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
        ].join('; ');

    c.header('Content-Security-Policy', csp);
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  };
}
