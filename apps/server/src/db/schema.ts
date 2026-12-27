import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export interface NavItemConfig {
  id: string;
  href: string;
  labels: Record<string, string>;
  visible?: boolean;
}

export interface SiteThemeConfig {
  themeId: 'cairn' | 'civic' | 'beacon';
  primaryColor: string;
  accentColor?: string;
  showDonateCta: boolean;
  donateCtaLabel?: string;
  navItems?: NavItemConfig[];
  headerWordmark?: string | null;
  showGiftAidBadge?: boolean;
  footerNote?: string | null;
  enabledSections: {
    services: boolean;
    events: boolean;
    news: boolean;
    appeals: boolean;
    team: boolean;
    policies: boolean;
  };
}

export const DEFAULT_THEME_CONFIG: SiteThemeConfig = {
  themeId: 'cairn',
  primaryColor: '#1E4D3B',
  accentColor: '#8C3B2B',
  showDonateCta: true,
  donateCtaLabel: 'Donate',
  enabledSections: {
    services: true,
    events: true,
    news: true,
    appeals: true,
    team: true,
    policies: true,
  },
};

export const sites = pgTable(
  'sites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subdomain: text('subdomain').notNull(),
    kistBaseUrl: text('kist_base_url').notNull(),
    kistSpaceSlug: text('kist_space_slug').notNull(),
    kistDeliveryKeyEnc: text('kist_delivery_key_enc').notNull(),
    kistPreviewKeyEnc: text('kist_preview_key_enc').notNull(),
    kistWebhookSecretEnc: text('kist_webhook_secret_enc').notNull(),
    defaultLocale: text('default_locale').notNull().default('en-GB'),
    enabledLocales: jsonb('enabled_locales').$type<string[]>().notNull().default(['en-GB']),
    themeConfig: jsonb('theme_config')
      .$type<SiteThemeConfig>()
      .notNull()
      .default(DEFAULT_THEME_CONFIG),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sites_subdomain_uidx').on(table.subdomain),
    uniqueIndex('sites_space_slug_uidx').on(table.kistSpaceSlug),
  ],
);

export const customDomains = pgTable(
  'custom_domains',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    hostname: text('hostname').notNull(),
    isCanonical: boolean('is_canonical').notNull().default(false),
    status: text('status').notNull().default('pending'), // pending | active | failed
    cloudflareHostnameId: text('cloudflare_hostname_id'),
    sslStatus: text('ssl_status').notNull().default('pending'),
    verificationTxtName: text('verification_txt_name'),
    verificationTxtValue: text('verification_txt_value'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    lastError: text('last_error'),
    dnsVerifiedAt: timestamp('dns_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('custom_domains_hostname_uidx').on(table.hostname),
    index('custom_domains_site_id_idx').on(table.siteId),
    uniqueIndex('custom_domains_one_canonical_per_site_uidx')
      .on(table.siteId)
      .where(sql`${table.isCanonical} = true`),
  ],
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    deliveryId: text('delivery_id').notNull(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    purgedUrls: jsonb('purged_urls').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('webhook_deliveries_delivery_id_uidx').on(table.deliveryId),
    index('webhook_deliveries_site_id_idx').on(table.siteId),
  ],
);

export type SiteRow = typeof sites.$inferSelect;
export type CustomDomainRow = typeof customDomains.$inferSelect;
