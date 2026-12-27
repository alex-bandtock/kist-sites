import crypto from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

export interface SecurityVariables {
  cspNonce: string;
}

export function createSecurityHeadersMiddleware(): MiddlewareHandler<{
  Variables: SecurityVariables;
}> {
  return async (c, next) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    c.set('cspNonce', nonce);

    await next();

    c.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' data:",
        `style-src 'self' 'nonce-${nonce}'`,
        `script-src 'self' 'nonce-${nonce}'`,
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  };
}
