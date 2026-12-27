import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { isSafeBlockUrl } from '../blocks/schema.js';
import type { TtlLruCache } from '../cache/lru.js';
import { signPreviewToken, type SecretCipher } from '../crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../db/index.js';
import type { CustomDomainRow, SiteRow, SiteThemeConfig } from '../db/schema.js';
import { pollDomainVerification, type DnsResolver } from '../domains/dns.js';
import type { DomainProvider } from '../domains/provider.js';
import {
  UK_REGISTRARS,
  generateVolunteerDnsEmail,
  getRegistrarDnsGuide,
  type UkRegistrarId,
} from '../domains/registrars.js';
import type { ContentClientFactory } from '../kist/blueprinted.js';
import { isSafeKistBaseUrl } from '../kist/urls.js';
import type { AdminAuthVariables } from '../middleware/auth.js';
import {
  evictTenantCacheForSite,
  normalizeHost,
  type HostVariables,
} from '../middleware/host.js';
import type { PreviewVariables } from '../middleware/preview.js';
import type { SecurityVariables } from '../middleware/security.js';
import { SiteLayout } from '../themes/SiteLayout.js';
import { HomePage } from '../themes/cairn/pages.js';
import { parseHexColor } from '../themes/contrast.js';
import { listThemes } from '../themes/registry.js';
import { resolveThemeTokens, validateBrandColorForTheme } from '../themes/tokens.js';
import { injectPreviewBridge } from '../preview/bridge.js';
import { proxyKistAsset } from './media.js';

type AppVariables = HostVariables & PreviewVariables & SecurityVariables & AdminAuthVariables;

export interface AdminRoutesDeps {
  controlHost: string;
  subdomainSuffix: string;
  isProduction?: boolean;
  previewSigningSecret: string;
  fallbackOrigin: string;
  store: SiteStore;
  cipher: SecretCipher;
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>;
  domainProvider: DomainProvider;
  createContentClient: ContentClientFactory;
  dnsResolver?: DnsResolver;
  fetchImpl?: typeof fetch;
  authMiddleware?: MiddlewareHandler;
}

export interface SanitizedSiteDto {
  id: string;
  subdomain: string;
  kistBaseUrl: string;
  kistSpaceSlug: string;
  hasDeliveryKey: boolean;
  hasPreviewKey: boolean;
  hasWebhookSecret: boolean;
  defaultLocale: string;
  enabledLocales: string[];
  themeConfig: SiteThemeConfig;
  isActive: boolean;
  canonicalHost: string;
  customDomains: CustomDomainRow[];
  createdAt: Date;
  updatedAt: Date;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_THEME_IDS = new Set(['cairn', 'civic', 'beacon']);
const VALID_REGISTRAR_IDS: readonly UkRegistrarId[] = [
  '123-reg',
  'godaddy-uk',
  'ionos',
  'fasthosts',
  'mythic-beasts',
  'namecheap',
];

const RegistrarIdSchema = z.enum([
  '123-reg',
  'godaddy-uk',
  'ionos',
  'fasthosts',
  'mythic-beasts',
  'namecheap',
]);

const NavItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  href: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine(isSafeBlockUrl, 'Navigation link URL uses a disallowed scheme or unsafe format'),
  labels: z.record(z.string().trim().min(1).max(16), z.string().trim().min(1).max(80)),
  visible: z.boolean().optional(),
});

const ThemeUpdateSchema = z.object({
  themeId: z.enum(['cairn', 'civic', 'beacon']),
  primaryColor: z.string().trim().regex(HEX_COLOR_RE, 'Primary colour must be a 6-digit hex colour (#RRGGBB)'),
  accentColor: z
    .union([
      z.string().trim().regex(HEX_COLOR_RE, 'Accent colour must be a 6-digit hex colour (#RRGGBB)'),
      z.literal(''),
      z.null(),
    ])
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  showDonateCta: z.boolean(),
  donateCtaLabel: z.string().trim().max(80).optional(),
  showGiftAidBadge: z.boolean().optional(),
  headerWordmark: z.string().trim().max(120).nullable().optional(),
  footerNote: z.string().trim().max(500).nullable().optional(),
  enabledSections: z.object({
    services: z.boolean(),
    events: z.boolean(),
    news: z.boolean(),
    appeals: z.boolean(),
    team: z.boolean(),
    policies: z.boolean(),
  }),
  navItems: z.array(NavItemSchema).max(20).optional(),
});

const ThemePatchSchema = ThemeUpdateSchema.partial().extend({
  enabledSections: ThemeUpdateSchema.shape.enabledSections.partial().optional(),
});

const KeysUpdateSchema = z
  .object({
    deliveryKey: z.string().trim().min(1).optional(),
    previewKey: z.string().trim().min(1).optional(),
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
      }, 'kistBaseUrl must use http: or https:')
      .optional(),
  })
  .refine(
    (v) => Boolean(v.deliveryKey || v.previewKey || v.kistBaseUrl),
    'At least one of deliveryKey, previewKey, or kistBaseUrl must be provided',
  );

const AddDomainSchema = z.object({
  hostname: z.string().trim().min(1).max(253),
  registrarId: RegistrarIdSchema.optional(),
  isCanonical: z.boolean().optional(),
});

