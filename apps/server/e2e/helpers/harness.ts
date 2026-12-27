import crypto from 'node:crypto';
import type { KistAsset, KistEntry, RichTextDocument } from '@kist-cms/sdk';
import { createApp, type CreateAppDeps } from '../../src/app.js';
import type { CachePurger } from '../../src/cache/purger.js';
import { createSecretCipher, signPreviewToken } from '../../src/crypto/secrets.js';
import {
  computeCanonicalHost,
  type CreateCustomDomainInput,
  type CreateSiteInput,
  type ResolvedSiteRecord,
  type SiteStore,
  type UpdateCustomDomainInput,
  type UpdateSiteKistKeysInput,
} from '../../src/db/index.js';
import {
  DEFAULT_THEME_CONFIG,
  type CustomDomainRow,
  type SiteRow,
  type SiteThemeConfig,
} from '../../src/db/schema.js';
import type {
  ContentClientFactory,
  EventFields,
  FundraisingAppealFields,
  NewsStoryFields,
  OrgProfileFields,
  PolicyDocumentFields,
  SiteContentClient,
  SupportServiceFields,
  TeamMemberFields,
} from '../../src/kist/blueprinted.js';

export const CONTROL_HOST = 'sites.kistcms.org.uk';
export const SUBDOMAIN_SUFFIX = 'kistsites.org.uk';

export const TEST_KEK_HEX =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
export const TEST_PREVIEW_SECRET_HEX =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
export const TEST_SSO_SECRET =
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const TEST_SESSION_SECRET =
  '908f7e6d5c4b3a291807f6e5d4c3b2a1908f7e6d5c4b3a291807f6e5d4c3b2a1';
export const TEST_PROVISIONING_SECRET = 'prov_secret_uk_charity_test_token_2026';

export const FORTH_WEBHOOK_SECRET = 'whsec_forth_community_pantry_2026';
export const CYMRU_WEBHOOK_SECRET = 'whsec_cymru_advice_hub_2026';

// ---------------------------------------------------------------------------
// Real cryptographic signers matching PROJECT.md § Interface Contracts
// ---------------------------------------------------------------------------

export function signWebhook(params: {
  secret: string;
  rawBody: string;
  timestamp?: number;
}): { timestamp: string; signature: string } {
  const ts = params.timestamp ?? Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac('sha256', params.secret)
    .update(`${ts}.${params.rawBody}`, 'utf8')
    .digest('hex');
  return {
    timestamp: String(ts),
    signature: `sha256=${sig}`,
  };
}

export interface SsoHandoffPayload {
  userId: string;
  email: string;
  spaceId: string;
  spaceSlug: string;
  role: string;
  iat: number;
  exp: number;
  jti: string;
}

