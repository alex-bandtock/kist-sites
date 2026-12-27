import type {
  AuthSessionDto,
  CmsAssetDto,
  CmsEntryDto,
  CmsRevisionDto,
  CustomDomainDto,
  DomainOnboardingSummary,
  RegistrarDnsGuide,
  SanitizedSiteDto,
  SiteDetailResponse,
  SiteThemeConfig,
  UkRegistrarId,
  UkRegistrarInfo,
  VolunteerDnsEmail,
} from './types';

function extractErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const err = (data as { error?: unknown }).error;
    if (typeof err === 'string' && err.trim()) return err;
    if (err && typeof err === 'object') {
      const msg = (err as { message?: unknown }).message;
      const details = (err as { details?: { fieldErrors?: Record<string, string[]>; violations?: Array<{ message?: string }> } }).details;
      const parts: string[] = [];
      if (typeof msg === 'string' && msg.trim()) parts.push(msg);
      if (details?.fieldErrors) {
        for (const [k, msgs] of Object.entries(details.fieldErrors)) {
          parts.push(`${k}: ${msgs.join(', ')}`);
        }
      }
      if (details?.violations && details.violations.length > 0) {
        parts.push(
          ...details.violations
            .map((v) => v.message)
            .filter((m): m is string => Boolean(m)),
        );
      }
      if (parts.length > 0) return parts.join(' — ');
    }
  }
  return `Request failed with status ${status}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T;
  if (!res.ok) {
    throw new ApiError(extractErrorMessage(data, res.status), res.status);
  }
  return data;
}

export function getAuthMe(): Promise<AuthSessionDto> {
  return requestJson('/auth/me');
}

export function logoutSession(): Promise<{ ok: boolean }> {
  return requestJson('/auth/logout', { method: 'POST' });
}

export function listSites(): Promise<{ sites: SanitizedSiteDto[] }> {
  return requestJson('/_admin/api/sites');
}

export function getSiteDetail(siteId: string): Promise<SiteDetailResponse> {
  return requestJson(`/_admin/api/sites/${encodeURIComponent(siteId)}`);
}

export function saveSiteTheme(
  siteId: string,
  themeConfig: SiteThemeConfig,
): Promise<{ site: SanitizedSiteDto; themeConfig: SiteThemeConfig }> {
  return requestJson(`/_admin/api/sites/${encodeURIComponent(siteId)}/theme`, {
    method: 'PUT',
    body: JSON.stringify(themeConfig),
  });
}

export function addCustomDomain(
  siteId: string,
  hostname: string,
  registrarId: UkRegistrarId,
): Promise<{
  domain: CustomDomainDto;
  instructions: RegistrarDnsGuide;
  volunteerEmail: VolunteerDnsEmail;
}> {
  return requestJson(`/_admin/api/sites/${encodeURIComponent(siteId)}/domains`, {
    method: 'POST',
    body: JSON.stringify({ hostname, registrarId }),
  });
}

export function verifyCustomDomain(
  siteId: string,
  domainId: string,
): Promise<{
  domain: CustomDomainDto;
  verification: DomainOnboardingSummary;
}> {
  return requestJson(
    `/_admin/api/sites/${encodeURIComponent(siteId)}/domains/${encodeURIComponent(domainId)}/verify`,
    { method: 'POST' },
  );
}

export function setCanonicalDomain(
  siteId: string,
  domainId: string,
): Promise<{ domain: CustomDomainDto }> {
  return requestJson(
    `/_admin/api/sites/${encodeURIComponent(siteId)}/domains/${encodeURIComponent(domainId)}/canonical`,
    { method: 'POST' },
  );
}

export function deleteCustomDomain(
  siteId: string,
  domainId: string,
): Promise<{ deleted: boolean; domainId: string }> {
  return requestJson(
    `/_admin/api/sites/${encodeURIComponent(siteId)}/domains/${encodeURIComponent(domainId)}`,
    { method: 'DELETE' },
  );
}

export function getRegistrarGuide(params: {
  hostname: string;
  registrarId: UkRegistrarId;
  txtName?: string | null;
  txtValue?: string | null;
  charityName?: string;
}): Promise<{
  registrars: UkRegistrarInfo[];
  fallbackOrigin: string;
  guide: RegistrarDnsGuide;
  volunteerEmail: VolunteerDnsEmail;
}> {
  const qs = new URLSearchParams({
    hostname: params.hostname,
    registrarId: params.registrarId,
  });
  if (params.txtName) qs.set('txtName', params.txtName);
  if (params.txtValue) qs.set('txtValue', params.txtValue);
  if (params.charityName) qs.set('charityName', params.charityName);
  return requestJson(`/_admin/api/registrars?${qs.toString()}`);
}

// --- Delegated Kist CMS Editor API ---

function cmsBase(siteId: string): string {
  return `/_admin/api/sites/${encodeURIComponent(siteId)}/cms`;
}

export function bootstrapCmsBlueprints(siteId: string): Promise<{ installed: unknown[]; skipped: string[] }> {
  return requestJson(`${cmsBase(siteId)}/bootstrap`, { method: 'POST' });
}

export function listCmsEntries(
  siteId: string,
  params: { contentType?: string; status?: string; q?: string; limit?: number } = {},
): Promise<{ items: CmsEntryDto[]; total?: number }> {
  const qs = new URLSearchParams();
  if (params.contentType) qs.set('contentType', params.contentType);
  if (params.status) qs.set('status', params.status);
  if (params.q) qs.set('q', params.q);
  if (params.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson(`${cmsBase(siteId)}/entries${suffix}`);
}

export function createCmsEntry(
  siteId: string,
  body: { contentType: string; slug?: string | null; fields: Record<string, unknown>; changeSummary?: string },
): Promise<{ entry: CmsEntryDto }> {
  return requestJson(`${cmsBase(siteId)}/entries`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateCmsEntry(
  siteId: string,
  entryId: string,
  body: { contentType?: string; slug?: string | null; fields: Record<string, unknown>; changeSummary?: string },
): Promise<{ entry: CmsEntryDto }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteCmsEntry(siteId: string, entryId: string): Promise<{ deleted?: boolean }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
  });
}

export function publishCmsEntry(
  siteId: string,
  entryId: string,
  changeSummary?: string,
): Promise<{ entry: CmsEntryDto }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}/publish`, {
    method: 'POST',
    body: JSON.stringify(changeSummary ? { changeSummary } : {}),
  });
}