const VolunteerEmailSchema = z.object({
  charityName: z.string().trim().min(1).max(160),
  hostname: z.string().trim().min(1).max(253),
  registrarId: RegistrarIdSchema.optional(),
  txtName: z.string().trim().max(253).nullable().optional(),
  txtValue: z.string().trim().max(512).nullable().optional(),
  senderName: z.string().trim().max(120).optional(),
});

function serializeSite(record: ResolvedSiteRecord): SanitizedSiteDto {
  const { site, customDomains, canonicalHost } = record;
  return {
    id: site.id,
    subdomain: site.subdomain,
    kistBaseUrl: site.kistBaseUrl,
    kistSpaceSlug: site.kistSpaceSlug,
    hasDeliveryKey: Boolean(site.kistDeliveryKeyEnc),
    hasPreviewKey: Boolean(site.kistPreviewKeyEnc),
    hasWebhookSecret: Boolean(site.kistWebhookSecretEnc),
    defaultLocale: site.defaultLocale,
    enabledLocales: site.enabledLocales,
    themeConfig: site.themeConfig,
    isActive: site.isActive,
    canonicalHost,
    customDomains,
    createdAt: site.createdAt,
    updatedAt: site.updatedAt,
  };
}

function isDuplicateError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === '23505') return true;
  const msg = (err as { message?: unknown }).message;
  return typeof msg === 'string' && /unique|duplicate|already exists/i.test(msg);
}

function isValidRegistrarId(val: string | undefined): val is UkRegistrarId {
  return Boolean(val && (VALID_REGISTRAR_IDS as readonly string[]).includes(val));
}