export function signSsoHandoffToken(params: {
  secret?: string;
  payload: SsoHandoffPayload;
}): string {
  const secret = params.secret ?? TEST_SSO_SECRET;
  const encoded = Buffer.from(JSON.stringify(params.payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded, 'utf8')
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function createTestPreviewToken(params: {
  siteId: string;
  secretHex?: string;
  ttlSeconds?: number;
  nowSeconds?: number;
}): string {
  return signPreviewToken(
    params.secretHex ?? TEST_PREVIEW_SECRET_HEX,
    params.siteId,
    params.ttlSeconds ?? 900,
    params.nowSeconds ?? Math.floor(Date.now() / 1000),
  );
}

// ---------------------------------------------------------------------------
// Cookie extraction helpers
// ---------------------------------------------------------------------------

export function extractSetCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

export function extractCookiePair(res: Response, cookieName: string): string | null {
  const cookies = extractSetCookies(res);
  for (const raw of cookies) {
    const firstPart = raw.split(';')[0]?.trim();
    if (firstPart && firstPart.startsWith(`${cookieName}=`)) {
      return firstPart;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Forward-compatible in-memory SiteStore (Phases 1–4)
// ---------------------------------------------------------------------------

export interface MagicLinkTokenRecord {
  id: string;
  tokenHash: string;
  siteId: string;
  email: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface ExtendedSiteStore extends SiteStore {
  setPingHealthy(healthy: boolean): void;
  deleteSiteBySpaceSlug(spaceSlug: string): Promise<boolean>;
  createMagicLinkToken(input: {
    tokenHash: string;
    siteId: string;
    email: string;
    expiresAt: Date;
  }): Promise<MagicLinkTokenRecord>;
  consumeMagicLinkToken(tokenHash: string): Promise<MagicLinkTokenRecord | null>;
}

export function createInMemorySiteStore(
  subdomainSuffix = SUBDOMAIN_SUFFIX,
): ExtendedSiteStore {
  const sitesById = new Map<string, SiteRow>();
  const domainsById = new Map<string, CustomDomainRow>();
  const webhookDeliveryIds = new Set<string>();
  const magicLinksByHash = new Map<string, MagicLinkTokenRecord>();
  let pingHealthy = true;

  function domainsForSite(siteId: string): CustomDomainRow[] {
    return Array.from(domainsById.values())
      .filter((d) => d.siteId === siteId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  function hydrate(site: SiteRow | undefined): ResolvedSiteRecord | null {
    if (!site || !site.isActive) return null;
    const customDomains = domainsForSite(site.id);
    return {
      site,
      customDomains,
      canonicalHost: computeCanonicalHost(site, customDomains, subdomainSuffix),
    };
  }

  return {
    setPingHealthy(healthy: boolean) {
      pingHealthy = healthy;
    },

    async ping(): Promise<boolean> {
      return pingHealthy;
    },

    async findById(siteId: string): Promise<ResolvedSiteRecord | null> {
      return hydrate(sitesById.get(siteId));
    },

    async findBySubdomain(subdomain: string): Promise<ResolvedSiteRecord | null> {
      const normalized = subdomain.toLowerCase();
      for (const site of sitesById.values()) {
        if (site.subdomain.toLowerCase() === normalized) {
          return hydrate(site);
        }
      }
      return null;
    },

    async findByCustomDomain(hostname: string): Promise<ResolvedSiteRecord | null> {
      const normalized = hostname.toLowerCase();
      for (const domain of domainsById.values()) {
        if (domain.hostname.toLowerCase() === normalized && domain.status === 'active') {
          return hydrate(sitesById.get(domain.siteId));
        }
      }
      return null;
    },

    async findBySpaceSlug(spaceSlug: string): Promise<ResolvedSiteRecord | null> {
      for (const site of sitesById.values()) {
        if (site.kistSpaceSlug === spaceSlug) {
          return hydrate(site);
        }
      }
      return null;
    },

    async listSites(): Promise<ResolvedSiteRecord[]> {
      const records: ResolvedSiteRecord[] = [];
      for (const site of sitesById.values()) {
        const hydrated = hydrate(site);
        if (hydrated) records.push(hydrated);
      }
      return records;
    },

    async createSite(input: CreateSiteInput): Promise<ResolvedSiteRecord> {
      const now = new Date();
      const row: SiteRow = {
        id: crypto.randomUUID(),
        subdomain: input.subdomain.toLowerCase(),
        kistBaseUrl: input.kistBaseUrl,
        kistSpaceSlug: input.kistSpaceSlug,
        kistDeliveryKeyEnc: input.kistDeliveryKeyEnc,
        kistPreviewKeyEnc: input.kistPreviewKeyEnc,
        kistWebhookSecretEnc: input.kistWebhookSecretEnc,
        defaultLocale: input.defaultLocale ?? 'en-GB',
        enabledLocales: input.enabledLocales ?? ['en-GB'],
        themeConfig: input.themeConfig ?? structuredClone(DEFAULT_THEME_CONFIG),
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      sitesById.set(row.id, row);
      return {
        site: row,
        customDomains: [],
        canonicalHost: computeCanonicalHost(row, [], subdomainSuffix),
      };
    },

    async updateSiteThemeConfig(
      siteId: string,
      themeConfig: SiteThemeConfig,
    ): Promise<SiteRow | null> {
      const existing = sitesById.get(siteId);
      if (!existing) return null;
      const updated: SiteRow = {
        ...existing,
        themeConfig,
        updatedAt: new Date(),
      };
      sitesById.set(siteId, updated);
      return updated;
    },

    async updateSiteKistKeys(
      siteId: string,
      keys: UpdateSiteKistKeysInput,
    ): Promise<SiteRow | null> {
      const existing = sitesById.get(siteId);
      if (!existing) return null;
      const updated: SiteRow = {
        ...existing,
        ...(keys.kistBaseUrl !== undefined ? { kistBaseUrl: keys.kistBaseUrl } : {}),
        ...(keys.kistDeliveryKeyEnc !== undefined
          ? { kistDeliveryKeyEnc: keys.kistDeliveryKeyEnc }
          : {}),
        ...(keys.kistPreviewKeyEnc !== undefined
          ? { kistPreviewKeyEnc: keys.kistPreviewKeyEnc }
          : {}),
        ...(keys.kistWebhookSecretEnc !== undefined
          ? { kistWebhookSecretEnc: keys.kistWebhookSecretEnc }
          : {}),
        updatedAt: new Date(),
      };
      sitesById.set(siteId, updated);
      return updated;
    },

    async deleteSite(siteId: string): Promise<boolean> {
      const existed = sitesById.delete(siteId);
      if (existed) {
        for (const [id, domain] of domainsById.entries()) {
          if (domain.siteId === siteId) domainsById.delete(id);
        }
      }
      return existed;
    },

    async deleteSiteBySpaceSlug(spaceSlug: string): Promise<boolean> {
      for (const site of sitesById.values()) {
        if (site.kistSpaceSlug === spaceSlug) {
          return this.deleteSite(site.id);
        }
      }
      return false;
    },

    async listCustomDomains(siteId: string): Promise<CustomDomainRow[]> {
      return domainsForSite(siteId);
    },

    async getCustomDomain(siteId: string, domainId: string): Promise<CustomDomainRow | null> {
      const domain = domainsById.get(domainId);
      if (!domain || domain.siteId !== siteId) return null;
      return domain;
    },

    async createCustomDomain(input: CreateCustomDomainInput): Promise<CustomDomainRow> {
      const now = new Date();
      if (input.isCanonical) {
        for (const [id, existing] of domainsById.entries()) {
          if (existing.siteId === input.siteId && existing.isCanonical) {
            domainsById.set(id, { ...existing, isCanonical: false, updatedAt: now });
          }
        }
      }
      const row: CustomDomainRow = {
        id: crypto.randomUUID(),
        siteId: input.siteId,
        hostname: input.hostname.toLowerCase(),
        isCanonical: input.isCanonical ?? false,
        status: input.status ?? 'pending',
        cloudflareHostnameId: input.cloudflareHostnameId ?? null,
        sslStatus: input.sslStatus ?? 'pending',
        verificationTxtName: input.verificationTxtName ?? null,
        verificationTxtValue: input.verificationTxtValue ?? null,
        lastCheckedAt: input.lastCheckedAt ?? null,
        lastError: input.lastError ?? null,
        dnsVerifiedAt: input.dnsVerifiedAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      domainsById.set(row.id, row);
      return row;
    },

    async updateCustomDomain(
      siteId: string,
      domainId: string,
      patch: UpdateCustomDomainInput,
    ): Promise<CustomDomainRow | null> {
      const existing = domainsById.get(domainId);
      if (!existing || existing.siteId !== siteId) return null;
      const updated: CustomDomainRow = {
        ...existing,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.cloudflareHostnameId !== undefined
          ? { cloudflareHostnameId: patch.cloudflareHostnameId }
          : {}),
        ...(patch.sslStatus !== undefined ? { sslStatus: patch.sslStatus } : {}),
        ...(patch.verificationTxtName !== undefined
          ? { verificationTxtName: patch.verificationTxtName }
          : {}),
        ...(patch.verificationTxtValue !== undefined
          ? { verificationTxtValue: patch.verificationTxtValue }
          : {}),
        ...(patch.lastCheckedAt !== undefined ? { lastCheckedAt: patch.lastCheckedAt } : {}),
        ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
        ...(patch.dnsVerifiedAt !== undefined ? { dnsVerifiedAt: patch.dnsVerifiedAt } : {}),
        updatedAt: new Date(),
      };
      domainsById.set(domainId, updated);
      return updated;
    },

    async setCanonicalCustomDomain(
      siteId: string,
      domainId: string,
    ): Promise<CustomDomainRow | null> {
      const existing = domainsById.get(domainId);
      if (!existing || existing.siteId !== siteId) return null;
      const now = new Date();
      for (const [id, d] of domainsById.entries()) {
        if (d.siteId === siteId && d.isCanonical) {
          domainsById.set(id, { ...d, isCanonical: false, updatedAt: now });
        }
      }
      const updated: CustomDomainRow = { ...existing, isCanonical: true, updatedAt: now };
      domainsById.set(domainId, updated);
      return updated;
    },

    async deleteCustomDomain(siteId: string, domainId: string): Promise<boolean> {
      const existing = domainsById.get(domainId);
      if (!existing || existing.siteId !== siteId) return false;
      return domainsById.delete(domainId);
    },

    async recordWebhookDelivery(params): Promise<'recorded' | 'duplicate'> {
      if (webhookDeliveryIds.has(params.deliveryId)) {
        return 'duplicate';
      }
      webhookDeliveryIds.add(params.deliveryId);
      return 'recorded';
    },

    async createMagicLinkToken(input): Promise<MagicLinkTokenRecord> {
      const record: MagicLinkTokenRecord = {
        id: crypto.randomUUID(),
        tokenHash: input.tokenHash,
        siteId: input.siteId,
        email: input.email,
        expiresAt: input.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };
      magicLinksByHash.set(input.tokenHash, record);
      return record;
    },

    async consumeMagicLinkToken(tokenHash: string): Promise<MagicLinkTokenRecord | null> {
      const record = magicLinksByHash.get(tokenHash);
      if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
        return null;
      }
      const consumed: MagicLinkTokenRecord = { ...record, usedAt: new Date() };
      magicLinksByHash.set(tokenHash, consumed);
      return consumed;
    },
  };
}

// ---------------------------------------------------------------------------
// Recording test doubles for Purger, DomainProvider, DNS, Email, Media
// ---------------------------------------------------------------------------

export interface RecordingPurger extends CachePurger {
  calls: string[][];
  allPurgedUrls(): string[];
  reset(): void;
}

export function createRecordingPurger(): RecordingPurger {
  const calls: string[][] = [];
  return {
    calls,
    async purgeUrls(urls) {
      const list = Array.from(urls);
      calls.push(list);
      return { provider: 'noop', purgedCount: list.length, ok: true };
    },
    allPurgedUrls() {
      return calls.flat();
    },
    reset() {
      calls.length = 0;
    },
  };
}

export interface MockDomainProvider {
  registered: Map<string, { hostname: string; status: 'pending' | 'active' | 'failed'; sslStatus: string; dcvTxtName: string; dcvTxtValue: string }>;
  deletedIds: string[];
  registerHostname(hostname: string): Promise<{
    provider: 'mock';
    ok: boolean;
    providerHostnameId: string;
    status: 'pending' | 'active' | 'failed';
    sslStatus: string;
    dcvTxtName?: string;
    dcvTxtValue?: string;
  }>;
  getHostnameStatus(providerHostnameId: string): Promise<{
    provider: 'mock';
    ok: boolean;
    status: 'pending' | 'active' | 'failed';
    sslStatus: string;
    dcvTxtName?: string;
    dcvTxtValue?: string;
  }>;
  deleteHostname(providerHostnameId: string): Promise<{ provider: 'mock'; ok: boolean }>;
  activateHostname(providerHostnameId: string): void;
}

export function createE2EDomainProvider(): MockDomainProvider {
  const registered = new Map<
    string,
    {
      hostname: string;
      status: 'pending' | 'active' | 'failed';
      sslStatus: string;
      dcvTxtName: string;
      dcvTxtValue: string;
    }
  >();
  const deletedIds: string[] = [];

  return {
    registered,
    deletedIds,
    async registerHostname(hostname: string) {
      const id = `cf-ch-${crypto.randomUUID().slice(0, 8)}`;
      const entry = {
        hostname: hostname.toLowerCase(),
        status: 'pending' as const,
        sslStatus: 'pending_validation',
        dcvTxtName: `_cf-custom-hostname.${hostname.toLowerCase()}`,
        dcvTxtValue: `dcv-token-${id}`,
      };
      registered.set(id, entry);
      return {
        provider: 'mock' as const,
        ok: true,
        providerHostnameId: id,
        status: entry.status,
        sslStatus: entry.sslStatus,
        dcvTxtName: entry.dcvTxtName,
        dcvTxtValue: entry.dcvTxtValue,
      };
    },
    async getHostnameStatus(providerHostnameId: string) {
      const entry = registered.get(providerHostnameId);
      if (!entry) {
        return { provider: 'mock' as const, ok: false, status: 'failed' as const, sslStatus: 'deleted' };
      }
      return {
        provider: 'mock' as const,
        ok: true,
        status: entry.status,
        sslStatus: entry.sslStatus,
        dcvTxtName: entry.dcvTxtName,
        dcvTxtValue: entry.dcvTxtValue,
      };
    },
    async deleteHostname(providerHostnameId: string) {
      registered.delete(providerHostnameId);
      deletedIds.push(providerHostnameId);
      return { provider: 'mock' as const, ok: true };
    },
    activateHostname(providerHostnameId: string) {
      const entry = registered.get(providerHostnameId);
      if (entry) {
        entry.status = 'active';
        entry.sslStatus = 'active';
      }
    },
  };
}

export interface MockDnsResolver {
  cnames: Map<string, string[]>;
  txts: Map<string, string[][]>;
  resolveCname(hostname: string): Promise<string[]>;
  resolveTxt(hostname: string): Promise<string[][]>;
  setCname(hostname: string, targets: string[]): void;
  setTxt(hostname: string, values: string[]): void;
}

export function createE2EDnsResolver(): MockDnsResolver {
  const cnames = new Map<string, string[]>();
  const txts = new Map<string, string[][]>();
  return {
    cnames,
    txts,
    async resolveCname(hostname: string): Promise<string[]> {
      const records = cnames.get(hostname.toLowerCase());
      if (!records) {
        const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
        err.code = 'ENOTFOUND';
        throw err;
      }
      return records;
    },
    async resolveTxt(hostname: string): Promise<string[][]> {
      const records = txts.get(hostname.toLowerCase());
      if (!records) {
        const err = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
        err.code = 'ENOTFOUND';
        throw err;
      }
      return records;
    },
    setCname(hostname: string, targets: string[]) {
      cnames.set(hostname.toLowerCase(), targets);
    },
    setTxt(hostname: string, values: string[]) {
      txts.set(hostname.toLowerCase(), values.map((v) => [v]));
    },
  };
}

export interface SentEmailRecord {
  to: string;
  subject: string;
  text: string;
  html?: string;
  magicLinkUrl?: string;
}

export interface MockEmailSender {
  sent: SentEmailRecord[];
  send(message: SentEmailRecord): Promise<{ ok: boolean }>;
  sendMagicLink(payload: {
    to: string;
    spaceSlug: string;
    verifyUrl: string;
    expiresAt: Date;
  }): Promise<void>;
}

export function createE2EEmailSender(): MockEmailSender {
  const sent: SentEmailRecord[] = [];
  return {
    sent,
    async send(message: SentEmailRecord) {
      const urlMatch = message.text.match(/https?:\/\/[^\s]+/i);
      sent.push({
        ...message,
        magicLinkUrl: message.magicLinkUrl ?? urlMatch?.[0],
      });
      return { ok: true };
    },
    async sendMagicLink(payload: {
      to: string;
      spaceSlug: string;
      verifyUrl: string;
      expiresAt: Date;
    }): Promise<void> {
      sent.push({
        to: payload.to,
        subject: 'Sign in to Kist Sites',
        text: payload.verifyUrl,
        magicLinkUrl: payload.verifyUrl,
      });
    },
  };
}

export interface RecordedMediaRequest {
  url: string;
  accept: string | null;
  ifNoneMatch: string | null;
}

export function createMockMediaFetch(): {
  fetchImpl: typeof fetch;
  requests: RecordedMediaRequest[];
} {
  const requests: RecordedMediaRequest[] = [];
  const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00]);
  const PDF_BYTES = new TextEncoder().encode('%PDF-1.4\n% Forth Pantry Safeguarding Policy\n');

  const fetchImpl: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const reqHeaders = new Headers(init?.headers);
    const ifNoneMatch = reqHeaders.get('if-none-match');

    requests.push({
      url: urlStr,
      accept: reqHeaders.get('accept'),
      ifNoneMatch,
    });

    const parsed = new URL(urlStr);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const assetId = segments[segments.length - 1] ?? '';

    if (assetId.startsWith('missing-')) {
      return new Response('Not Found', { status: 404 });
    }
    if (assetId.startsWith('broken-')) {
      return new Response('Upstream Error', { status: 500 });
    }

    const etag = `"etag-${assetId}"`;
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: { ETag: etag },
      });
    }

    if (assetId.endsWith('-pdf') || assetId.includes('policy')) {
      return new Response(PDF_BYTES, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          ETag: etag,
          'Content-Disposition': `attachment; filename="${assetId}.pdf"`,
        },
      });
    }

    return new Response(WEBP_BYTES, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        ETag: etag,
        'Content-Disposition': `inline; filename="${assetId}.webp"`,
      },
    });
  };

  return { fetchImpl, requests };
}

