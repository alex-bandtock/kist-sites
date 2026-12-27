import crypto from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  verifyKistSitesHandoffToken,
} from '../crypto/secrets.js';
import type { AuthStore, SiteStore } from '../db/index.js';
import { ADMIN_SESSION_COOKIE_NAME } from '../middleware/auth.js';
import type { HostVariables } from '../middleware/host.js';

const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const MAGIC_LINK_TTL_SECONDS = 15 * 60; // 15 minutes
const OAUTH_STATE_COOKIE_NAME = 'kist_sites_oauth_state';
const OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

export interface MagicLinkEmailPayload {
  to: string;
  spaceSlug: string;
  verifyUrl: string;
  expiresAt: Date;
}

export interface EmailSender {
  sendMagicLink(payload: MagicLinkEmailPayload): Promise<void>;
}

export function createConsoleEmailSender(): EmailSender {
  return {
    async sendMagicLink(payload: MagicLinkEmailPayload): Promise<void> {
      console.info(
        `[kist-sites] magic link requested for ${payload.to} (space=${payload.spaceSlug}, expires=${payload.expiresAt.toISOString()}): ${payload.verifyUrl}`,
      );
    },
  };
}

export type MagicLinkEmailAuthorizer = (params: {
  email: string;
  siteId: string;
  spaceSlug: string;
}) => Promise<boolean> | boolean;

export interface AuthRoutesDeps {
  controlHost: string;
  isProduction: boolean;
  kistCmsBaseUrl?: string;
  ssoSecret?: string;
  siteStore: SiteStore;
  authStore: AuthStore;
  emailSender?: EmailSender;
  isAuthorizedMagicLinkEmail?: MagicLinkEmailAuthorizer;
  nowMs?: () => number;
}

const MagicLinkRequestSchema = z
  .object({
    email: z.string().trim().email(),
    spaceSlug: z.string().trim().min(1).max(120).optional(),
    siteId: z.string().trim().min(1).max(120).optional(),
  })
  .refine((v) => Boolean(v.spaceSlug || v.siteId), 'Either spaceSlug or siteId is required');