async function preflightKistKey(params: {
  baseUrl: string;
  spaceSlug: string;
  apiKey: string;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; status?: number; message?: string }> {
  const trimmedBase = params.baseUrl.replace(/\/+$/, '');
  const url = `${trimmedBase}/api/v1/spaces/${encodeURIComponent(params.spaceSlug)}/content-types`;
  try {
    const res = await params.fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `Kist CMS rejected the key with HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach Kist CMS',
    };
  }
}

export function createAdminRoutes(deps: AdminRoutesDeps) {
  const router = new Hono<{ Variables: AppVariables }>();
  const fetchImpl = deps.fetchImpl ?? fetch;

  // Enforce control plane on all /_admin/api/* and /_admin/preview/* routes FIRST
  const controlPlaneOnly: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }
    return next();
  };

  router.use('/_admin/api/*', controlPlaneOnly);
  router.use('/_admin/preview/*', controlPlaneOnly);

  // Optional auth seam (e.g. M4B __kist_admin_session middleware)
  if (deps.authMiddleware) {
    router.use('/_admin/api/*', deps.authMiddleware);
    router.use('/_admin/preview/*', deps.authMiddleware);
  }

  // Prevent caching on all admin API responses
  router.use('/_admin/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  });

  // Design, API keys, and Custom Domain mutations are restricted to admin / super_admin
  const requireDesignAdmin: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    const session = c.get('adminSession');
    if (session && session.role === 'editor') {
      return c.json(
        { error: 'Forbidden: only space administrators can manage design, API keys, or custom domains' },
        403,
      );
    }
    return next();
  };

  router.put('/_admin/api/sites/:siteId/theme', requireDesignAdmin);
  router.patch('/_admin/api/sites/:siteId/theme', requireDesignAdmin);
  router.put('/_admin/api/sites/:siteId/keys', requireDesignAdmin);
  router.post('/_admin/api/sites/:siteId/domains', requireDesignAdmin);
  router.post('/_admin/api/sites/:siteId/domains/:domainId/verify', requireDesignAdmin);
  router.post('/_admin/api/sites/:siteId/domains/:domainId/canonical', requireDesignAdmin);
  router.delete('/_admin/api/sites/:siteId/domains/:domainId', requireDesignAdmin);

  function evictCacheForRecord(record: ResolvedSiteRecord, extraHosts: string[] = []) {
    evictTenantCacheForSite(deps.tenantCache, {
      subdomain: record.site.subdomain,
      subdomainSuffix: deps.subdomainSuffix,
      hostnames: [
        ...record.customDomains.map((d) => d.hostname),
        ...extraHosts,
      ],
    });
  }

  // 1. GET /_admin/api/sites
  router.get('/_admin/api/sites', async (c) => {
    const adminSession = c.get('adminSession');
    const records = await deps.store.listSites();
    const visible =
      adminSession && adminSession.role !== 'super_admin'
        ? records.filter((r) => r.site.id === adminSession.siteId)
        : records;
    return c.json({
      sites: visible.map(serializeSite),
    });
  });

  // 2. GET /_admin/api/sites/:siteId
  router.get('/_admin/api/sites/:siteId', async (c) => {
    const siteId = c.req.param('siteId');
    const record = await deps.store.findById(siteId);
    if (!record) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const themeConfig = record.site.themeConfig;
    const primaryContrast = validateBrandColorForTheme(themeConfig.primaryColor, themeConfig.themeId);
    const accentContrast = themeConfig.accentColor
      ? validateBrandColorForTheme(themeConfig.accentColor, themeConfig.themeId)
      : null;

    const themes = listThemes().map(({ css: _css, ...meta }) => meta);

    return c.json({
      site: serializeSite(record),
      themeConfig,
      resolvedTokens: resolveThemeTokens(themeConfig),
      contrastReport: {
        primary: primaryContrast,
        accent: accentContrast,
      },
      themes,
      customDomains: record.customDomains,
      canonicalHost: record.canonicalHost,
      fallbackOrigin: deps.fallbackOrigin,
      registrars: UK_REGISTRARS,
    });
  });

  // 3. PUT /_admin/api/sites/:siteId/theme
  router.put('/_admin/api/sites/:siteId/theme', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = ThemeUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid theme configuration',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        422,
      );
    }

    const validated = parsed.data;

    // Server-side WCAG 2.1 AA contrast guardrail (>= 4.5:1 on both surface and surfaceAlt)
    const primaryReport = validateBrandColorForTheme(validated.primaryColor, validated.themeId);
    if (!primaryReport.valid) {
      return c.json(
        {
          error:
            primaryReport.message ??
            'Primary colour fails WCAG 2.1 AA contrast (minimum 4.5:1 required)',
          field: 'primaryColor',
          contrast: primaryReport,
        },
        422,
      );
    }

    const accentReport = validated.accentColor
      ? validateBrandColorForTheme(validated.accentColor, validated.themeId)
      : null;
    if (accentReport && !accentReport.valid) {
      return c.json(
        {
          error:
            accentReport.message ??
            'Accent colour fails WCAG 2.1 AA contrast (minimum 4.5:1 required)',
          field: 'accentColor',
          contrast: accentReport,
        },
        422,
      );
    }

    const nextThemeConfig: SiteThemeConfig = {
      themeId: validated.themeId,
      primaryColor: validated.primaryColor,
      ...(validated.accentColor ? { accentColor: validated.accentColor } : {}),
      showDonateCta: validated.showDonateCta,
      ...(validated.donateCtaLabel !== undefined
        ? { donateCtaLabel: validated.donateCtaLabel }
        : {}),
      ...(validated.showGiftAidBadge !== undefined
        ? { showGiftAidBadge: validated.showGiftAidBadge }
        : {}),
      ...(validated.headerWordmark !== undefined
        ? { headerWordmark: validated.headerWordmark }
        : {}),
      ...(validated.footerNote !== undefined ? { footerNote: validated.footerNote } : {}),
      enabledSections: validated.enabledSections,
      ...(validated.navItems !== undefined ? { navItems: validated.navItems } : {}),
    };

    const updatedSite = await deps.store.updateSiteThemeConfig(siteId, nextThemeConfig);
    if (!updatedSite) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const updatedRecord: ResolvedSiteRecord = {
      ...existing,
      site: updatedSite,
    };
    evictCacheForRecord(updatedRecord);

    return c.json({
      site: serializeSite(updatedRecord),
      themeConfig: nextThemeConfig,
      resolvedTokens: resolveThemeTokens(nextThemeConfig),
      contrast: {
        primary: primaryReport,
        accent: accentReport,
      },
    });
  });

  // 3b. PATCH /_admin/api/sites/:siteId/theme
  router.patch('/_admin/api/sites/:siteId/theme', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = ThemePatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid theme configuration',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        422,
      );
    }

    const validated = parsed.data;
    const current = existing.site.themeConfig;
    const hasAccentColorField =
      typeof rawBody === 'object' && rawBody !== null && 'accentColor' in rawBody;

    const nextThemeId = validated.themeId ?? current.themeId;
    const nextPrimaryColor = validated.primaryColor ?? current.primaryColor;
    const nextAccentColor = hasAccentColorField ? validated.accentColor : current.accentColor;

    // Server-side WCAG 2.1 AA contrast guardrail (>= 4.5:1 on both surface and surfaceAlt)
    const primaryReport = validateBrandColorForTheme(nextPrimaryColor, nextThemeId);
    if (!primaryReport.valid) {
      return c.json(
        {
          error:
            primaryReport.message ??
            'Primary colour fails WCAG 2.1 AA contrast (minimum 4.5:1 required)',
          field: 'primaryColor',
          contrast: primaryReport,
        },
        422,
      );
    }

    const accentReport = nextAccentColor
      ? validateBrandColorForTheme(nextAccentColor, nextThemeId)
      : null;
    if (accentReport && !accentReport.valid) {
      return c.json(
        {
          error:
            accentReport.message ??
            'Accent colour fails WCAG 2.1 AA contrast (minimum 4.5:1 required)',
          field: 'accentColor',
          contrast: accentReport,
        },
        422,
      );
    }

    const nextDonateCtaLabel =
      validated.donateCtaLabel !== undefined ? validated.donateCtaLabel : current.donateCtaLabel;
    const nextShowGiftAidBadge =
      validated.showGiftAidBadge !== undefined
        ? validated.showGiftAidBadge
        : current.showGiftAidBadge;
    const nextHeaderWordmark =
      validated.headerWordmark !== undefined ? validated.headerWordmark : current.headerWordmark;
    const nextFooterNote =
      validated.footerNote !== undefined ? validated.footerNote : current.footerNote;
    const nextNavItems =
      validated.navItems !== undefined ? validated.navItems : current.navItems;

    const nextThemeConfig: SiteThemeConfig = {
      themeId: nextThemeId,
      primaryColor: nextPrimaryColor,
      ...(nextAccentColor ? { accentColor: nextAccentColor } : {}),
      showDonateCta: validated.showDonateCta ?? current.showDonateCta,
      ...(nextDonateCtaLabel !== undefined ? { donateCtaLabel: nextDonateCtaLabel } : {}),
      ...(nextShowGiftAidBadge !== undefined ? { showGiftAidBadge: nextShowGiftAidBadge } : {}),
      ...(nextHeaderWordmark !== undefined ? { headerWordmark: nextHeaderWordmark } : {}),
      ...(nextFooterNote !== undefined ? { footerNote: nextFooterNote } : {}),
      enabledSections: {
        ...current.enabledSections,
        ...(validated.enabledSections ?? {}),
      },
      ...(nextNavItems !== undefined ? { navItems: nextNavItems } : {}),
    };

    const updatedSite = await deps.store.updateSiteThemeConfig(siteId, nextThemeConfig);
    if (!updatedSite) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const updatedRecord: ResolvedSiteRecord = {
      ...existing,
      site: updatedSite,
    };
    evictCacheForRecord(updatedRecord);

    return c.json({
      site: serializeSite(updatedRecord),
      themeConfig: nextThemeConfig,
      resolvedTokens: resolveThemeTokens(nextThemeConfig),
      contrast: {
        primary: primaryReport,
        accent: accentReport,
      },
    });
  });

  // 4. PUT /_admin/api/sites/:siteId/keys
  router.put('/_admin/api/sites/:siteId/keys', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = KeysUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid key rotation payload',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        422,
      );
    }

    const { deliveryKey, previewKey, kistBaseUrl } = parsed.data;
    const normalizedNewBaseUrl = kistBaseUrl ? kistBaseUrl.replace(/\/+$/, '') : undefined;
    const normalizedExistingBaseUrl = existing.site.kistBaseUrl.replace(/\/+$/, '');

    if (normalizedNewBaseUrl) {
      if (!isSafeKistBaseUrl(normalizedNewBaseUrl, { isProduction: deps.isProduction })) {
        return c.json(
          {
            error: 'Unsafe or disallowed kistBaseUrl',
            field: 'kistBaseUrl',
          },
          400,
        );
      }
      if (normalizedNewBaseUrl !== normalizedExistingBaseUrl && !deliveryKey) {
        return c.json(
          {
            error: 'A new deliveryKey must be provided when changing kistBaseUrl',
            field: 'deliveryKey',
          },
          400,
        );
      }
    }

    const effectiveBaseUrl = normalizedNewBaseUrl ?? normalizedExistingBaseUrl;

    // Live pre-flight checks BEFORE encrypting or persisting
    if (deliveryKey) {
      const check = await preflightKistKey({
        baseUrl: effectiveBaseUrl,
        spaceSlug: existing.site.kistSpaceSlug,
        apiKey: deliveryKey,
        fetchImpl,
      });
      if (!check.ok) {
        return c.json(
          {
            error: `Delivery key pre-flight check failed: ${check.message ?? 'unknown error'}`,
            field: 'deliveryKey',
          },
          422,
        );
      }
    }

    if (previewKey) {
      const check = await preflightKistKey({
        baseUrl: effectiveBaseUrl,
        spaceSlug: existing.site.kistSpaceSlug,
        apiKey: previewKey,
        fetchImpl,
      });
      if (!check.ok) {
        return c.json(
          {
            error: `Preview key pre-flight check failed: ${check.message ?? 'unknown error'}`,
            field: 'previewKey',
          },
          422,
        );
      }
    }

    const updatedSite = await deps.store.updateSiteKistKeys(siteId, {
      ...(normalizedNewBaseUrl ? { kistBaseUrl: normalizedNewBaseUrl } : {}),
      ...(deliveryKey ? { kistDeliveryKeyEnc: deps.cipher.encrypt(deliveryKey) } : {}),
      ...(previewKey ? { kistPreviewKeyEnc: deps.cipher.encrypt(previewKey) } : {}),
    });

    if (!updatedSite) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const updatedRecord: ResolvedSiteRecord = {
      ...existing,
      site: updatedSite,
    };
    evictCacheForRecord(updatedRecord);

    return c.json({
      site: serializeSite(updatedRecord),
    });
  });

  // 5a. GET /_admin/api/sites/:siteId/domains
  router.get('/_admin/api/sites/:siteId/domains', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }
    const domains = await deps.store.listCustomDomains(siteId);
    return c.json({
      domains,
      fallbackOrigin: deps.fallbackOrigin,
    });
  });

  // 5b. POST /_admin/api/sites/:siteId/domains
  router.post('/_admin/api/sites/:siteId/domains', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = AddDomainSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid domain request',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        422,
      );
    }

    const rawHostname = parsed.data.hostname;
    if (rawHostname.includes(',') || rawHostname.includes(':')) {
      return c.json(
        {
          error: 'Please enter a valid custom domain name without commas or ports',
          field: 'hostname',
        },
        422,
      );
    }

    const normalized = normalizeHost(rawHostname);
    const controlNormalized = normalizeHost(deps.controlHost);
    const suffixNormalized = deps.subdomainSuffix.toLowerCase();

    if (
      !normalized ||
      !normalized.includes('.') ||
      normalized === 'localhost' ||
      normalized.endsWith('.localhost') ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(normalized) ||
      normalized === controlNormalized ||
      normalized === suffixNormalized ||
      normalized.endsWith(`.${suffixNormalized}`)
    ) {
      return c.json(
        {
          error: 'Please enter a valid custom domain name (cannot be an IP address, platform subdomain, or localhost)',
          field: 'hostname',
        },
        422,
      );
    }

    const registration = await deps.domainProvider.registerHostname(normalized);
    if (registration.status === 'failed') {
      return c.json(
        {
          error:
            registration.errors?.join('; ') ||
            'Failed to register custom hostname with DNS/TLS provider',
        },
        502,
      );
    }

    let created: CustomDomainRow;
    try {
      created = await deps.store.createCustomDomain({
        siteId,
        hostname: normalized,
        isCanonical: parsed.data.isCanonical ?? false,
        status: registration.status,
        cloudflareHostnameId: registration.providerHostnameId,
        sslStatus: registration.sslStatus,
        verificationTxtName: registration.dcvTxtName ?? null,
        verificationTxtValue: registration.dcvTxtValue ?? null,
      });
    } catch (err) {
      if (registration.providerHostnameId) {
        await deps.domainProvider.deleteHostname(registration.providerHostnameId).catch(() => {});
      }
      if (isDuplicateError(err)) {
        return c.json({ error: `Domain ${normalized} is already registered` }, 409);
      }
      throw err;
    }

    evictCacheForRecord(existing, [normalized]);

    const registrarId: UkRegistrarId = parsed.data.registrarId ?? '123-reg';
    const instructions = getRegistrarDnsGuide(registrarId, {
      hostname: normalized,
      fallbackOrigin: deps.fallbackOrigin,
      txtName: created.verificationTxtName,
      txtValue: created.verificationTxtValue,
    });
    const volunteerEmail = generateVolunteerDnsEmail({
      charityName: existing.site.themeConfig.headerWordmark || existing.site.subdomain,
      hostname: normalized,
      fallbackOrigin: deps.fallbackOrigin,
      txtName: created.verificationTxtName,
      txtValue: created.verificationTxtValue,
      registrarId,
    });

    return c.json(
      {
        ...created,
        domain: created,
        instructions,
        volunteerEmail,
      },
      201,
    );
  });

  // 5c. POST /_admin/api/sites/:siteId/domains/:domainId/verify
  router.post('/_admin/api/sites/:siteId/domains/:domainId/verify', async (c) => {
    const siteId = c.req.param('siteId');
    const domainId = c.req.param('domainId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const domain = await deps.store.getCustomDomain(siteId, domainId);
    if (!domain) {
      return c.json({ error: 'Custom domain not found' }, 404);
    }

    const summary = await pollDomainVerification({
      hostname: domain.hostname,
      expectedCnameTarget: deps.fallbackOrigin,
      acceptedCnameTargets: [`${existing.site.subdomain}.${deps.subdomainSuffix}`],
      expectedTxtName: domain.verificationTxtName,
      expectedTxtValue: domain.verificationTxtValue,
      providerHostnameId: domain.cloudflareHostnameId,
      domainProvider: deps.domainProvider,
      resolver: deps.dnsResolver,
    });

    const now = new Date();
    const mappedStatus: CustomDomainRow['status'] =
      summary.status === 'active'
        ? 'active'
        : summary.status === 'failed'
          ? 'failed'
          : 'pending';

    const updatedDomain = await deps.store.updateCustomDomain(siteId, domainId, {
      status: mappedStatus,
      sslStatus:
        summary.provider?.sslStatus ??
        (summary.status === 'active' ? 'active' : domain.sslStatus),
      lastCheckedAt: now,
      dnsVerifiedAt:
        summary.dns.summaryStatus === 'dns_verified'
          ? (domain.dnsVerifiedAt ?? now)
          : domain.dnsVerifiedAt,
      lastError: summary.status === 'failed' ? summary.message : null,
    });

    evictCacheForRecord(existing, [domain.hostname]);

    const finalDomain = updatedDomain ?? domain;
    return c.json({
      domain: finalDomain,
      verification: summary,
      status: finalDomain.status,
      cnameValid: summary.dns.cnameValid,
      txtValid: summary.dns.txtValid,
    });
  });

  // 5d. POST /_admin/api/sites/:siteId/domains/:domainId/canonical
  router.post('/_admin/api/sites/:siteId/domains/:domainId/canonical', async (c) => {
    const siteId = c.req.param('siteId');
    const domainId = c.req.param('domainId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const domain = await deps.store.getCustomDomain(siteId, domainId);
    if (!domain) {
      return c.json({ error: 'Custom domain not found' }, 404);
    }

    if (domain.status !== 'active') {
      return c.json(
        {
          error: 'Only active domains with verified DNS and HTTPS can be set as the primary domain',
        },
        422,
      );
    }

    const updated = await deps.store.setCanonicalCustomDomain(siteId, domainId);
    if (!updated) {
      return c.json({ error: 'Custom domain not found' }, 404);
    }

    evictCacheForRecord(existing, [domain.hostname]);

    return c.json({
      domain: updated,
    });
  });

  // 5e. DELETE /_admin/api/sites/:siteId/domains/:domainId
  router.delete('/_admin/api/sites/:siteId/domains/:domainId', async (c) => {
    const siteId = c.req.param('siteId');
    const domainId = c.req.param('domainId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const domain = await deps.store.getCustomDomain(siteId, domainId);
    if (!domain) {
      return c.json({ error: 'Custom domain not found' }, 404);
    }

    if (domain.cloudflareHostnameId) {
      await deps.domainProvider.deleteHostname(domain.cloudflareHostnameId);
    }

    await deps.store.deleteCustomDomain(siteId, domainId);
    evictCacheForRecord(existing, [domain.hostname]);

    return c.json({
      deleted: true,
      domainId,
    });
  });

  // 6a. GET /_admin/api/registrars
  router.get('/_admin/api/registrars', (c) => {
    const hostname = c.req.query('hostname')?.trim();
    const rawRegistrarId = c.req.query('registrarId')?.trim();
    const registrarId: UkRegistrarId = isValidRegistrarId(rawRegistrarId)
      ? rawRegistrarId
      : '123-reg';
    const txtName = c.req.query('txtName')?.trim() || null;
    const txtValue = c.req.query('txtValue')?.trim() || null;
    const charityName = c.req.query('charityName')?.trim() || 'Our Charity';

    if (hostname) {
      const guide = getRegistrarDnsGuide(registrarId, {
        hostname,
        fallbackOrigin: deps.fallbackOrigin,
        txtName,
        txtValue,
      });
      const volunteerEmail = generateVolunteerDnsEmail({
        charityName,
        hostname,
        fallbackOrigin: deps.fallbackOrigin,
        txtName,
        txtValue,
        registrarId,
      });
      return c.json({
        registrars: UK_REGISTRARS,
        fallbackOrigin: deps.fallbackOrigin,
        guide,
        volunteerEmail,
      });
    }

    return c.json({
      registrars: UK_REGISTRARS,
      fallbackOrigin: deps.fallbackOrigin,
    });
  });

  // 6b. POST /_admin/api/registrars/volunteer-email
  router.post('/_admin/api/registrars/volunteer-email', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = VolunteerEmailSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid volunteer email parameters',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        422,
      );
    }

    const registrarId: UkRegistrarId = parsed.data.registrarId ?? '123-reg';
    const guide = getRegistrarDnsGuide(registrarId, {
      hostname: parsed.data.hostname,
      fallbackOrigin: deps.fallbackOrigin,
      txtName: parsed.data.txtName ?? null,
      txtValue: parsed.data.txtValue ?? null,
    });
    const volunteerEmail = generateVolunteerDnsEmail({
      charityName: parsed.data.charityName,
      hostname: parsed.data.hostname,
      fallbackOrigin: deps.fallbackOrigin,
      txtName: parsed.data.txtName ?? null,
      txtValue: parsed.data.txtValue ?? null,
      registrarId,
      senderName: parsed.data.senderName,
    });

    return c.json({
      guide,
      volunteerEmail,
    });
  });

  // 7. POST /_admin/api/sites/:siteId/preview-token
  router.post('/_admin/api/sites/:siteId/preview-token', async (c) => {
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.json({ error: 'Site not found' }, 404);
    }

    const expiresInSeconds = 900;
    const token = signPreviewToken(deps.previewSigningSecret, existing.site.id, expiresInSeconds);
    const url = `https://${existing.canonicalHost}/_preview/enter?token=${encodeURIComponent(token)}`;

    return c.json({
      token,
      expiresInSeconds,
      url,
    });
  });

  // 8. Same-Origin Live Preview: GET /_admin/preview/:siteId
  router.get('/_admin/preview/:siteId', async (c) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }
    const siteId = c.req.param('siteId');
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.text('Not found', 404);
    }
    c.set('allowSameOriginFrame', true);

    const baseTheme = existing.site.themeConfig;
    const qThemeId = c.req.query('themeId');
    const qPrimaryColor = c.req.query('primaryColor');
    const qAccentColor = c.req.query('accentColor');
    const qShowDonateCta = c.req.query('showDonateCta');
    const qDonateCtaLabel = c.req.query('donateCtaLabel');
    const qShowGiftAidBadge = c.req.query('showGiftAidBadge');
    const qHeaderWordmark = c.req.query('headerWordmark');
    const qFooterNote = c.req.query('footerNote');
    const qLocale = c.req.query('locale');
    const qPathRaw = c.req.query('path') ?? '/';
    const qMode = c.req.query('mode') === 'published' ? 'published' : 'draft';
    const previewPath =
      qPathRaw.startsWith('/') && !qPathRaw.startsWith('//') && !qPathRaw.includes('\\')
        ? qPathRaw.split('?')[0] || '/'
        : '/';

    const draftThemeConfig: SiteThemeConfig = {
      ...baseTheme,
      enabledSections: { ...baseTheme.enabledSections },
    };

    if (qThemeId && VALID_THEME_IDS.has(qThemeId)) {
      draftThemeConfig.themeId = qThemeId as SiteThemeConfig['themeId'];
    }
    if (qPrimaryColor && parseHexColor(qPrimaryColor)) {
      draftThemeConfig.primaryColor = qPrimaryColor;
    }
    if (qAccentColor !== undefined) {
      if (qAccentColor === '') {
        delete draftThemeConfig.accentColor;
      } else if (parseHexColor(qAccentColor)) {
        draftThemeConfig.accentColor = qAccentColor;
      }
    }
    if (qShowDonateCta === 'true' || qShowDonateCta === 'false') {
      draftThemeConfig.showDonateCta = qShowDonateCta === 'true';
    }
    if (qDonateCtaLabel !== undefined) {
      draftThemeConfig.donateCtaLabel = qDonateCtaLabel.slice(0, 80);
    }
    if (qShowGiftAidBadge === 'true' || qShowGiftAidBadge === 'false') {
      draftThemeConfig.showGiftAidBadge = qShowGiftAidBadge === 'true';
    }
    if (qHeaderWordmark !== undefined) {
      draftThemeConfig.headerWordmark = qHeaderWordmark ? qHeaderWordmark.slice(0, 120) : null;
    }
    if (qFooterNote !== undefined) {
      draftThemeConfig.footerNote = qFooterNote ? qFooterNote.slice(0, 500) : null;
    }

    const ephemeralSite: SiteRow = {
      ...existing.site,
      themeConfig: draftThemeConfig,
    };

    let locale =
      qLocale && existing.site.enabledLocales.includes(qLocale)
        ? qLocale
        : existing.site.defaultLocale;

    // Detect secondary locale prefix in previewPath (e.g. /gd/services -> locale=gd, routePath=/services)
    let routePath = previewPath;
    const locPrefixMatch = routePath.match(/^\/(gd|cy)(?:(\/.*))?$/);
    if (locPrefixMatch) {
      const matchedLoc = locPrefixMatch[1]!;
      if (existing.site.enabledLocales.includes(matchedLoc)) {
        locale = matchedLoc;
        routePath = locPrefixMatch[2] || '/';
      }
    }
    if (routePath.length > 1 && routePath.endsWith('/')) {
      routePath = routePath.slice(0, -1);
    }

    const initialEditMode = c.req.query('edit') === '1';

    let org: import('../kist/blueprinted.js').OrgProfileFields | null = null;
    let bodyNode: ReturnType<typeof HomePage> | null = null;
    let pageTitle: string = draftThemeConfig.headerWordmark || ephemeralSite.subdomain;

    try {
      const apiKey =
        qMode === 'draft'
          ? deps.cipher.decrypt(existing.site.kistPreviewKeyEnc)
          : deps.cipher.decrypt(existing.site.kistDeliveryKeyEnc);
      const client = deps.createContentClient({
        baseUrl: existing.site.kistBaseUrl,
        space: existing.site.kistSpaceSlug,
        apiKey,
        preview: qMode === 'draft',
        defaultLocale: existing.site.defaultLocale,
      });

      const orgEntry = await client.getOrgProfile(locale).catch(() => null);
      org = orgEntry?.fields ?? null;
      pageTitle = org?.name || draftThemeConfig.headerWordmark || ephemeralSite.subdomain;

      const { CustomPage } = await import('../blocks/renderer.js');
      const {
        AboutPage,
        AccessibilityStatementPage,
        AppealDetailPage,
        AppealsListPage,
        ContactPage,
        EventDetailPage,
        EventsListPage,
        NewsDetailPage,
        NewsListPage,
        PoliciesPage,
        PrivacyPolicyPage,
        ServiceDetailPage,
        ServicesListPage,
        TeamPage,
      } = await import('../themes/cairn/pages.js');

      const renderBlockPage = async (slug: string) => {
        const pageEntry = await client.getPageBySlug(locale, slug).catch(() => null);
        if (!pageEntry) return null;
        const [svc, ev, nw, ap, pol] = await Promise.all([
          client.getServices(locale, 12).catch(() => []),
          client.getEvents(locale, 12).catch(() => []),
          client.getNews(locale, 12).catch(() => []),
          client.getAppeals(locale, 12).catch(() => []),
          client.getPolicies(locale).catch(() => []),
        ]);
        pageTitle = pageEntry.fields.title || pageTitle;
        return CustomPage({
          page: pageEntry,
          data: {
            org,
            locale,
            defaultLocale: ephemeralSite.defaultLocale,
            services: svc,
            events: ev,
            news: nw,
            appeals: ap,
            policies: pol,
          },
        });
      };

      const segments = routePath.slice(1).split('/').filter(Boolean);

      if (routePath === '/') {
        const homeOverride = await renderBlockPage('home');
        if (homeOverride) {
          bodyNode = homeOverride;
        } else {
          const [svc, ev, nw, ap] = await Promise.all([
            client.getServices(locale, 3).catch(() => []),
            client.getEvents(locale, 3).catch(() => []),
            client.getNews(locale, 3).catch(() => []),
            client.getAppeals(locale, 3).catch(() => []),
          ]);
          bodyNode = HomePage({
            org,
            services: svc,
            events: ev,
            news: nw,
            appeals: ap,
            locale,
            defaultLocale: ephemeralSite.defaultLocale,
          });
        }
      } else if (segments[0] === 'services' && segments.length === 1) {
        const services = await client.getServices(locale).catch(() => []);
        bodyNode = ServicesListPage({ services, locale, defaultLocale: ephemeralSite.defaultLocale });
        pageTitle = 'Support & Services';
      } else if (segments[0] === 'services' && segments.length === 2) {
        const service = await client.getServiceBySlug(locale, decodeURIComponent(segments[1]!)).catch(() => null);
        if (service) {
          bodyNode = ServiceDetailPage({ service });
          pageTitle = service.fields.title || pageTitle;
        }
      } else if (segments[0] === 'events' && segments.length === 1) {
        const events = await client.getEvents(locale).catch(() => []);
        bodyNode = EventsListPage({ events, locale, defaultLocale: ephemeralSite.defaultLocale });
        pageTitle = 'Events';
      } else if (segments[0] === 'events' && segments.length === 2) {
        const event = await client.getEventBySlug(locale, decodeURIComponent(segments[1]!)).catch(() => null);
        if (event) {
          bodyNode = EventDetailPage({ event });
          pageTitle = event.fields.title || pageTitle;
        }
      } else if (segments[0] === 'news' && segments.length === 1) {
        const stories = await client.getNews(locale).catch(() => []);
        bodyNode = NewsListPage({ stories, locale, defaultLocale: ephemeralSite.defaultLocale });
        pageTitle = 'News & Updates';
      } else if (segments[0] === 'news' && segments.length === 2) {
        const story = await client.getNewsBySlug(locale, decodeURIComponent(segments[1]!)).catch(() => null);
        if (story) {
          bodyNode = NewsDetailPage({ story });
          pageTitle = story.fields.title || pageTitle;
        }
      } else if (segments[0] === 'appeals' && segments.length === 1) {
        const appeals = await client.getAppeals(locale).catch(() => []);
        bodyNode = AppealsListPage({ appeals, locale, defaultLocale: ephemeralSite.defaultLocale });
        pageTitle = 'Fundraising Appeals';
      } else if (segments[0] === 'appeals' && segments.length === 2) {
        const appeal = await client.getAppealBySlug(locale, decodeURIComponent(segments[1]!)).catch(() => null);
        if (appeal) {
          bodyNode = AppealDetailPage({ appeal, org });
          pageTitle = appeal.fields.title || pageTitle;
        }
      } else if (routePath === '/team') {
        const members = await client.getTeam(locale).catch(() => []);
        bodyNode = TeamPage({ members });
        pageTitle = 'Trustees & Team';
      } else if (routePath === '/policies') {
        const policies = await client.getPolicies(locale).catch(() => []);
        bodyNode = PoliciesPage({ policies });
        pageTitle = 'Policies & Annual Reports';
      } else if (routePath === '/about') {
        bodyNode = AboutPage({ org });
        pageTitle = 'About Us';
      } else if (routePath === '/contact') {
        bodyNode = ContactPage({ org });
        pageTitle = 'Contact Us';
      } else if (routePath === '/accessibility') {
        bodyNode = AccessibilityStatementPage({ org });
        pageTitle = 'Accessibility Statement';
      } else if (routePath === '/privacy') {
        bodyNode = PrivacyPolicyPage({ org });
        pageTitle = 'Privacy Policy';
      } else if (segments.length === 1) {
        bodyNode = await renderBlockPage(decodeURIComponent(segments[0]!));
      }
    } catch {
      // Graceful fallback: render preview shell with empty content if CMS is unreachable
    }

    if (!bodyNode) {
      bodyNode = HomePage({
        org,
        services: [],
        events: [],
        news: [],
        appeals: [],
        locale,
        defaultLocale: ephemeralSite.defaultLocale,
      });
    }

    c.header('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    c.header('CDN-Cache-Control', 'no-store');
    c.header('Cloudflare-CDN-Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex, nofollow');

    const cspNonce = c.get('cspNonce');
    const htmlNode = SiteLayout({
      site: ephemeralSite,
      org,
      locale,
      currentPath: routePath,
      canonicalUrl: `https://${existing.canonicalHost}${routePath}`,
      title: String(pageTitle),
      description: org?.tagline,
      cspNonce,
      isPreview: false,
      children: bodyNode,
    });

    const previewMediaPrefix = `/_admin/preview/${encodeURIComponent(siteId)}/_media/`;
    const rewrittenHtml = String(htmlNode).replaceAll('="/_media/', `="${previewMediaPrefix}`);
    const bridgedHtml = injectPreviewBridge(rewrittenHtml, {
      siteId,
      previewPath: routePath,
      cspNonce,
      initialEditMode,
    });
    return c.html(bridgedHtml);
  });

  // 9. Authenticated same-origin media proxy for editor thumbnails & live preview iframe
  router.get('/_admin/preview/:siteId/_media/:assetId', async (c) => {
    const siteId = c.req.param('siteId');
    if (siteId.includes('\0')) {
      return c.text('Invalid site ID', 400);
    }
    const existing = await deps.store.findById(siteId);
    if (!existing) {
      return c.text('Site not found', 404);
    }
    return proxyKistAsset(c, {
      kistBaseUrl: existing.site.kistBaseUrl,
      kistSpaceSlug: existing.site.kistSpaceSlug,
      assetId: c.req.param('assetId'),
      fetchImpl: deps.fetchImpl,
      cacheControl: 'private, max-age=300',
    });
  });

  return router;
}