// ---------------------------------------------------------------------------
// Realistic UK Charity Fixtures (Forth Community Pantry & Cymru Advice Hub)
// ---------------------------------------------------------------------------

function makeRichText(paragraphs: string[]): RichTextDocument {
  return {
    type: 'doc',
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
}

function makeAsset(id: string, filename: string, mimeType = 'image/webp', alt = ''): KistAsset {
  return {
    sys: {
      id,
      type: 'Asset',
      createdAt: '2026-01-10T09:00:00.000Z',
      updatedAt: '2026-02-15T12:00:00.000Z',
    },
    fields: {
      title: alt || filename,
      description: alt,
      file: {
        url: `https://cms.kistcms.org.uk/api/media/asset/${id}`,
        fileName: filename,
        contentType: mimeType,
        size: 24_576,
      },
    },
  } as unknown as KistAsset;
}

function makeEntry<T>(id: string, contentType: string, fields: T, updatedAt = '2026-03-01T10:00:00.000Z'): KistEntry<T> {
  return {
    sys: {
      id,
      type: 'Entry',
      contentType,
      locale: 'en-GB',
      createdAt: '2026-01-15T10:00:00.000Z',
      updatedAt,
    },
    fields,
  } as unknown as KistEntry<T>;
}

export interface PageBlockFields {
  title: string;
  slug: string;
  summary?: string;
  sections: Array<Record<string, unknown>>;
}

export interface ExtendedSiteContentClient extends SiteContentClient {
  getPages?: (locale: string, limit?: number) => Promise<KistEntry<PageBlockFields>[]>;
  getPageBySlug?: (locale: string, slug: string) => Promise<KistEntry<PageBlockFields> | null>;
}

function createForthContentClient(preview: boolean): ExtendedSiteContentClient {
  const logoAsset = makeAsset('asset_forth_logo', 'forth-logo.webp', 'image/webp', 'Forth Community Pantry logo');
  const heroAsset = makeAsset('asset_forth_hero', 'pantry-hero.webp', 'image/webp', 'Volunteers packing fresh vegetables at Forth Community Pantry');
  const policyPdf = makeAsset('asset_safeguarding_policy_pdf', 'safeguarding-policy-2026.pdf', 'application/pdf', 'Safeguarding Policy 2026');

  const orgEn = makeEntry<OrgProfileFields>('org-forth-en', 'org_profile', {
    name: preview ? '[DRAFT] Forth Community Pantry' : 'Forth Community Pantry',
    tagline: preview
      ? 'Draft tagline: Warm meals and dignity across Leith and North Edinburgh'
      : 'Dignified community food support across Leith and North Edinburgh',
    about: makeRichText([
      'Forth Community Pantry is a Scottish Charitable Incorporated Organisation supporting over 450 households every week.',
    ]),
    logo: logoAsset,
    charityNumber: 'SC049812',
    regulator: 'oscr',
    giftAidEnabled: true,
    giftAidDeclaration: 'Boost your donation by 25p of Gift Aid for every £1 you donate.',
    safeguardingLeadName: 'Mairi MacLeod',
    safeguardingContactEmail: 'safeguarding@forthpantry.org.uk',
    address: '42 Constitution Street, Leith, Edinburgh',
    postcode: 'EH6 6RS',
    phone: '0131 555 0192',
    email: 'hello@forthpantry.org.uk',
    donateUrl: 'https://donate.forthpantry.org.uk',
  });

  const orgGd = makeEntry<OrgProfileFields>('org-forth-gd', 'org_profile', {
    ...orgEn.fields,
    name: preview ? '[DREACHD] Pantraidh Coimhearsnachd Foirthe' : 'Pantraidh Coimhearsnachd Foirthe',
    tagline: 'Taic bìdh choimhearsnachd ann an Lìte agus Dùn Èideann a Tuath',
  });

  const servicesEn: KistEntry<SupportServiceFields>[] = [
    makeEntry('svc-food-pantry', 'support_service', {
      title: preview ? '[DRAFT] Weekly Community Pantry' : 'Weekly Community Pantry',
      slug: 'weekly-community-pantry',
      summary: 'Choose £20 of fresh produce and store-cupboard staples for £3.50.',
      details: makeRichText([
        'Open every Tuesday and Thursday from 10am to 3pm. No referral required.',
      ]),
      image: heroAsset,
      openingHours: 'Tue & Thu, 10:00–15:00',
      location: '42 Constitution Street, Leith',
      eligibility: 'Open to all EH6 and EH7 residents',
      referralRequired: false,
      contactPhone: '0131 555 0192',
      contactEmail: 'pantry@forthpantry.org.uk',
      serviceType: 'food-support',
    }),
  ];

  const servicesGd: KistEntry<SupportServiceFields>[] = [
    makeEntry('svc-food-pantry-gd', 'support_service', {
      ...servicesEn[0]!.fields,
      title: 'Pantraidh Seachdaineil na Coimhearsnachd',
      summary: 'Tagh biadh ùr gach Dimàirt is Diardaoin.',
    }),
  ];

  const eventsEn: KistEntry<EventFields>[] = [
    makeEntry('evt-soup-night', 'event', {
      title: 'Leith Community Soup & Warm Space',
      slug: 'leith-community-soup-night',
      summary: 'Free hot homemade soup, tea, and welfare advice drop-in.',
      body: makeRichText(['Join neighbours every Friday evening in our accessible hall.']),
      heroImage: heroAsset,
      startDate: '2026-11-20T17:30:00.000Z',
      endDate: '2026-11-20T20:00:00.000Z',
      venueName: 'Leith Community Hall',
      address: '42 Constitution Street, EH6 6RS',
      isOnline: false,
      accessibilityNotes: 'Step-free entrance, hearing loop, and accessible toilets.',
      isFree: true,
      category: 'community',
    }),
  ];

  const newsEn: KistEntry<NewsStoryFields>[] = [
    makeEntry('news-winter-hub', 'news_story', {
      title: preview
        ? '[DRAFT] Winter Warmth Hub Opening Early'
        : 'Winter Warmth Hub Opens in Leith',
      slug: 'winter-warmth-hub-opens',
      excerpt: 'Extended evening opening hours throughout November to February.',
      body: makeRichText([
        'Thanks to local volunteers and grant funding, our warm space now opens five evenings a week.',
      ]),
      featuredImage: heroAsset,
      publishDate: '2026-10-18T09:00:00.000Z',
      category: 'announcement',
      featured: true,
    }),
  ];

  const appealsEn: KistEntry<FundraisingAppealFields>[] = [
    makeEntry('appeal-winter-food', 'fundraising_appeal', {
      title: 'Winter Fresh Food Appeal 2026',
      slug: 'winter-fresh-food-appeal',
      summary: 'Help us stock fresh fruit and vegetables for 500 local families this winter.',
      story: makeRichText(['Every £10 funds three days of fresh produce for a family in Leith.']),
      heroImage: heroAsset,
      targetAmountGbp: 25000,
      raisedAmountGbp: 16400,
      giftAidEligible: true,
      donateUrl: 'https://donate.forthpantry.org.uk/winter-2026',
      closingDate: '2026-12-31T23:59:59.000Z',
      isUrgent: true,
    }),
  ];

  const teamEn: KistEntry<TeamMemberFields>[] = [
    makeEntry('team-mairi', 'team_member', {
      fullName: 'Mairi MacLeod',
      slug: 'mairi-macleod',
      roleTitle: 'Pantry Coordinator & Safeguarding Lead',
      group: 'staff',
      bio: makeRichText(['Mairi has led community food initiatives in Edinburgh for 12 years.']),
      email: 'mairi@forthpantry.org.uk',
      displayOrder: 1,
    }),
  ];

  const policiesEn: KistEntry<PolicyDocumentFields>[] = [
    makeEntry('policy-safeguarding', 'policy_document', {
      title: 'Safeguarding & Adult Protection Policy 2026',
      slug: 'safeguarding-policy-2026',
      documentType: 'safeguarding',
      summary: 'Our statutory safeguarding procedures reviewed annually by trustees.',
      documentFile: policyPdf,
      effectiveDate: '2026-01-01',
      reviewDate: '2027-01-01',
      financialYear: '2025-26',
    }),
  ];

  const pagesEn: KistEntry<PageBlockFields>[] = [
    makeEntry('page-community-hub', 'page', {
      title: preview ? '[DRAFT] Leith Community Hub' : 'Leith Community Hub',
      slug: 'community-hub',
      summary: 'Everything happening at our Constitution Street community hub.',
      sections: [
        {
          type: 'hero',
          heading: 'Welcome to Leith Community Hub',
          intro: 'Warm space, dignified food pantry, and local advice under one roof.',
          ctaLabel: 'Visit the Pantry',
          ctaUrl: '/services/weekly-community-pantry',
          imageAssetId: 'asset_forth_hero',
          imageAlt: 'Volunteers packing fresh vegetables at Forth Community Pantry',
        },
        {
          type: 'rich_text',
          heading: 'How Our Hub Works',
          body: makeRichText([
            'Everyone in EH6 and EH7 is welcome. No means testing, no judgement.',
          ]),
        },
        {
          type: 'blueprint_feed',
          heading: 'Latest News from the Pantry',
          contentType: 'news_story',
          limit: 3,
        },
        {
          type: 'call_to_action',
          heading: 'Support Your Neighbours This Winter',
          body: 'Your monthly donation keeps our shelves stocked with Scottish produce.',
          variant: 'donate',
          ctaLabel: 'Donate with Gift Aid',
          ctaUrl: 'https://donate.forthpantry.org.uk',
          showGiftAidBadge: true,
        },
        {
          type: 'impact_stats',
          heading: 'Our Impact in 2025–26',
          items: [
            { value: '450+', label: 'Households supported weekly', context: 'Across EH6 & EH7' },
            { value: '18 tonnes', label: 'Surplus food redistributed', context: 'Zero landfill waste' },
            { value: '62', label: 'Active local volunteers' },
          ],
        },
        {
          type: 'faq_accordion',
          heading: 'Frequently Asked Questions',
          items: [
            {
              question: 'Do I need a referral to join the pantry?',
              answer: 'No. Simply drop in on Tuesday or Thursday with proof of local address.',
            },
            {
              question: 'Is the building wheelchair accessible?',
              answer: 'Yes, we have step-free access, wide aisles, and an accessible toilet.',
            },
          ],
        },
        {
          type: 'document_list',
          heading: 'Governance & Policies',
          category: 'safeguarding',
          limit: 5,
        },
        {
          type: 'contact_panel',
          heading: 'Find Us in Leith',
          intro: 'Call or email our friendly volunteer coordinator any weekday.',
        },
      ],
    }),
    makeEntry('page-heading-audit', 'page', {
      title: 'Heading Hierarchy Audit Page',
      slug: 'heading-audit',
      summary: 'Tests automatic heading level normalization.',
      sections: [
        {
          type: 'rich_text',
          heading: 'Section With Skipped Headings',
          body: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Nested H1 Should Normalize' }] },
              { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Skipped H4 Should Normalize' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Accessible body copy.' }] },
            ],
          },
        },
      ],
    }),
    makeEntry('page-xss-probe', 'page', {
      title: 'Security Audit <script>alert(1)</script>',
      slug: 'xss-probe',
      summary: 'Tests XSS neutralization in blocks and rich text.',
      sections: [
        {
          type: 'hero',
          heading: 'Safe Heading <img src=x onerror=alert(1)>',
          intro: 'Body with <script>window.__xss=1</script> attempt.',
          ctaLabel: 'Safe Link',
          ctaUrl: 'javascript:alert(1)',
        },
        {
          type: 'rich_text',
          heading: 'Rich Text Probe',
          body: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Click dangerous link',
                    marks: [{ type: 'link', attrs: { href: 'javascript:alert(2)' } }],
                  },
                ],
              },
            ],
          },
        },
      ],
    }),
  ];

  return {
    getOrgProfile: async (locale) => (locale === 'gd' ? orgGd : orgEn),
    getServices: async (locale, limit = 50) =>
      (locale === 'gd' ? servicesGd : servicesEn).slice(0, limit),
    getServiceBySlug: async (locale, slug) =>
      (locale === 'gd' ? servicesGd : servicesEn).find((s) => s.fields.slug === slug) ?? null,
    getEvents: async (_locale, limit = 50) => eventsEn.slice(0, limit),
    getEventBySlug: async (_locale, slug) =>
      eventsEn.find((e) => e.fields.slug === slug) ?? null,
    getNews: async (_locale, limit = 50) => newsEn.slice(0, limit),
    getNewsBySlug: async (_locale, slug) =>
      newsEn.find((n) => n.fields.slug === slug) ?? null,
    getAppeals: async (_locale, limit = 50) => appealsEn.slice(0, limit),
    getAppealBySlug: async (_locale, slug) =>
      appealsEn.find((a) => a.fields.slug === slug) ?? null,
    getTeam: async () => teamEn,
    getPolicies: async () => policiesEn,
    getPages: async (_locale, limit = 50) => pagesEn.slice(0, limit),
    getPageBySlug: async (_locale, slug) =>
      pagesEn.find((p) => p.fields.slug === slug) ?? null,
  };
}

