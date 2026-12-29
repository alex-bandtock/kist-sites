import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { TtlLruCache } from '../cache/lru.js';
import { constantTimeEqual, type SecretCipher } from '../crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../db/index.js';
import { DEFAULT_THEME_CONFIG, type SiteThemeConfig } from '../db/schema.js';
import type { DomainProvider } from '../domains/provider.js';
import { isSafeKistBaseUrl } from '../kist/urls.js';
import { evictTenantCacheForSite, type HostVariables } from '../middleware/host.js';

const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;
export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'admin',
  'sites',
  'cms',
  'mail',
  'fallback',
  'status',
  'auth',
  'preview',
  'app',
  'studio',
  'docs',
  'cdn',
  'static',
  'assets',
  'media',
  'blog',
  'support',
  'help',
  'ns1',
  'ns2',
  'mx',
  'smtp',
  'ftp',
  'dev',
  'staging',
  'dashboard',
  'login',
  'account',
  'billing',
  'webhooks',
  'edge',
  'origin',
  'proxy',
]);

const ThemeConfigSchema = z
  .object({
    themeId: z.enum(['cairn', 'civic', 'beacon']).default('cairn'),
    primaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default(DEFAULT_THEME_CONFIG.primaryColor),
    accentColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    showDonateCta: z.boolean().default(true),
    donateCtaLabel: z.string().trim().max(80).optional(),
    showGiftAidBadge: z.boolean().optional(),
    headerWordmark: z.string().trim().max(120).nullable().optional(),
    footerNote: z.string().trim().max(500).nullable().optional(),
    enabledSections: z
      .object({
        services: z.boolean(),
        events: z.boolean(),
        news: z.boolean(),
        appeals: z.boolean(),
        team: z.boolean(),
        policies: z.boolean(),
      })
      .default(DEFAULT_THEME_CONFIG.enabledSections),
  })
  .optional();

