import type {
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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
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
