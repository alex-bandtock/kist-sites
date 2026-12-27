import type { ColorContrastReport, ThemeId } from './contrast';

export interface NavItemConfig {
  id: string;
  href: string;
  labels: Record<string, string>;
  visible?: boolean;
}

export interface EnabledSections {
  services: boolean;
  events: boolean;
  news: boolean;
  appeals: boolean;
  team: boolean;
  policies: boolean;
}

export interface SiteThemeConfig {
  themeId: ThemeId;
  primaryColor: string;
  accentColor?: string;
  showDonateCta: boolean;
  donateCtaLabel?: string;
  navItems?: NavItemConfig[];
  headerWordmark?: string | null;
  showGiftAidBadge?: boolean;
  footerNote?: string | null;
  enabledSections: EnabledSections;
}

export interface CustomDomainDto {
  id: string;
  siteId: string;
  hostname: string;
  isCanonical: boolean;
  status: 'pending' | 'active' | 'failed';
  cloudflareHostnameId: string | null;
  sslStatus: string | null;
  verificationTxtName: string | null;
  verificationTxtValue: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  dnsVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
  customDomains: CustomDomainDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  description: string;
  wcagTarget: 'AA' | 'AAA';
}

export type UkRegistrarId =
  | '123-reg'
  | 'godaddy-uk'
  | 'ionos'
  | 'fasthosts'
  | 'mythic-beasts'
  | 'namecheap';

export interface UkRegistrarInfo {
  id: UkRegistrarId;
  name: string;
  controlPanelUrl: string;
  apexStrategy: 'web_forwarding' | 'alias_or_redirect';
  summary: string;
}

export interface DnsRecordInstruction {
  type: 'CNAME' | 'TXT';
  host: string;
  fullName: string;
  value: string;
  ttl: string;
  purpose: string;
}

export interface RegistrarDnsGuide {
  registrar: UkRegistrarInfo;
  apexDomain: string;
  wwwHostname: string;
  fallbackOrigin: string;
  records: DnsRecordInstruction[];
  wwwSteps: string[];
  apexSteps: string[];
  propagationNote: string;
}

export interface VolunteerDnsEmail {
  subject: string;
  body: string;
}

export type DomainOnboardingStatus = 'waiting_dns' | 'issuing_ssl' | 'active' | 'failed';

export interface DomainOnboardingSummary {
  status: DomainOnboardingStatus;
  label: string;
  message: string;
}

export interface SiteDetailResponse {
  site: SanitizedSiteDto;
  themeConfig: SiteThemeConfig;
  contrastReport: {
    primary: ColorContrastReport;
    accent: ColorContrastReport | null;
  };
  themes: ThemeMeta[];
  customDomains: CustomDomainDto[];
  canonicalHost: string;
  fallbackOrigin: string;
  registrars: UkRegistrarInfo[];
}

export interface AuthSessionDto {
  authenticated: boolean;
  userId: string;
  email: string;
  role: 'editor' | 'admin' | 'super_admin';
  canManageDesign: boolean;
  siteId: string;
  spaceSlug: string;
}

export interface RichTextDocument {
  type: 'doc';
  content?: Array<Record<string, unknown>>;
}

export interface CmsAssetDto {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url?: string;
  altText: Record<string, string> | string;
  isDecorative: boolean;
  title: string | null;
  description: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CmsEntryDto {
  id: string;
  contentTypeId?: string;
  contentType?: string;
  contentTypeApiId?: string;
  slug: string | null;
  status: 'draft' | 'published' | 'archived';
  fields: Record<string, unknown>;
  publishedFields?: Record<string, unknown> | null;
  version: number;
  publishedVersion?: number | null;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string | null;
}

export interface CmsRevisionDto {
  id: string;
  version: number;
  action?: string;
  changeSummary: string | null;
  createdAt: string;
  createdBy?: string | null;
}

export type PageSection =
  | {
      type: 'hero';
      heading: string;
      intro?: string;
      ctaLabel?: string;
      ctaUrl?: string;
      imageAssetId?: string;
      imageAlt?: string;
    }
  | {
      type: 'rich_text';
      heading?: string;
      body: RichTextDocument;
    }
  | {
      type: 'blueprint_feed';
      heading: string;
      contentType: 'event' | 'news_story' | 'support_service' | 'fundraising_appeal';
      limit: number;
    }
  | {
      type: 'call_to_action';
      heading: string;
      body?: string;
      variant: 'donate' | 'volunteer' | 'get_help' | 'general';
      ctaLabel: string;
      ctaUrl: string;
      showGiftAidBadge?: boolean;
    }
  | {
      type: 'impact_stats';
      heading: string;
      items: Array<{ value: string; label: string; context?: string }>;
    }
  | {
      type: 'faq_accordion';
      heading: string;
      items: Array<{ question: string; answer: string }>;
    }
  | {
      type: 'document_list';
      heading: string;
      category?: string;
      limit?: number;
    }
  | {
      type: 'contact_panel';
      heading?: string;
      intro?: string;
    };

export type CollectionBlueprintId =
  | 'support_service'
  | 'event'
  | 'news_story'
  | 'fundraising_appeal'
  | 'team_member'
  | 'policy_document';