const ProvisionBodySchema = z.object({
  subdomain: z
    .string()
    .trim()
    .refine((val) => SUBDOMAIN_RE.test(val), 'Invalid subdomain format')
    .refine((val) => !RESERVED_SUBDOMAINS.has(val), 'Subdomain is reserved'),
  kistBaseUrl: z
    .string()
    .trim()
    .url('kistBaseUrl must be a valid URL')
    .refine((raw) => {
      try {
        const parsed = new URL(raw);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'kistBaseUrl must use http: or https:'),
  kistSpaceSlug: z.string().trim().min(1).max(120),
  deliveryKey: z.string().trim().min(1),
  previewKey: z.string().trim().min(1),
  webhookSecret: z.string().trim().min(1),
  defaultLocale: z.string().trim().min(2).max(16).optional(),
  enabledLocales: z.array(z.string().trim().min(2).max(16)).min(1).max(10).optional(),
  themeConfig: ThemeConfigSchema,
});

export interface ProvisionRoutesDeps {
  subdomainSuffix: string;
  isProduction?: boolean;
  provisioningSecret?: string;
  siteStore: SiteStore;
  cipher: SecretCipher;
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>;
  domainProvider: DomainProvider;
}

function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

export function createProvisionRoutes(deps: ProvisionRoutesDeps) {
  const router = new Hono<{ Variables: HostVariables }>();

  const controlPlaneAndAuth: MiddlewareHandler<{ Variables: HostVariables }> = async (c, next) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }

    c.header('Cache-Control', 'private, no-store');

    if (!deps.provisioningSecret) {
      return c.json({ error: 'Provisioning API is not configured' }, 501);
    }

    const token = extractBearerToken(c.req.header('authorization'));
    if (!token || !constantTimeEqual(token, deps.provisioningSecret)) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    return next();
  };

  router.use('/api/v1/provision/*', controlPlaneAndAuth);

  // POST /api/v1/provision
  router.post('/api/v1/provision', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const parsed = ProvisionBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid provisioning payload',
          details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        },
        400,
      );
    }

    const input = parsed.data;
    if (!isSafeKistBaseUrl(input.kistBaseUrl, { isProduction: deps.isProduction })) {
      return c.json({ error: 'Unsafe or disallowed kistBaseUrl' }, 400);
    }

    const normalizedBaseUrl = input.kistBaseUrl.replace(/\/+$/, '');
    const kistDeliveryKeyEnc = deps.cipher.encrypt(input.deliveryKey);
    const kistPreviewKeyEnc = deps.cipher.encrypt(input.previewKey);
    const kistWebhookSecretEnc = deps.cipher.encrypt(input.webhookSecret);

    const existing = await deps.siteStore.findBySpaceSlug(input.kistSpaceSlug);
    if (existing) {
      await deps.siteStore.updateSiteKistKeys(existing.site.id, {
        kistBaseUrl: normalizedBaseUrl,
        kistDeliveryKeyEnc,
        kistPreviewKeyEnc,
        kistWebhookSecretEnc,
      });

      if (input.themeConfig) {
        await deps.siteStore.updateSiteThemeConfig(
          existing.site.id,
          input.themeConfig as SiteThemeConfig,
        );
      }

      evictTenantCacheForSite(deps.tenantCache, {
        subdomain: existing.site.subdomain,
        subdomainSuffix: deps.subdomainSuffix,
        hostnames: existing.customDomains.map((d) => d.hostname),
      });

      return c.json(
        {
          siteId: existing.site.id,
          subdomain: existing.site.subdomain,
          url: `https://${existing.site.subdomain}.${deps.subdomainSuffix}`,
          status: 'provisioned' as const,
        },
        200,
      );
    }

    const conflictingSubdomain = await deps.siteStore.findBySubdomain(input.subdomain);
    if (conflictingSubdomain) {
      return c.json({ error: 'Subdomain already in use' }, 409);
    }

    const created = await deps.siteStore.createSite({
      subdomain: input.subdomain,
      kistBaseUrl: normalizedBaseUrl,
      kistSpaceSlug: input.kistSpaceSlug,
      kistDeliveryKeyEnc,
      kistPreviewKeyEnc,
      kistWebhookSecretEnc,
      defaultLocale: input.defaultLocale,
      enabledLocales: input.enabledLocales,
      themeConfig: input.themeConfig as SiteThemeConfig | undefined,
    });

    evictTenantCacheForSite(deps.tenantCache, {
      subdomain: created.site.subdomain,
      subdomainSuffix: deps.subdomainSuffix,
    });

    return c.json(
      {
        siteId: created.site.id,
        subdomain: created.site.subdomain,
        url: `https://${created.site.subdomain}.${deps.subdomainSuffix}`,
        status: 'provisioned' as const,
      },
      201,
    );
  });

  // GET /api/v1/provision/:spaceSlug — check whether a Kist CMS space is hosted in Kist Sites
  router.get('/api/v1/provision/:spaceSlug', async (c) => {
    const spaceSlug = c.req.param('spaceSlug')?.trim();
    if (!spaceSlug) {
      return c.json({ error: 'Missing spaceSlug' }, 400);
    }

    const existing = await deps.siteStore.findBySpaceSlug(spaceSlug);
    if (!existing) {
      return c.json({ hosted: false, site: null }, 200);
    }

    return c.json(
      {
        hosted: true,
        site: {
          id: existing.site.id,
          subdomain: existing.site.subdomain,
          canonicalHost: existing.canonicalHost,
          url: `https://${existing.canonicalHost}`,
        },
      },
      200,
    );
  });

  // DELETE /api/v1/provision/:spaceSlug
  router.delete('/api/v1/provision/:spaceSlug', async (c) => {
    const spaceSlug = c.req.param('spaceSlug')?.trim();
    if (!spaceSlug) {
      return c.json({ error: 'Missing spaceSlug' }, 400);
    }

    const existing = await deps.siteStore.findBySpaceSlug(spaceSlug);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const domains = await deps.siteStore.listCustomDomains(existing.site.id);
    for (const domain of domains) {
      if (domain.cloudflareHostnameId) {
        try {
          await deps.domainProvider.deleteHostname(domain.cloudflareHostnameId);
        } catch (err) {
          console.warn(
            `[kist-sites] non-fatal error deleting custom hostname ${domain.hostname} (${domain.cloudflareHostnameId}):`,
            err,
          );
        }
      }
    }

    evictTenantCacheForSite(deps.tenantCache, {
      subdomain: existing.site.subdomain,
      subdomainSuffix: deps.subdomainSuffix,
      hostnames: domains.map((d) => d.hostname),
    });

    await deps.siteStore.deleteSite(existing.site.id);

    return c.json({ ok: true, deletedSpaceSlug: spaceSlug }, 200);
  });

  return router;
}
