import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { hashOpaqueToken } from '../crypto/secrets.js';
import type { AuthStore, SiteStore } from '../db/index.js';

export const ADMIN_SESSION_COOKIE_NAME = '__kist_admin_session';

export type AdminRole = 'editor' | 'admin' | 'super_admin';

export interface AdminSessionContext {
  sessionId: string;
  userId: string;
  email: string;
  role: AdminRole;
  siteId: string;
  spaceSlug: string;
}

export interface AdminAuthVariables {
  adminSession?: AdminSessionContext;
}

type TargetSiteIdResult =
  | { ok: true; siteId: string | undefined }
  | { ok: false };

function extractTargetSiteId(
  path: string,
  paramSiteId: string | undefined,
): TargetSiteIdResult {
  if (paramSiteId && paramSiteId.length > 0) {
    return { ok: true, siteId: paramSiteId };
  }
  const match = /^\/_admin\/(?:api\/sites|preview)\/([^/]+)/.exec(path);
  if (!match?.[1]) {
    return { ok: true, siteId: undefined };
  }
  try {
    return { ok: true, siteId: decodeURIComponent(match[1]) };
  } catch {
    return { ok: false };
  }
}

export function createAdminAuthMiddleware(deps: {
  authStore: AuthStore;
  siteStore: SiteStore;
}): MiddlewareHandler<{ Variables: AdminAuthVariables }> {
  return async (c, next) => {
    const rawToken = getCookie(c, ADMIN_SESSION_COOKIE_NAME);
    if (!rawToken) {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const session = await deps.authStore.findAdminSessionByTokenHash(hashOpaqueToken(rawToken));
    if (!session) {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const site = await deps.siteStore.findById(session.siteId);
    const role: AdminRole =
      session.role === 'super_admin'
        ? 'super_admin'
        : session.role === 'editor'
          ? 'editor'
          : 'admin';

    const sessionContext: AdminSessionContext = {
      sessionId: session.id,
      userId: session.userId,
      email: session.email,
      role,
      siteId: session.siteId,
      spaceSlug: site?.site.kistSpaceSlug ?? '',
    };

    c.set('adminSession', sessionContext);

    const targetResult = extractTargetSiteId(c.req.path, c.req.param('siteId'));
    if (!targetResult.ok) {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ error: 'Invalid siteId parameter' }, 400);
    }

    const targetSiteId = targetResult.siteId;
    if (targetSiteId && role !== 'super_admin' && session.siteId !== targetSiteId) {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ error: 'Forbidden' }, 403);
    }

    return next();
  };
}
