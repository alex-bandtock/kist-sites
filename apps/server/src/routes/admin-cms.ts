import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { PageSectionsSchema, type PageSection } from '../blocks/schema.js';
import type { SiteStore } from '../db/index.js';
import type { SecretCipher } from '../crypto/secrets.js';
import type { ContentClientFactory } from '../kist/blueprinted.js';
import {
  createKistCmsProxyClient,
  type KistCmsProxyClient,
} from '../kist/cms-proxy.js';
import type { AdminAuthVariables, AdminSessionContext } from '../middleware/auth.js';
import type { HostVariables } from '../middleware/host.js';

type AppVariables = HostVariables & AdminAuthVariables;

const MAX_ASSET_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

const SafeIdParam = z.string().trim().min(1).max(128).refine((s) => !s.includes('\0'));

export interface AdminCmsRoutesDeps {
  store: SiteStore;
  cipher: SecretCipher;
  ssoSecret?: string;
  createContentClient: ContentClientFactory;
  authMiddleware?: MiddlewareHandler;
  fetchImpl?: typeof fetch;
  proxyFactory?: (params: {
    baseUrl: string;
    spaceSlug: string;
    ssoSecret: string;
    actor: Pick<AdminSessionContext, 'userId' | 'email' | 'role'>;
    fetchImpl?: typeof fetch;
  }) => KistCmsProxyClient;
}

function validatePageSectionsPayload(
  fields: Record<string, unknown>,
  defaultLocale: string,
): { ok: true } | { ok: false; fieldErrors: Record<string, string[]> } {
  const rawSections = fields.sections;
  if (rawSections === undefined || rawSections === null) {
    return { ok: true };
  }

  // Support both localized `{ "en-GB": [...], "gd": [...] }` and raw array shapes
  if (Array.isArray(rawSections)) {
    const parsed = PageSectionsSchema.safeParse(rawSections);
    if (!parsed.success) {
      return {
        ok: false,
        fieldErrors: {
          sections: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
        },
      };
    }
    return { ok: true };
  }

  if (typeof rawSections === 'object') {
    const errors: Record<string, string[]> = {};
    for (const [loc, val] of Object.entries(rawSections as Record<string, unknown>)) {
      if (val === null || val === undefined) continue;
      const parsed = PageSectionsSchema.safeParse(val);
      if (!parsed.success) {
        errors[`sections.${loc}`] = parsed.error.issues.map(
          (i) => `${i.path.join('.') || 'root'}: ${i.message}`,
        );
      }
    }
    if (Object.keys(errors).length > 0) {
      return { ok: false, fieldErrors: errors };
    }
    return { ok: true };
  }

  return {
    ok: false,
    fieldErrors: {
      [`sections.${defaultLocale}`]: ['sections must be an array of page builder blocks'],
    },
  };
}

function toJsonResponse(c: { body: (s: string, status?: number, h?: Record<string, string>) => Response }, status: number, data: unknown) {
  const safeStatus = status >= 200 && status < 600 ? status : 502;
  return c.body(JSON.stringify(data ?? {}), safeStatus, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store, no-cache, must-revalidate',
  });
}

