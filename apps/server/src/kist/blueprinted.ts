import {
  createKistClient,
  type KistAsset,
  type KistClient,
  type KistEntry,
  type RichTextDocument,
} from '@kist-cms/sdk';

export interface OrgProfileFields {
  name: string;
  tagline?: string;
  about?: RichTextDocument;
  logo?: KistAsset;
  charityNumber?: string;
  regulator?: 'oscr' | 'ccew' | 'ccni' | 'exempt';
  giftAidEnabled?: boolean;
  giftAidDeclaration?: string;
  safeguardingPolicySummary?: RichTextDocument;
  safeguardingLeadName?: string;
  safeguardingContactEmail?: string;
  address?: string;
  postcode?: string;
  phone?: string;
  email?: string;
  website?: string;
  donateUrl?: string;
}

export interface SupportServiceFields {
  title: string;
  slug: string;
  summary?: string;
  details?: RichTextDocument;
  image?: KistAsset;
  openingHours?: string;
  location?: string;
  eligibility?: string;
  referralRequired?: boolean;
  contactPhone?: string;
  contactEmail?: string;
  serviceType?: string;
}

export interface EventFields {
  title: string;
  slug: string;
  summary?: string;
  body?: RichTextDocument;
  heroImage?: KistAsset;
  startDate?: string;
  endDate?: string;
  venueName?: string;
  address?: string;
  isOnline?: boolean;
  accessibilityNotes?: string;
  bookingUrl?: string;
  isFree?: boolean;
  category?: string;
}

export interface NewsStoryFields {
  title: string;
  slug: string;
  excerpt?: string;
  body?: RichTextDocument;
  featuredImage?: KistAsset;
  publishDate?: string;
  category?: string;
  featured?: boolean;
}

export interface FundraisingAppealFields {
  title: string;
  slug: string;
  summary?: string;
  story?: RichTextDocument;
  heroImage?: KistAsset;
  targetAmountGbp?: number;
  raisedAmountGbp?: number;
  giftAidEligible?: boolean;
  donateUrl?: string;
  closingDate?: string;
  isUrgent?: boolean;
}

export interface TeamMemberFields {
  fullName: string;
  slug: string;
  roleTitle?: string;
  group?: string;
  bio?: RichTextDocument;
  photo?: KistAsset;
  email?: string;
  displayOrder?: number;
}

export interface PolicyDocumentFields {
  title: string;
  slug: string;
  documentType?: string;
  summary?: string;
  documentFile?: KistAsset;
  effectiveDate?: string;
  reviewDate?: string;
  financialYear?: string;
}

export interface PageFields {
  title: string;
  slug: string;
  summary?: string;
  seoDescription?: string;
  sections?: unknown;
}

export interface SiteContentClient {
  getOrgProfile(locale: string): Promise<KistEntry<OrgProfileFields> | null>;
  getServices(locale: string, limit?: number): Promise<KistEntry<SupportServiceFields>[]>;
  getServiceBySlug(locale: string, slug: string): Promise<KistEntry<SupportServiceFields> | null>;
  getEvents(locale: string, limit?: number): Promise<KistEntry<EventFields>[]>;
  getEventBySlug(locale: string, slug: string): Promise<KistEntry<EventFields> | null>;
  getNews(locale: string, limit?: number): Promise<KistEntry<NewsStoryFields>[]>;
  getNewsBySlug(locale: string, slug: string): Promise<KistEntry<NewsStoryFields> | null>;
  getAppeals(locale: string, limit?: number): Promise<KistEntry<FundraisingAppealFields>[]>;
  getAppealBySlug(locale: string, slug: string): Promise<KistEntry<FundraisingAppealFields> | null>;
  getTeam(locale: string): Promise<KistEntry<TeamMemberFields>[]>;
  getPolicies(locale: string): Promise<KistEntry<PolicyDocumentFields>[]>;
  getPages(locale: string, limit?: number): Promise<KistEntry<PageFields>[]>;
  getPageBySlug(locale: string, slug: string): Promise<KistEntry<PageFields> | null>;
}

export type ContentClientFactory = (params: {
  baseUrl: string;
  space: string;
  apiKey: string;
  preview: boolean;
  defaultLocale: string;
}) => SiteContentClient;