export function unpublishCmsEntry(siteId: string, entryId: string): Promise<{ entry: CmsEntryDto }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}/unpublish`, {
    method: 'POST',
  });
}

export function archiveCmsEntry(siteId: string, entryId: string): Promise<{ entry: CmsEntryDto }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}/archive`, {
    method: 'POST',
  });
}

export function listCmsRevisions(
  siteId: string,
  entryId: string,
): Promise<{ items: CmsRevisionDto[] }> {
  return requestJson(`${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}/revisions`);
}

export function rollbackCmsRevision(
  siteId: string,
  entryId: string,
  version: number,
  publish = false,
): Promise<{ entry: CmsEntryDto }> {
  return requestJson(
    `${cmsBase(siteId)}/entries/${encodeURIComponent(entryId)}/revisions/${encodeURIComponent(String(version))}/rollback`,
    { method: 'POST', body: JSON.stringify({ publish }) },
  );
}

export function listCmsAssets(
  siteId: string,
  params: { missingAlt?: boolean; q?: string; mimeType?: string; limit?: number } = {},
): Promise<{ items: CmsAssetDto[]; total?: number }> {
  const qs = new URLSearchParams();
  if (params.missingAlt) qs.set('missingAlt', 'true');
  if (params.q) qs.set('q', params.q);
  if (params.mimeType) qs.set('mimeType', params.mimeType);
  if (params.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson(`${cmsBase(siteId)}/assets${suffix}`);
}

export function uploadCmsAsset(
  siteId: string,
  params: { file: File; altText: string; isDecorative: boolean; title?: string },
): Promise<{ asset: CmsAssetDto }> {
  const form = new FormData();
  form.set('file', params.file);
  if (params.altText.trim()) form.set('altText', params.altText.trim());
  form.set('isDecorative', String(params.isDecorative));
  if (params.title?.trim()) form.set('title', params.title.trim());
  return requestJson(`${cmsBase(siteId)}/assets`, {
    method: 'POST',
    body: form,
  });
}

export function updateCmsAsset(
  siteId: string,
  assetId: string,
  body: { altText?: string | Record<string, string>; isDecorative?: boolean; title?: string | null },
): Promise<{ asset: CmsAssetDto }> {
  return requestJson(`${cmsBase(siteId)}/assets/${encodeURIComponent(assetId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deleteCmsAsset(siteId: string, assetId: string): Promise<{ deleted?: boolean }> {
  return requestJson(`${cmsBase(siteId)}/assets/${encodeURIComponent(assetId)}`, {
    method: 'DELETE',
  });
}

export function convertHomepageToPage(
  siteId: string,
): Promise<{ entry: CmsEntryDto; created: boolean }> {
  return requestJson(`${cmsBase(siteId)}/convert-homepage`, {
    method: 'POST',
  });
}