export function createAdminCmsRoutes(deps: AdminCmsRoutesDeps) {
  const router = new Hono<{ Variables: AppVariables }>();
  const makeProxy = deps.proxyFactory ?? createKistCmsProxyClient;

  const controlPlaneOnly: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    if (!c.get('isControlPlane')) {
      return c.text('Not found', 404);
    }
    return next();
  };

  router.use('/_admin/api/sites/:siteId/cms/*', controlPlaneOnly);
  if (deps.authMiddleware) {
    router.use('/_admin/api/sites/:siteId/cms/*', deps.authMiddleware);
  }
  router.use('/_admin/api/sites/:siteId/cms/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  });

  async function resolveSiteAndProxy(c: {
    req: { param: (name: string) => string };
    get: (k: 'adminSession') => AdminSessionContext | undefined;
    json: (data: unknown, status?: 400 | 401 | 403 | 404 | 501) => Response;
  }) {
    const siteId = c.req.param('siteId');
    const record = await deps.store.findById(siteId);
    if (!record) {
      return { error: c.json({ error: 'Site not found' }, 404) };
    }

    const session = c.get('adminSession');
    if (!session) {
      return { error: c.json({ error: 'Unauthorized' }, 401) };
    }

    if (!deps.ssoSecret) {
      return {
        error: c.json(
          { error: 'Kist CMS delegated editing is not configured (missing KIST_SITES_SSO_SECRET)' },
          501,
        ),
      };
    }

    const proxy = makeProxy({
      baseUrl: record.site.kistBaseUrl,
      spaceSlug: record.site.kistSpaceSlug,
      ssoSecret: deps.ssoSecret,
      actor: {
        userId: session.userId,
        email: session.email,
        role: session.role,
      },
      fetchImpl: deps.fetchImpl,
    });

    return { record, session, proxy };
  }

  // POST /_admin/api/sites/:siteId/cms/bootstrap
  router.post('/_admin/api/sites/:siteId/cms/bootstrap', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const res = await resolved.proxy.bootstrapBlueprints();
    return toJsonResponse(c, res.status, res.data);
  });

  // GET /_admin/api/sites/:siteId/cms/schema
  router.get('/_admin/api/sites/:siteId/cms/schema', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const res = await resolved.proxy.listContentTypes();
    if (!res.ok) {
      return toJsonResponse(c, res.status, res.data);
    }
    const items =
      res.data && typeof res.data === 'object' && Array.isArray((res.data as { items?: unknown }).items)
        ? (res.data as { items: unknown[] }).items
        : [];
    return c.json({
      items,
      defaultLocale: resolved.record.site.defaultLocale,
      enabledLocales: resolved.record.site.enabledLocales,
      spaceSlug: resolved.record.site.kistSpaceSlug,
    });
  });

  // GET /_admin/api/sites/:siteId/cms/a11y-audit
  router.get('/_admin/api/sites/:siteId/cms/a11y-audit', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const res = await resolved.proxy.getAccessibilityAudit();
    return toJsonResponse(c, res.status, res.data);
  });

  // GET /_admin/api/sites/:siteId/cms/entries
  router.get('/_admin/api/sites/:siteId/cms/entries', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const res = await resolved.proxy.listEntries({
      contentType: c.req.query('contentType'),
      status: c.req.query('status'),
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      skip: c.req.query('skip'),
    });
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/entries
  router.post('/_admin/api/sites/:siteId/cms/entries', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const contentType = String(body.contentType ?? body.contentTypeApiId ?? '');
    if (contentType === 'page' && body.fields && typeof body.fields === 'object') {
      const check = validatePageSectionsPayload(
        body.fields as Record<string, unknown>,
        resolved.record.site.defaultLocale,
      );
      if (!check.ok) {
        return c.json(
          { error: { code: 'VALIDATION_ERROR', message: 'Invalid page builder blocks', details: { fieldErrors: check.fieldErrors } } },
          422,
        );
      }
    }

    const res = await resolved.proxy.createEntry(body);
    return toJsonResponse(c, res.status, res.data);
  });

  // GET /_admin/api/sites/:siteId/cms/entries/:entryId
  router.get('/_admin/api/sites/:siteId/cms/entries/:entryId', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    const res = await resolved.proxy.getEntry(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // PATCH /_admin/api/sites/:siteId/cms/entries/:entryId
  router.patch('/_admin/api/sites/:siteId/cms/entries/:entryId', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const existingType =
      typeof body.contentType === 'string'
        ? body.contentType
        : undefined;
    if (
      body.fields &&
      typeof body.fields === 'object' &&
      (existingType === 'page' || 'sections' in (body.fields as Record<string, unknown>))
    ) {
      const check = validatePageSectionsPayload(
        body.fields as Record<string, unknown>,
        resolved.record.site.defaultLocale,
      );
      if (!check.ok) {
        return c.json(
          { error: { code: 'VALIDATION_ERROR', message: 'Invalid page builder blocks', details: { fieldErrors: check.fieldErrors } } },
          422,
        );
      }
    }

    // Strip helper contentType field if client included it before forwarding to strict Kist CMS schema
    const forwardBody: Record<string, unknown> = { ...body };
    delete forwardBody.contentType;

    const res = await resolved.proxy.updateEntry(idCheck.data, forwardBody);
    return toJsonResponse(c, res.status, res.data);
  });

  // DELETE /_admin/api/sites/:siteId/cms/entries/:entryId
  router.delete('/_admin/api/sites/:siteId/cms/entries/:entryId', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    const res = await resolved.proxy.deleteEntry(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/entries/:entryId/publish
  router.post('/_admin/api/sites/:siteId/cms/entries/:entryId/publish', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    let body: Record<string, unknown> = {};
    try {
      const text = await c.req.text();
      if (text.trim()) body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }
    const res = await resolved.proxy.publishEntry(idCheck.data, body);
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/entries/:entryId/unpublish
  router.post('/_admin/api/sites/:siteId/cms/entries/:entryId/unpublish', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    const res = await resolved.proxy.unpublishEntry(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/entries/:entryId/archive
  router.post('/_admin/api/sites/:siteId/cms/entries/:entryId/archive', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    const res = await resolved.proxy.archiveEntry(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // GET /_admin/api/sites/:siteId/cms/entries/:entryId/revisions
  router.get('/_admin/api/sites/:siteId/cms/entries/:entryId/revisions', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
    if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
    const res = await resolved.proxy.listRevisions(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/entries/:entryId/revisions/:version/rollback
  router.post(
    '/_admin/api/sites/:siteId/cms/entries/:entryId/revisions/:version/rollback',
    async (c) => {
      const resolved = await resolveSiteAndProxy(c);
      if ('error' in resolved) return resolved.error;
      const idCheck = SafeIdParam.safeParse(c.req.param('entryId'));
      if (!idCheck.success) return c.json({ error: 'Invalid entryId' }, 400);
      const rawVersion = c.req.param('version');
      if (!/^\d+$/.test(rawVersion)) {
        return c.json({ error: 'Revision version must be a positive integer' }, 400);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = await c.req.text();
        if (text.trim()) body = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return c.json({ error: 'Invalid JSON body' }, 400);
      }
      const res = await resolved.proxy.rollbackRevision(
        idCheck.data,
        Number.parseInt(rawVersion, 10),
        body,
      );
      return toJsonResponse(c, res.status, res.data);
    },
  );

  function rewriteAssetUrl(siteId: string, item: unknown): unknown {
    if (!item || typeof item !== 'object') return item;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string' && rec.id.length > 0) {
      return {
        ...rec,
        url: `/_admin/preview/${encodeURIComponent(siteId)}/_media/${encodeURIComponent(rec.id)}`,
      };
    }
    return item;
  }

  function rewriteAssetsPayload(siteId: string, data: unknown): unknown {
    if (!data || typeof data !== 'object') return data;
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return { ...obj, items: obj.items.map((item) => rewriteAssetUrl(siteId, item)) };
    }
    if (obj.asset && typeof obj.asset === 'object') {
      return { ...obj, asset: rewriteAssetUrl(siteId, obj.asset) };
    }
    if (typeof obj.id === 'string' && obj.id.length > 0) {
      return rewriteAssetUrl(siteId, obj);
    }
    return data;
  }

  // GET /_admin/api/sites/:siteId/cms/assets
  router.get('/_admin/api/sites/:siteId/cms/assets', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const res = await resolved.proxy.listAssets({
      missingAlt: c.req.query('missingAlt'),
      mimeType: c.req.query('mimeType'),
      q: c.req.query('q'),
      limit: c.req.query('limit'),
      skip: c.req.query('skip'),
    });
    return toJsonResponse(c, res.status, rewriteAssetsPayload(resolved.record.site.id, res.data));
  });

  // POST /_admin/api/sites/:siteId/cms/assets
  router.post('/_admin/api/sites/:siteId/cms/assets', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const contentLength = Number.parseInt(c.req.header('content-length') ?? '0', 10);
    if (contentLength > MAX_ASSET_UPLOAD_BYTES + 1024 * 1024) {
      return c.json({ error: 'Upload exceeds 10 MiB limit' }, 413);
    }

    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data upload' }, 400);
    }

    const file = form.get('file');
    if (file && typeof file !== 'string' && file.size > MAX_ASSET_UPLOAD_BYTES) {
      return c.json({ error: 'Upload exceeds 10 MiB limit' }, 413);
    }

    const res = await resolved.proxy.uploadAsset(form);
    return toJsonResponse(c, res.status, rewriteAssetsPayload(resolved.record.site.id, res.data));
  });

  // PATCH /_admin/api/sites/:siteId/cms/assets/:assetId
  router.patch('/_admin/api/sites/:siteId/cms/assets/:assetId', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('assetId'));
    if (!idCheck.success) return c.json({ error: 'Invalid assetId' }, 400);
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }
    const res = await resolved.proxy.updateAsset(idCheck.data, body);
    return toJsonResponse(c, res.status, rewriteAssetsPayload(resolved.record.site.id, res.data));
  });

  // DELETE /_admin/api/sites/:siteId/cms/assets/:assetId
  router.delete('/_admin/api/sites/:siteId/cms/assets/:assetId', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const idCheck = SafeIdParam.safeParse(c.req.param('assetId'));
    if (!idCheck.success) return c.json({ error: 'Invalid assetId' }, 400);
    const res = await resolved.proxy.deleteAsset(idCheck.data);
    return toJsonResponse(c, res.status, res.data);
  });

  // POST /_admin/api/sites/:siteId/cms/convert-homepage
  // Converts the default structured charity homepage into an editable `page` entry with slug "home".
  router.post('/_admin/api/sites/:siteId/cms/convert-homepage', async (c) => {
    const resolved = await resolveSiteAndProxy(c);
    if ('error' in resolved) return resolved.error;
    const { record, proxy } = resolved;

    // 1. Ensure the `page` blueprint (and all UK Charity blueprints) exist in Kist CMS
    await proxy.bootstrapBlueprints();

    // 2. If a `page` with slug "home" already exists, return it idempotently
    const existingList = await proxy.listEntries({ contentType: 'page', limit: '100' });
    if (existingList.ok && existingList.data && typeof existingList.data === 'object') {
      const items = (existingList.data as { items?: Array<{ slug?: string | null; fields?: Record<string, unknown> }> }).items ?? [];
      const existingHome = items.find(
        (item) => item.slug === 'home' || item.fields?.slug === 'home',
      );
      if (existingHome) {
        return c.json({ entry: existingHome, created: false }, 200);
      }
    }

    // 3. Build default accessible sections matching the structured homepage for each enabled locale
    const locales =
      record.site.enabledLocales.length > 0
        ? record.site.enabledLocales
        : [record.site.defaultLocale];
    const enabled = record.site.themeConfig.enabledSections;

    const previewKey = deps.cipher.decrypt(record.site.kistPreviewKeyEnc);
    const contentClient = deps.createContentClient({
      baseUrl: record.site.kistBaseUrl,
      space: record.site.kistSpaceSlug,
      apiKey: previewKey,
      preview: true,
      defaultLocale: record.site.defaultLocale,
    });

    const titleMap: Record<string, string> = {};
    const summaryMap: Record<string, string> = {};
    const sectionsMap: Record<string, PageSection[]> = {};

    for (const locale of locales) {
      const org = (await contentClient.getOrgProfile(locale).catch(() => null))?.fields ?? null;
      const name = org?.name || record.site.themeConfig.headerWordmark || record.site.subdomain;
      const tagline = org?.tagline || '';

      titleMap[locale] = name;
      if (tagline) {
        summaryMap[locale] = tagline;
      }

      const sections: PageSection[] = [
        {
          type: 'hero',
          heading: name,
          ...(tagline ? { intro: tagline } : {}),
          ctaLabel: enabled.services ? 'Explore our services' : 'Get in touch',
          ctaUrl: enabled.services ? '/services' : '/contact',
        },
      ];

      if (enabled.appeals) {
        sections.push({
          type: 'blueprint_feed',
          heading: 'Current Fundraising Appeals',
          contentType: 'fundraising_appeal',
          limit: 3,
        });
      }
      if (enabled.services) {
        sections.push({
          type: 'blueprint_feed',
          heading: 'Support & Services',
          contentType: 'support_service',
          limit: 3,
        });
      }
      if (enabled.events) {
        sections.push({
          type: 'blueprint_feed',
          heading: 'Upcoming Events',
          contentType: 'event',
          limit: 3,
        });
      }
      if (enabled.news) {
        sections.push({
          type: 'blueprint_feed',
          heading: 'Latest News',
          contentType: 'news_story',
          limit: 3,
        });
      }
      sections.push({
        type: 'contact_panel',
        heading: 'Contact Us',
      });

      sectionsMap[locale] = sections;
    }

    const createRes = await proxy.createEntry({
      contentType: 'page',
      slug: 'home',
      fields: {
        title: titleMap,
        slug: 'home',
        ...(Object.keys(summaryMap).length > 0 ? { summary: summaryMap } : {}),
        sections: sectionsMap,
        showInNav: false,
      },
      changeSummary: 'Converted default charity homepage to editable page',
    });

    if (!createRes.ok) {
      return toJsonResponse(c, createRes.status, createRes.data);
    }

    const createdEntry =
      createRes.data && typeof createRes.data === 'object'
        ? (createRes.data as { entry?: { id?: string } }).entry
        : undefined;

    if (createdEntry?.id) {
      // Publish immediately so the live homepage stays seamlessly populated
      const pubRes = await proxy.publishEntry(createdEntry.id, {
        changeSummary: 'Published converted homepage',
      });
      if (pubRes.ok) {
        const pubEntry = (pubRes.data as { entry?: unknown })?.entry ?? pubRes.data;
        return c.json({ entry: pubEntry, created: true }, 201);
      }
    }

    return c.json({ entry: createdEntry ?? createRes.data, created: true }, 201);
  });

  return router;
}