function createCymruContentClient(preview: boolean): ExtendedSiteContentClient {
  const orgEn = makeEntry<OrgProfileFields>('org-cymru-en', 'org_profile', {
    name: preview ? '[DRAFT] Cymru Advice Hub' : 'Cymru Advice Hub',
    tagline: 'Free, impartial housing and benefits advice across Wales',
    about: makeRichText([
      'Cymru Advice Hub is a registered charity in England and Wales helping residents navigate welfare rights.',
    ]),
    charityNumber: '1184290',
    regulator: 'ccew',
    giftAidEnabled: true,
    address: '14 Cathedral Road, Cardiff',
    postcode: 'CF11 9LJ',
    phone: '029 2055 0144',
    email: 'advice@cymruadvice.org.uk',
    donateUrl: 'https://donate.cymruadvice.org.uk',
  });

  const orgCy = makeEntry<OrgProfileFields>('org-cymru-cy', 'org_profile', {
    ...orgEn.fields,
    name: preview ? '[DRAFFT] Canolfan Cyngor Cymru' : 'Canolfan Cyngor Cymru',
    tagline: 'Cyngor tai a budd-daliadau am ddim ledled Cymru',
  });

  const servicesEn: KistEntry<SupportServiceFields>[] = [
    makeEntry('svc-welfare-rights', 'support_service', {
      title: 'Welfare Rights & Benefits Advice',
      slug: 'welfare-rights-advice',
      summary: 'Confidential 1-to-1 guidance on Universal Credit and disability benefits.',
      openingHours: 'Mon–Fri, 09:00–17:00',
      location: 'Cardiff & Online',
      referralRequired: false,
    }),
  ];

  const servicesCy: KistEntry<SupportServiceFields>[] = [
    makeEntry('svc-welfare-rights-cy', 'support_service', {
      ...servicesEn[0]!.fields,
      title: 'Cyngor Hawliau Lles a Budd-daliadau',
      summary: 'Arweiniad cyfrinachol 1-i-1 ar Gredyd Cynhwysol.',
    }),
  ];

  return {
    getOrgProfile: async (locale) => (locale === 'cy' ? orgCy : orgEn),
    getServices: async (locale, limit = 50) =>
      (locale === 'cy' ? servicesCy : servicesEn).slice(0, limit),
    getServiceBySlug: async (locale, slug) =>
      (locale === 'cy' ? servicesCy : servicesEn).find((s) => s.fields.slug === slug) ?? null,
    getEvents: async () => [],
    getNews: async () => [],
    getAppeals: async () => [],
    getEventBySlug: async () => null,
    getNewsBySlug: async () => null,
    getAppealBySlug: async () => null,
    getTeam: async () => [],
    getPolicies: async () => [],
    getPages: async () => [],
    getPageBySlug: async () => null,
  };
}