export function createAuthRoutes(deps: AuthRoutesDeps) {
  const router = new Hono<{ Variables: HostVariables }>();
  const emailSender = deps.emailSender ?? createConsoleEmailSender();
  const nowMs = deps.nowMs ?? (() => Date.now());

  const controlPlaneOnly: MiddlewareHandler<{ Variables: HostVariables }> = async (c, next) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }
    await next();
    c.header('Cache-Control', 'private, no-store');
  };

  router.use('/auth/*', controlPlaneOnly);

  // GET /auth/login — initiates OAuth2-style shared login with Kist CMS
  router.get('/auth/login', async (c) => {
    c.header('Cache-Control', 'private, no-store');

    const existingToken = getCookie(c, ADMIN_SESSION_COOKIE_NAME);
    if (existingToken) {
      const existingSession = await deps.authStore.findAdminSessionByTokenHash(
        hashOpaqueToken(existingToken),
      );
      if (existingSession) {
        return c.redirect('/_admin', 302);
      }
    }

    if (!deps.ssoSecret || !deps.kistCmsBaseUrl) {
      return c.redirect('/?authError=not_configured', 302);
    }

    const state = generateOpaqueToken();
    setCookie(c, OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/auth/handoff',
      secure: deps.isProduction,
      maxAge: OAUTH_STATE_TTL_SECONDS,
    });

    const cmsBase = deps.kistCmsBaseUrl.replace(/\/+$/, '');
    const spaceSlug = c.req.query('spaceSlug')?.trim();
    const qs = new URLSearchParams({ state });
    if (spaceSlug) qs.set('spaceSlug', spaceSlug);
    return c.redirect(`${cmsBase}/api/auth/sites-authorize?${qs.toString()}`, 302);
  });

  // GET /auth/handoff?token=...(&state=...)
  router.get('/auth/handoff', async (c) => {
    c.header('Cache-Control', 'private, no-store');

    if (!deps.ssoSecret) {
      return c.json({ error: 'SSO handoff is not configured' }, 501);
    }

    const expectedState = getCookie(c, OAUTH_STATE_COOKIE_NAME);
    if (expectedState) {
      const providedState = c.req.query('state')?.trim() ?? '';
      const a = Buffer.from(providedState, 'utf8');
      const b = Buffer.from(expectedState, 'utf8');
      setCookie(c, OAUTH_STATE_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'Lax',
        path: '/auth/handoff',
        secure: deps.isProduction,
        maxAge: 0,
      });
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return c.json({ error: 'Invalid or mismatched OAuth state' }, 401);
      }
    }

    const token = c.req.query('token')?.trim();
    if (!token) {
      return c.json({ error: 'Missing handoff token' }, 401);
    }

    const nowSec = Math.floor(nowMs() / 1000);
    const payload = verifyKistSitesHandoffToken(token, deps.ssoSecret, nowSec);
    if (!payload) {
      return c.json({ error: 'Invalid or expired handoff token' }, 401);
    }

    if (
      payload.role !== 'editor' &&
      payload.role !== 'admin' &&
      payload.role !== 'super_admin'
    ) {
      return c.json({ error: 'Forbidden: insufficient role' }, 403);
    }

    const jtiFresh = await deps.authStore.consumeHandoffJti(
      payload.jti,
      new Date(payload.exp * 1000),
    );
    if (!jtiFresh) {
      return c.json({ error: 'Handoff token has already been used' }, 401);
    }

    const record = await deps.siteStore.findBySpaceSlug(payload.spaceSlug);
    if (!record) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const rawSessionToken = generateOpaqueToken();
    const expiresAt = new Date(nowMs() + ADMIN_SESSION_TTL_SECONDS * 1000);
    await deps.authStore.createAdminSession({
      tokenHash: hashOpaqueToken(rawSessionToken),
      siteId: record.site.id,
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      expiresAt,
    });

    setCookie(c, ADMIN_SESSION_COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: deps.isProduction,
      maxAge: ADMIN_SESSION_TTL_SECONDS,
    });

    return c.redirect('/_admin', 302);
  });

  // GET /auth/me
  router.get('/auth/me', async (c) => {
    c.header('Cache-Control', 'private, no-store');

    const rawToken = getCookie(c, ADMIN_SESSION_COOKIE_NAME);
    if (!rawToken) {
      return c.json({ authenticated: false, error: 'Unauthorized' }, 401);
    }

    const session = await deps.authStore.findAdminSessionByTokenHash(hashOpaqueToken(rawToken));
    if (!session) {
      return c.json({ authenticated: false, error: 'Unauthorized' }, 401);
    }

    const record = await deps.siteStore.findById(session.siteId);
    const canManageDesign = session.role === 'admin' || session.role === 'super_admin';
    const sessionDto = {
      userId: session.userId,
      email: session.email,
      role: session.role,
      canManageDesign,
      siteId: session.siteId,
      spaceSlug: record?.site.kistSpaceSlug ?? '',
    };
    return c.json({
      authenticated: true,
      ...sessionDto,
      session: sessionDto,
    });
  });

  // POST /auth/logout
  router.post('/auth/logout', async (c) => {
    c.header('Cache-Control', 'private, no-store');

    const rawToken = getCookie(c, ADMIN_SESSION_COOKIE_NAME);
    if (rawToken) {
      await deps.authStore.deleteAdminSessionByTokenHash(hashOpaqueToken(rawToken));
    }

    setCookie(c, ADMIN_SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: deps.isProduction,
      maxAge: 0,
    });

    const accept = c.req.header('accept') ?? '';
    if (accept.includes('text/html') && !accept.includes('application/json')) {
      return c.redirect('/', 303);
    }

    return c.json({ ok: true });
  });

  // POST /auth/magic-link/request & alias POST /auth/magic-link
  const handleMagicLinkRequest: MiddlewareHandler<{ Variables: HostVariables }> = async (c) => {
    c.header('Cache-Control', 'private, no-store');

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const parsed = MagicLinkRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid magic link request',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        },
        400,
      );
    }

    const { email, spaceSlug, siteId } = parsed.data;
    const record = spaceSlug
      ? await deps.siteStore.findBySpaceSlug(spaceSlug)
      : siteId
        ? await deps.siteStore.findById(siteId)
        : null;
    if (record) {
      let authorized = false;
      if (deps.isAuthorizedMagicLinkEmail) {
        authorized = Boolean(
          await deps.isAuthorizedMagicLinkEmail({
            email,
            siteId: record.site.id,
            spaceSlug: record.site.kistSpaceSlug,
          }),
        );
      } else if (!deps.isProduction) {
        authorized = true;
      }

      if (!authorized) {
        return c.json({ ok: true });
      }

      const rawToken = generateOpaqueToken();
      const expiresAt = new Date(nowMs() + MAGIC_LINK_TTL_SECONDS * 1000);
      await deps.authStore.createMagicLinkToken({
        tokenHash: hashOpaqueToken(rawToken),
        siteId: record.site.id,
        email,
        expiresAt,
      });

      const reqUrl = new URL(c.req.url);
      let proto: 'http' | 'https';
      if (deps.isProduction) {
        proto = 'https';
      } else {
        const forwardedProto = c.req
          .header('x-forwarded-proto')
          ?.split(',')[0]
          ?.trim()
          .toLowerCase();
        if (forwardedProto === 'http' || forwardedProto === 'https') {
          proto = forwardedProto;
        } else {
          proto = reqUrl.protocol === 'https:' ? 'https' : 'http';
        }
      }
      const host = c.get('resolvedHost') || deps.controlHost;
      const origin = `${proto}://${host}`;
      const verifyUrl = `${origin}/auth/magic-link/verify?token=${encodeURIComponent(rawToken)}`;

      await emailSender.sendMagicLink({
        to: email,
        spaceSlug: record.site.kistSpaceSlug,
        verifyUrl,
        expiresAt,
      });
    }

    // Always return 200 to prevent space/email enumeration
    return c.json({ ok: true });
  };

  router.post('/auth/magic-link/request', handleMagicLinkRequest);
  router.post('/auth/magic-link', handleMagicLinkRequest);

  // GET /auth/magic-link/verify?token=...
  router.get('/auth/magic-link/verify', async (c) => {
    c.header('Cache-Control', 'private, no-store');

    const token = c.req.query('token')?.trim();
    if (!token) {
      return c.json({ error: 'Missing magic link token' }, 401);
    }

    const now = new Date(nowMs());
    const consumed = await deps.authStore.consumeMagicLinkToken(hashOpaqueToken(token), now);
    if (!consumed) {
      return c.json({ error: 'Invalid, expired, or already used magic link' }, 401);
    }

    const record = await deps.siteStore.findById(consumed.siteId);
    if (!record) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const rawSessionToken = generateOpaqueToken();
    const expiresAt = new Date(nowMs() + ADMIN_SESSION_TTL_SECONDS * 1000);
    await deps.authStore.createAdminSession({
      tokenHash: hashOpaqueToken(rawSessionToken),
      siteId: consumed.siteId,
      userId: `magic:${consumed.email}`,
      email: consumed.email,
      role: 'admin',
      expiresAt,
    });

    setCookie(c, ADMIN_SESSION_COOKIE_NAME, rawSessionToken, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: deps.isProduction,
      maxAge: ADMIN_SESSION_TTL_SECONDS,
    });

    return c.redirect('/_admin', 302);
  });

  return router;
}