export function buildProxiedMediaUrl(
  asset: KistAsset | undefined | null,
  opts?: {
    width?: number;
    height?: number;
    fit?: 'cover' | 'contain' | 'inside' | 'outside' | 'fill';
    format?: 'webp' | 'avif' | 'jpeg' | 'png';
    quality?: number;
    v?: string;
    updatedAt?: string;
  },
): string | null {
  if (!asset?.sys?.id) return null;
  const params = new URLSearchParams();
  const version = opts?.v ?? opts?.updatedAt ?? asset.sys.updatedAt;
  if (version) params.set('v', version);
  if (opts?.width) params.set('w', String(opts.width));
  if (opts?.height) params.set('h', String(opts.height));
  if (opts?.fit) params.set('fit', opts.fit);
  if (opts?.format) params.set('fmt', opts.format);
  if (opts?.quality) params.set('q', String(opts.quality));
  const qs = params.toString();
  return `/_media/${encodeURIComponent(asset.sys.id)}${qs ? `?${qs}` : ''}`;
}

export function createKistSiteContentClient(params: {
  baseUrl: string;
  space: string;
  apiKey: string;
  preview: boolean;
  defaultLocale: string;
}): SiteContentClient {
  const baseClient: KistClient = createKistClient({
    baseUrl: params.baseUrl,
    space: params.space,
    apiKey: params.apiKey,
    defaultLocale: params.defaultLocale,
    preview: params.preview,
  });

  async function safeEntries<T>(
    contentType: string,
    opts: { locale: string; limit?: number; order?: string; filters?: Record<string, string> },
  ): Promise<KistEntry<T>[]> {
    try {
      const res = await baseClient.getEntries<T>(contentType, {
        locale: opts.locale,
        limit: opts.limit ?? 50,
        order: opts.order,
        filters: opts.filters,
        include: 1,
      });
      return res.items;
    } catch {
      return [];
    }
  }

  return {
    async getOrgProfile(locale) {
      try {
        return await baseClient.getSingleton<OrgProfileFields>('org_profile', {
          locale,
          include: 1,
        });
      } catch {
        return null;
      }
    },
    getServices: (locale, limit = 50) =>
      safeEntries<SupportServiceFields>('support_service', { locale, limit, order: 'fields.title' }),
    async getServiceBySlug(locale, slug) {
      const items = await safeEntries<SupportServiceFields>('support_service', {
        locale,
        limit: 1,
        filters: { slug },
      });
      return items[0] ?? null;
    },
    getEvents: (locale, limit = 50) =>
      safeEntries<EventFields>('event', { locale, limit, order: 'fields.startDate' }),
    async getEventBySlug(locale, slug) {
      const items = await safeEntries<EventFields>('event', {
        locale,
        limit: 1,
        filters: { slug },
      });
      return items[0] ?? null;
    },
    getNews: (locale, limit = 50) =>
      safeEntries<NewsStoryFields>('news_story', { locale, limit, order: '-fields.publishDate' }),
    async getNewsBySlug(locale, slug) {
      const items = await safeEntries<NewsStoryFields>('news_story', {
        locale,
        limit: 1,
        filters: { slug },
      });
      return items[0] ?? null;
    },
    getAppeals: (locale, limit = 50) =>
      safeEntries<FundraisingAppealFields>('fundraising_appeal', { locale, limit }),
    async getAppealBySlug(locale, slug) {
      const items = await safeEntries<FundraisingAppealFields>('fundraising_appeal', {
        locale,
        limit: 1,
        filters: { slug },
      });
      return items[0] ?? null;
    },
    getTeam: (locale) =>
      safeEntries<TeamMemberFields>('team_member', {
        locale,
        limit: 100,
        order: 'fields.displayOrder',
      }),
    getPolicies: (locale) =>
      safeEntries<PolicyDocumentFields>('policy_document', {
        locale,
        limit: 100,
        order: '-fields.effectiveDate',
      }),
    getPages: (locale, limit = 100) =>
      safeEntries<PageFields>('page', {
        locale,
        limit,
        order: 'fields.title',
      }),
    async getPageBySlug(locale, slug) {
      const items = await safeEntries<PageFields>('page', {
        locale,
        limit: 1,
        filters: { slug },
      });
      return items[0] ?? null;
    },
  };
}