export function createFixtureContentClientFactory(): ContentClientFactory {
  return (params) => {
    if (params.space === 'cymru-advice') {
      return createCymruContentClient(params.preview);
    }
    return createForthContentClient(params.preview);
  };
}

// ---------------------------------------------------------------------------
// Top-level E2E App Harness Factory
// ---------------------------------------------------------------------------

export interface E2EHarnessOptions {
  withForthCustomDomains?: boolean;
  rateLimitMaxRequests?: number;
}

export async function createE2EApp(options: E2EHarnessOptions = {}) {
  const cipher = createSecretCipher(TEST_KEK_HEX);
  const store = createInMemorySiteStore(SUBDOMAIN_SUFFIX);
  const purger = createRecordingPurger();
  const domainProvider = createE2EDomainProvider();
  const dnsResolver = createE2EDnsResolver();
  const emailSender = createE2EEmailSender();
  const media = createMockMediaFetch();

  // Seed Forth Community Pantry (SC049812)
  const forthRecord = await store.createSite({
    subdomain: 'forth-community-pantry',
    kistBaseUrl: 'https://cms.kistcms.org.uk',
    kistSpaceSlug: 'forth-pantry',
    kistDeliveryKeyEnc: cipher.encrypt('kist_live_forth_delivery_key'),
    kistPreviewKeyEnc: cipher.encrypt('kist_preview_forth_preview_key'),
    kistWebhookSecretEnc: cipher.encrypt(FORTH_WEBHOOK_SECRET),
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB', 'gd'],
    themeConfig: structuredClone(DEFAULT_THEME_CONFIG),
  });

  if (options.withForthCustomDomains) {
    await store.createCustomDomain({
      siteId: forthRecord.site.id,
      hostname: 'www.forthpantry.org.uk',
      isCanonical: true,
      status: 'active',
      sslStatus: 'active',
      cloudflareHostnameId: 'cf-ch-forth-www',
    });
    await store.createCustomDomain({
      siteId: forthRecord.site.id,
      hostname: 'forthpantry.org.uk',
      isCanonical: false,
      status: 'active',
      sslStatus: 'active',
      cloudflareHostnameId: 'cf-ch-forth-apex',
    });
  }

  // Seed Cymru Advice Hub (1184290)
  const cymruRecord = await store.createSite({
    subdomain: 'cymru-advice-hub',
    kistBaseUrl: 'https://cms.kistcms.org.uk',
    kistSpaceSlug: 'cymru-advice',
    kistDeliveryKeyEnc: cipher.encrypt('kist_live_cymru_delivery_key'),
    kistPreviewKeyEnc: cipher.encrypt('kist_preview_cymru_preview_key'),
    kistWebhookSecretEnc: cipher.encrypt(CYMRU_WEBHOOK_SECRET),
    defaultLocale: 'en-GB',
    enabledLocales: ['en-GB', 'cy'],
    themeConfig: {
      ...structuredClone(DEFAULT_THEME_CONFIG),
      themeId: 'civic',
      primaryColor: '#1D4E89',
    },
  });

  const baseDeps: CreateAppDeps = {
    controlHost: CONTROL_HOST,
    subdomainSuffix: SUBDOMAIN_SUFFIX,
    previewSigningSecret: TEST_PREVIEW_SECRET_HEX,
    isProduction: false,
    store,
    cipher,
    purger,
    createContentClient: createFixtureContentClientFactory(),
    fetchImpl: media.fetchImpl,
  };

  const rateLimit =
    options.rateLimitMaxRequests !== undefined
      ? {
          auth: { capacity: options.rateLimitMaxRequests, refillPerSecond: 0.001 },
          webhooks: { capacity: options.rateLimitMaxRequests, refillPerSecond: 0.001 },
          preview: { capacity: options.rateLimitMaxRequests, refillPerSecond: 0.001 },
          provision: { capacity: options.rateLimitMaxRequests, refillPerSecond: 0.001 },
        }
      : undefined;

  // Forward-compatible extra deps for Phases 2–4 (ignored cleanly by Phase 1 createApp,
  // consumed automatically once M1–M4 wire them into CreateAppDeps).
  const extendedDeps = {
    ...baseDeps,
    ssoSecret: TEST_SSO_SECRET,
    sessionSecret: TEST_SESSION_SECRET,
    provisioningSecret: TEST_PROVISIONING_SECRET,
    domainProvider,
    dnsResolver,
    emailSender,
    ...(rateLimit ? { rateLimit } : {}),
  } as unknown as CreateAppDeps;

  const app = createApp(extendedDeps);

  async function request(
    path: string,
    init: RequestInit & { host?: string } = {},
  ): Promise<Response> {
    const { host = CONTROL_HOST, headers: initHeaders, ...rest } = init;
    const headers = new Headers(initHeaders);
    if (!headers.has('host')) {
      headers.set('Host', host);
    }
    const url = path.startsWith('http://') || path.startsWith('https://')
      ? path
      : `https://${host}${path.startsWith('/') ? path : `/${path}`}`;
    return app.request(url, {
      ...rest,
      headers,
    });
  }

  return {
    app,
    store,
    cipher,
    purger,
    domainProvider,
    dnsResolver,
    emailSender,
    mediaRequests: media.requests,
    sites: {
      forth: forthRecord.site,
      cymru: cymruRecord.site,
    },
    secrets: {
      kekHex: TEST_KEK_HEX,
      previewSecretHex: TEST_PREVIEW_SECRET_HEX,
      ssoSecret: TEST_SSO_SECRET,
      sessionSecret: TEST_SESSION_SECRET,
      provisioningSecret: TEST_PROVISIONING_SECRET,
      forthWebhookSecret: FORTH_WEBHOOK_SECRET,
      cymruWebhookSecret: CYMRU_WEBHOOK_SECRET,
    },
    request,
  };
}
