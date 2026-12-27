import fs from 'node:fs';
import path from 'node:path';
import { Hono, type MiddlewareHandler } from 'hono';
import { TtlLruCache } from './cache/lru.js';
import type { CachePurger } from './cache/purger.js';
import type { SecretCipher } from './crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from './db/index.js';
import type { DnsResolver } from './domains/dns.js';
import { createNoopDomainProvider, type DomainProvider } from './domains/provider.js';
import {
  createKistSiteContentClient,
  type ContentClientFactory,
} from './kist/blueprinted.js';
import {
  createHostResolutionMiddleware,
  type HostVariables,
} from './middleware/host.js';
import {
  createPreviewMiddleware,
  type PreviewVariables,
} from './middleware/preview.js';
import {
  createSecurityHeadersMiddleware,
  type SecurityVariables,
} from './middleware/security.js';
import { createAdminRoutes } from './routes/admin.js';
import { createHealthRoutes } from './routes/health.js';
import { createMediaProxyRoutes } from './routes/media.js';
import { createPreviewRoutes } from './routes/preview.js';
import { createPublicSiteRoutes } from './routes/public.js';
import { createSeoRoutes } from './routes/seo.js';
import { createWebhookRoutes } from './routes/webhooks.js';

export interface CreateAppDeps {
  controlHost: string;
  subdomainSuffix: string;
  previewSigningSecret: string;
  isProduction: boolean;
  store: SiteStore;
  cipher: SecretCipher;
  purger: CachePurger;
  domainProvider?: DomainProvider;
  fallbackOrigin?: string;
  dnsResolver?: DnsResolver;
  adminAuthMiddleware?: MiddlewareHandler;
  customiserDistDir?: string;
  createContentClient?: ContentClientFactory;
  fetchImpl?: typeof fetch;
}

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function getRawPathname(rawUrl: string): string {
  const schemeIdx = rawUrl.indexOf('://');
  const pathStart = schemeIdx >= 0 ? rawUrl.indexOf('/', schemeIdx + 3) : rawUrl.indexOf('/');
  if (pathStart < 0) return '/';
  const queryIdx = rawUrl.indexOf('?', pathStart);
  const hashIdx = rawUrl.indexOf('#', pathStart);
  let end = rawUrl.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return rawUrl.slice(pathStart, end);
}

function hasUnsafePathSequence(rawPath: string): boolean {
  if (
    rawPath.includes('..') ||
    rawPath.includes('\\') ||
    rawPath.includes('\0') ||
    /%00/i.test(rawPath) ||
    /%2e/i.test(rawPath) ||
    /%5c/i.test(rawPath)
  ) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(rawPath);
    if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function isWithinRoot(resolvedPath: string, rootDir: string): boolean {
  return resolvedPath === rootDir || resolvedPath.startsWith(rootDir + path.sep);
}

function createCustomiserStaticRoutes(customiserDistDir: string) {
  const router = new Hono<{
    Variables: HostVariables & PreviewVariables & SecurityVariables;
  }>();

  let distRoot: string | null = null;
  try {
    distRoot = fs.realpathSync(customiserDistDir);
  } catch {
    distRoot = null;
  }

  const serveSpa = (c: {
    get: (k: 'isControlPlane') => boolean;
    req: { url: string; path: string };
    header: (k: string, v: string) => void;
    body: (data: Uint8Array, status?: 200) => Response;
    text: (text: string, status?: 400 | 404) => Response;
  }) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }

    const reqPath = c.req.path;
    // Never intercept /_admin/api/* or /_admin/preview/* fallthroughs
    if (
      reqPath === '/_admin/api' ||
      reqPath.startsWith('/_admin/api/') ||
      reqPath === '/_admin/preview' ||
      reqPath.startsWith('/_admin/preview/')
    ) {
      return c.text('Not found', 404);
    }

    const rawPathname = getRawPathname(c.req.url);
    if (hasUnsafePathSequence(rawPathname) || hasUnsafePathSequence(reqPath)) {
      return c.text('Bad request', 400);
    }

    if (!distRoot) {
      return c.text('Not found', 404);
    }

    let relativeSubpath = reqPath.slice('/_admin'.length);
    if (relativeSubpath.startsWith('/')) {
      relativeSubpath = relativeSubpath.slice(1);
    }

    const isAssetsRequest =
      relativeSubpath === 'assets' || relativeSubpath.startsWith('assets/');

    if (relativeSubpath.length > 0) {
      const candidate = path.join(distRoot, relativeSubpath);
      if (isWithinRoot(path.resolve(candidate), distRoot)) {
        try {
          const realCandidate = fs.realpathSync(candidate);
          if (!isWithinRoot(realCandidate, distRoot)) {
            return c.text('Not found', 404);
          }
          const stat = fs.statSync(realCandidate);
          if (stat.isFile()) {
            const ext = path.extname(realCandidate).toLowerCase();
            const contentType = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
            c.header('Content-Type', contentType);
            c.header(
              'Cache-Control',
              isAssetsRequest ? 'public, max-age=31536000, immutable' : 'no-cache',
            );
            const data = fs.readFileSync(realCandidate);
            return c.body(new Uint8Array(data), 200);
          }
        } catch {
          // File does not exist; fall through to 404 for assets or index.html for SPA routes
        }
      }
    }

    if (isAssetsRequest) {
      return c.text('Not found', 404);
    }

    // Client-side SPA fallback -> index.html
    const indexPath = path.join(distRoot, 'index.html');
    try {
      const realIndex = fs.realpathSync(indexPath);
      if (!isWithinRoot(realIndex, distRoot)) {
        return c.text('Not found', 404);
      }
      const data = fs.readFileSync(realIndex);
      c.header('Content-Type', 'text/html; charset=utf-8');
      c.header('Cache-Control', 'no-cache');
      return c.body(new Uint8Array(data), 200);
    } catch {
      return c.text('Not found', 404);
    }
  };

  router.get('/_admin', (c) => serveSpa(c));
  router.get('/_admin/*', (c) => serveSpa(c));

  return router;
}

