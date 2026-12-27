import crypto from 'node:crypto';
import type { AdminSessionContext } from '../middleware/auth.js';

export const KIST_SITES_ACTOR_HEADER = 'X-Kist-Sites-Actor';
export const KIST_SITES_ACTOR_TTL_SECONDS = 30;

export interface KistSitesActorPayload {
  userId: string;
  email: string;
  spaceSlug: string;
  role: 'editor' | 'admin' | 'super_admin';
  iat: number;
  exp: number;
}

/**
 * Signs a short-lived (30s) HMAC-SHA256 actor assertion header bound strictly
 * to the target Kist CMS space slug. Byte-compatible with Kist CMS
 * `apps/api/src/auth/sites-handoff.ts`.
 */
export function signKistSitesActorHeader(
  payload: KistSitesActorPayload,
  secret: string,
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export interface UpstreamResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface KistCmsProxyClient {
  request(
    subpath: string,
    init?: {
      method?: string;
      query?: Record<string, string | undefined>;
      jsonBody?: unknown;
      formData?: FormData;
    },
  ): Promise<UpstreamResponse>;
  bootstrapBlueprints(): Promise<UpstreamResponse>;
  listContentTypes(): Promise<UpstreamResponse>;
  listEntries(query: Record<string, string | undefined>): Promise<UpstreamResponse>;
  getEntry(entryId: string): Promise<UpstreamResponse>;
  createEntry(body: Record<string, unknown>): Promise<UpstreamResponse>;
  updateEntry(entryId: string, body: Record<string, unknown>): Promise<UpstreamResponse>;
  deleteEntry(entryId: string): Promise<UpstreamResponse>;
  publishEntry(entryId: string, body?: Record<string, unknown>): Promise<UpstreamResponse>;
  unpublishEntry(entryId: string): Promise<UpstreamResponse>;
  archiveEntry(entryId: string): Promise<UpstreamResponse>;
  listRevisions(entryId: string): Promise<UpstreamResponse>;
  rollbackRevision(entryId: string, version: number, body?: Record<string, unknown>): Promise<UpstreamResponse>;
  listAssets(query: Record<string, string | undefined>): Promise<UpstreamResponse>;
  uploadAsset(formData: FormData): Promise<UpstreamResponse>;
  updateAsset(assetId: string, body: Record<string, unknown>): Promise<UpstreamResponse>;
  deleteAsset(assetId: string): Promise<UpstreamResponse>;
  getAccessibilityAudit(): Promise<UpstreamResponse>;
}

export function createKistCmsProxyClient(params: {
  baseUrl: string;
  spaceSlug: string;
  ssoSecret: string;
  actor: Pick<AdminSessionContext, 'userId' | 'email' | 'role'>;
  fetchImpl?: typeof fetch;
  nowSeconds?: () => number;
}): KistCmsProxyClient {
  const fetchFn = params.fetchImpl ?? fetch;
  const nowSec = params.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const base = params.baseUrl.replace(/\/+$/, '');
  const spacePrefix = `/api/admin/spaces/${encodeURIComponent(params.spaceSlug)}`;

  async function request(
    subpath: string,
    init: {
      method?: string;
      query?: Record<string, string | undefined>;
      jsonBody?: unknown;
      formData?: FormData;
    } = {},
  ): Promise<UpstreamResponse> {
    const cleanSub = subpath.startsWith('/') ? subpath : `/${subpath}`;
    const url = new URL(`${spacePrefix}${cleanSub}`, base);
    if (init.query) {
      for (const [k, v] of Object.entries(init.query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, v);
        }
      }
    }

    const iat = nowSec();
    const actorHeader = signKistSitesActorHeader(
      {
        userId: params.actor.userId,
        email: params.actor.email,
        spaceSlug: params.spaceSlug,
        role: params.actor.role,
        iat,
        exp: iat + KIST_SITES_ACTOR_TTL_SECONDS,
      },
      params.ssoSecret,
    );

    const headers: Record<string, string> = {
      Accept: 'application/json',
      [KIST_SITES_ACTOR_HEADER]: actorHeader,
    };

    let body: BodyInit | undefined;
    if (init.formData) {
      body = init.formData;
    } else if (init.jsonBody !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.jsonBody);
    }

    const res = await fetchFn(url.toString(), {
      method: init.method ?? 'GET',
      headers,
      body,
      redirect: 'error',
    });

    const text = await res.text();
    let data: unknown = null;
    if (text.trim().length > 0) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text.slice(0, 500) };
      }
    }

    return {
      ok: res.ok,
      status: res.status,
      data,
    };
  }

  return {
    request,
    bootstrapBlueprints: () => request('/blueprints/install-all', { method: 'POST' }),
    listContentTypes: () => request('/content-types'),
    listEntries: (query) => request('/entries', { query }),
    getEntry: (entryId) => request(`/entries/${encodeURIComponent(entryId)}`),
    createEntry: (body) => request('/entries', { method: 'POST', jsonBody: body }),
    updateEntry: (entryId, body) =>
      request(`/entries/${encodeURIComponent(entryId)}`, { method: 'PATCH', jsonBody: body }),
    deleteEntry: (entryId) =>
      request(`/entries/${encodeURIComponent(entryId)}`, { method: 'DELETE' }),
    publishEntry: (entryId, body = {}) =>
      request(`/entries/${encodeURIComponent(entryId)}/publish`, {
        method: 'POST',
        jsonBody: body,
      }),
    unpublishEntry: (entryId) =>
      request(`/entries/${encodeURIComponent(entryId)}/unpublish`, { method: 'POST' }),
    archiveEntry: (entryId) =>
      request(`/entries/${encodeURIComponent(entryId)}/archive`, { method: 'POST' }),
    listRevisions: (entryId) =>
      request(`/entries/${encodeURIComponent(entryId)}/revisions`),
    rollbackRevision: (entryId, version, body = {}) =>
      request(
        `/entries/${encodeURIComponent(entryId)}/revisions/${encodeURIComponent(String(version))}/rollback`,
        { method: 'POST', jsonBody: body },
      ),
    listAssets: (query) => request('/assets', { query }),
    uploadAsset: (formData) => request('/assets', { method: 'POST', formData }),
    updateAsset: (assetId, body) =>
      request(`/assets/${encodeURIComponent(assetId)}`, { method: 'PATCH', jsonBody: body }),
    deleteAsset: (assetId) =>
      request(`/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' }),
    getAccessibilityAudit: () => request('/accessibility/audit'),
  };
}
