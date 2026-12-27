import { Hono } from 'hono';
import { TtlLruCache } from './cache/lru.js';
import type { CachePurger } from './cache/purger.js';
import type { SecretCipher } from './crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from './db/index.js';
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
  createContentClient?: ContentClientFactory;
  fetchImpl?: typeof fetch;
}

export function createApp(deps: CreateAppDeps) {
  const app = new Hono<{
    Variables: HostVariables & PreviewVariables & SecurityVariables;
  }>();

  const tenantCache = new TtlLruCache<string, ResolvedSiteRecord | null>(500, 60_000);
  const createContentClient = deps.createContentClient ?? createKistSiteContentClient;
  const _domainProvider = deps.domainProvider ?? createNoopDomainProvider();
  const _fallbackOrigin = deps.fallbackOrigin ?? 'fallback.kistsites.org.uk';
  void _domainProvider;
  void _fallbackOrigin;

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
