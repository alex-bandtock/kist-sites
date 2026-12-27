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