export function createApp(deps: CreateAppDeps) {
  const app = new Hono<{
    Variables: HostVariables & PreviewVariables & SecurityVariables;
  }>();

  const tenantCache = new TtlLruCache<string, ResolvedSiteRecord | null>(500, 60_000);
  const createContentClient = deps.createContentClient ?? createKistSiteContentClient;
  const domainProvider = deps.domainProvider ?? createNoopDomainProvider();
  const fallbackOrigin = deps.fallbackOrigin ?? 'fallback.kistsites.org.uk';

  // Global security headers (CSP nonce, HSTS, nosniff, Referrer-Policy)
  app.use('*', createSecurityHeadersMiddleware());

  // Health checks bypass tenant host resolution (Cloud Run probes hit internal host/IP)
  app.route('/', createHealthRoutes({ store: deps.store }));

  // Webhook ingress runs on platform control host (or directly via Cloud Run URL)
  app.route(
    '/',
    createWebhookRoutes({
      store: deps.store,
      cipher: deps.cipher,
      purger: deps.purger,
      tenantCache,
      subdomainSuffix: deps.subdomainSuffix,
    }),
  );

  // Tenant Host resolution + Live Draft Preview detection for all public charity routes
  app.use(
    '*',
    createHostResolutionMiddleware({
      controlHost: deps.controlHost,
      subdomainSuffix: deps.subdomainSuffix,
      store: deps.store,
      tenantCache,
    }),
  );
  app.use('*', createPreviewMiddleware({ previewSigningSecret: deps.previewSigningSecret }));

  // Control plane root info (registered before public site routes so GET / is not shadowed)
  app.get('/', (c, next) => {
    if (c.get('isControlPlane')) {
      c.header('Cache-Control', 'no-store');
      return c.json({
        service: 'kist-sites',
        status: 'ok',
        message: 'Kist Sites multi-tenant control plane',
      });
    }
    return next();
  });

  // Control-plane Admin REST API & Same-Origin Live Preview (before static SPA & public routes)
  app.route(
    '/',
    createAdminRoutes({
      controlHost: deps.controlHost,
      subdomainSuffix: deps.subdomainSuffix,
      previewSigningSecret: deps.previewSigningSecret,
      fallbackOrigin,
      store: deps.store,
      cipher: deps.cipher,
      tenantCache,
      domainProvider,
      createContentClient,
      dnsResolver: deps.dnsResolver,
      fetchImpl: deps.fetchImpl,
      authMiddleware: deps.adminAuthMiddleware,
    }),
  );

  // Static Site Customiser SPA served at /_admin/* on control plane only
  if (deps.customiserDistDir) {
    app.route('/', createCustomiserStaticRoutes(deps.customiserDistDir));
  }

  app.route(
    '/',
    createPreviewRoutes({
      previewSigningSecret: deps.previewSigningSecret,
      isProduction: deps.isProduction,
    }),
  );
  app.route('/', createMediaProxyRoutes({ fetchImpl: deps.fetchImpl }));
  app.route('/', createSeoRoutes({ cipher: deps.cipher, createContentClient }));
  app.route('/', createPublicSiteRoutes({ cipher: deps.cipher, createContentClient }));

  app.notFound((c) => c.text('Not found', 404));

  return app;
}
