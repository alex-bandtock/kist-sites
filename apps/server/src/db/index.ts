import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import type {
  AdminSessionRow,
  CustomDomainRow,
  MagicLinkTokenRow,
  SiteRow,
  SiteThemeConfig,
} from './schema.js';

const MIGRATION_ADVISORY_LOCK_ID = 842019382;

export interface ResolvedSiteRecord {
  site: SiteRow;
  customDomains: CustomDomainRow[];
  canonicalHost: string;
}

export interface CreateSiteInput {
  subdomain: string;
  kistBaseUrl: string;
  kistSpaceSlug: string;
  kistDeliveryKeyEnc: string;
  kistPreviewKeyEnc: string;
  kistWebhookSecretEnc: string;
  defaultLocale?: string;
  enabledLocales?: string[];
  themeConfig?: SiteThemeConfig;
  isActive?: boolean;
}

export interface UpdateSiteKistKeysInput {
  kistBaseUrl?: string;
  kistDeliveryKeyEnc?: string;
  kistPreviewKeyEnc?: string;
  kistWebhookSecretEnc?: string;
}

export interface CreateCustomDomainInput {
  siteId: string;
  hostname: string;
  isCanonical?: boolean;
  status?: string;
  cloudflareHostnameId?: string | null;
  sslStatus?: string;
  verificationTxtName?: string | null;
  verificationTxtValue?: string | null;
  lastCheckedAt?: Date | null;
  lastError?: string | null;
  dnsVerifiedAt?: Date | null;
}

export interface UpdateCustomDomainInput {
  status?: string;
  cloudflareHostnameId?: string | null;
  sslStatus?: string;
  verificationTxtName?: string | null;
  verificationTxtValue?: string | null;
  lastCheckedAt?: Date | null;
  lastError?: string | null;
  dnsVerifiedAt?: Date | null;
}

export interface CreateAdminSessionInput {
  tokenHash: string;
  siteId: string;
  userId: string;
  email: string;
  role: 'editor' | 'admin' | 'super_admin';
  expiresAt: Date;
}

export interface CreateMagicLinkTokenInput {
  tokenHash: string;
  siteId: string;
  email: string;
  expiresAt: Date;
}

export interface AuthStore {
  createAdminSession(input: CreateAdminSessionInput): Promise<AdminSessionRow>;
  findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRow | null>;
  deleteAdminSessionByTokenHash(tokenHash: string): Promise<void>;
  createMagicLinkToken(input: CreateMagicLinkTokenInput): Promise<MagicLinkTokenRow>;
  consumeMagicLinkToken(tokenHash: string, now?: Date): Promise<MagicLinkTokenRow | null>;
  consumeHandoffJti(jti: string, expiresAt: Date): Promise<boolean>;
}

export interface SiteStore extends Partial<AuthStore> {
  ping(): Promise<boolean>;
  findById(siteId: string): Promise<ResolvedSiteRecord | null>;
  findBySubdomain(subdomain: string): Promise<ResolvedSiteRecord | null>;
  findByCustomDomain(hostname: string): Promise<ResolvedSiteRecord | null>;
  findBySpaceSlug(spaceSlug: string): Promise<ResolvedSiteRecord | null>;
  listSites(): Promise<ResolvedSiteRecord[]>;
  createSite(input: CreateSiteInput): Promise<ResolvedSiteRecord>;
  updateSiteThemeConfig(siteId: string, themeConfig: SiteThemeConfig): Promise<SiteRow | null>;
  updateSiteKistKeys(siteId: string, keys: UpdateSiteKistKeysInput): Promise<SiteRow | null>;
  deleteSite(siteId: string): Promise<boolean>;
  listCustomDomains(siteId: string): Promise<CustomDomainRow[]>;
  getCustomDomain(siteId: string, domainId: string): Promise<CustomDomainRow | null>;
  createCustomDomain(input: CreateCustomDomainInput): Promise<CustomDomainRow>;
  updateCustomDomain(
    siteId: string,
    domainId: string,
    patch: UpdateCustomDomainInput,
  ): Promise<CustomDomainRow | null>;
  setCanonicalCustomDomain(siteId: string, domainId: string): Promise<CustomDomainRow | null>;
  deleteCustomDomain(siteId: string, domainId: string): Promise<boolean>;
  recordWebhookDelivery(params: {
    deliveryId: string;
    siteId: string;
    event: string;
    purgedUrls: string[];
  }): Promise<'recorded' | 'duplicate'>;
}

export function isAuthStore(candidate: Partial<AuthStore> | undefined): candidate is AuthStore {
  return Boolean(
    candidate &&
      typeof candidate.createAdminSession === 'function' &&
      typeof candidate.findAdminSessionByTokenHash === 'function' &&
      typeof candidate.deleteAdminSessionByTokenHash === 'function' &&
      typeof candidate.createMagicLinkToken === 'function' &&
      typeof candidate.consumeMagicLinkToken === 'function' &&
      typeof candidate.consumeHandoffJti === 'function',
  );
}

export function createInMemoryAuthStore(nowMs: () => number = () => Date.now()): AuthStore {
  const sessions = new Map<string, AdminSessionRow>();
  const magicLinks = new Map<string, MagicLinkTokenRow>();
  const usedJtis = new Map<string, Date>();

  return {
    async createAdminSession(input: CreateAdminSessionInput): Promise<AdminSessionRow> {
      const row: AdminSessionRow = {
        id: crypto.randomUUID(),
        tokenHash: input.tokenHash,
        siteId: input.siteId,
        userId: input.userId,
        email: input.email,
        role: input.role,
        expiresAt: input.expiresAt,
        createdAt: new Date(nowMs()),
      };
      sessions.set(input.tokenHash, row);
      return row;
    },

    async findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRow | null> {
      const row = sessions.get(tokenHash);
      if (!row) return null;
      if (row.expiresAt.getTime() <= nowMs()) {
        sessions.delete(tokenHash);
        return null;
      }
      return row;
    },

    async deleteAdminSessionByTokenHash(tokenHash: string): Promise<void> {
      sessions.delete(tokenHash);
    },

    async createMagicLinkToken(input: CreateMagicLinkTokenInput): Promise<MagicLinkTokenRow> {
      const row: MagicLinkTokenRow = {
        id: crypto.randomUUID(),
        tokenHash: input.tokenHash,
        siteId: input.siteId,
        email: input.email,
        expiresAt: input.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };
      magicLinks.set(input.tokenHash, row);
      return row;
    },

    async consumeMagicLinkToken(
      tokenHash: string,
      now = new Date(),
    ): Promise<MagicLinkTokenRow | null> {
      const row = magicLinks.get(tokenHash);
      if (!row) return null;
      if (row.usedAt !== null || row.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      const consumed: MagicLinkTokenRow = { ...row, usedAt: now };
      magicLinks.set(tokenHash, consumed);
      return consumed;
    },

    async consumeHandoffJti(jti: string, expiresAt: Date): Promise<boolean> {
      if (usedJtis.has(jti)) {
        return false;
      }
      usedJtis.set(jti, expiresAt);
      return true;
    },
  };
}

export function computeCanonicalHost(
  site: SiteRow,
  domains: CustomDomainRow[],
  subdomainSuffix: string,
): string {
  const activeCanonical = domains.find((d) => d.status === 'active' && d.isCanonical);
  if (activeCanonical) return activeCanonical.hostname;
  const firstActive = domains.find((d) => d.status === 'active');
  if (firstActive) return firstActive.hostname;
  return `${site.subdomain}.${subdomainSuffix}`;
}

export async function runMigrations(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationsDir = path.resolve(currentDir, '../../drizzle');
    const entries = await fs.readdir(migrationsDir);
    const sqlFiles = entries
      .filter((name) => name.endsWith('.sql'))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const file of sqlFiles) {
      const migrationPath = path.join(migrationsDir, file);
      const sql = await fs.readFile(migrationPath, 'utf8');
      if (sql.trim().length > 0) {
        await client.query(sql);
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID]);
    } catch {
      // Ignore unlock error if connection dropped
    }
    client.release();
  }
}

export function createPostgresSiteStore(params: {
  databaseUrl: string;
  poolMax: number;
  subdomainSuffix: string;
}): { pool: pg.Pool; store: SiteStore } {
  const pool = new pg.Pool({
    connectionString: params.databaseUrl,
    max: params.poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  const db = drizzle(pool, { schema });

  async function hydrate(site: SiteRow | undefined): Promise<ResolvedSiteRecord | null> {
    if (!site || !site.isActive) return null;
    const domains = await db
      .select()
      .from(schema.customDomains)
      .where(eq(schema.customDomains.siteId, site.id))
      .orderBy(asc(schema.customDomains.createdAt));
    return {
      site,
      customDomains: domains,
      canonicalHost: computeCanonicalHost(site, domains, params.subdomainSuffix),
    };
  }

  const store: SiteStore = {
    async ping(): Promise<boolean> {
      try {
        await pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },

    async findById(siteId: string): Promise<ResolvedSiteRecord | null> {
      const [row] = await db
        .select()
        .from(schema.sites)
        .where(eq(schema.sites.id, siteId))
        .limit(1);
      return hydrate(row);
    },

    async findBySubdomain(subdomain: string): Promise<ResolvedSiteRecord | null> {
      const [row] = await db
        .select()
        .from(schema.sites)
        .where(eq(schema.sites.subdomain, subdomain))
        .limit(1);
      return hydrate(row);
    },

    async findByCustomDomain(hostname: string): Promise<ResolvedSiteRecord | null> {
      const [domain] = await db
        .select()
        .from(schema.customDomains)
        .where(eq(schema.customDomains.hostname, hostname))
        .limit(1);
      if (!domain || domain.status !== 'active') return null;
      const [site] = await db
        .select()
        .from(schema.sites)
        .where(eq(schema.sites.id, domain.siteId))
        .limit(1);
      return hydrate(site);
    },

    async findBySpaceSlug(spaceSlug: string): Promise<ResolvedSiteRecord | null> {
      const [row] = await db
        .select()
        .from(schema.sites)
        .where(eq(schema.sites.kistSpaceSlug, spaceSlug))
        .limit(1);
      return hydrate(row);
    },

    async listSites(): Promise<ResolvedSiteRecord[]> {
      const rows = await db
        .select()
        .from(schema.sites)
        .where(eq(schema.sites.isActive, true))
        .orderBy(asc(schema.sites.createdAt));
      const records: ResolvedSiteRecord[] = [];
      for (const row of rows) {
        const hydrated = await hydrate(row);
        if (hydrated) records.push(hydrated);
      }
      return records;
    },

    async createSite(input: CreateSiteInput): Promise<ResolvedSiteRecord> {
      const [created] = await db
        .insert(schema.sites)
        .values({
          subdomain: input.subdomain,
          kistBaseUrl: input.kistBaseUrl,
          kistSpaceSlug: input.kistSpaceSlug,
          kistDeliveryKeyEnc: input.kistDeliveryKeyEnc,
          kistPreviewKeyEnc: input.kistPreviewKeyEnc,
          kistWebhookSecretEnc: input.kistWebhookSecretEnc,
          defaultLocale: input.defaultLocale ?? 'en-GB',
          enabledLocales: input.enabledLocales ?? ['en-GB'],
          themeConfig: input.themeConfig ?? schema.DEFAULT_THEME_CONFIG,
          isActive: input.isActive ?? true,
        })
        .returning();
      if (!created) {
        throw new Error('Failed to create site record');
      }
      return {
        site: created,
        customDomains: [],
        canonicalHost: computeCanonicalHost(created, [], params.subdomainSuffix),
      };
    },

    async updateSiteThemeConfig(
      siteId: string,
      themeConfig: SiteThemeConfig,
    ): Promise<SiteRow | null> {
      const [updated] = await db
        .update(schema.sites)
        .set({
          themeConfig,
          updatedAt: new Date(),
        })
        .where(eq(schema.sites.id, siteId))
        .returning();
      return updated ?? null;
    },

    async updateSiteKistKeys(
      siteId: string,
      keys: UpdateSiteKistKeysInput,
    ): Promise<SiteRow | null> {
      const setValues: Partial<typeof schema.sites.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (keys.kistBaseUrl !== undefined) setValues.kistBaseUrl = keys.kistBaseUrl;
      if (keys.kistDeliveryKeyEnc !== undefined) {
        setValues.kistDeliveryKeyEnc = keys.kistDeliveryKeyEnc;
      }
      if (keys.kistPreviewKeyEnc !== undefined) {
        setValues.kistPreviewKeyEnc = keys.kistPreviewKeyEnc;
      }
      if (keys.kistWebhookSecretEnc !== undefined) {
        setValues.kistWebhookSecretEnc = keys.kistWebhookSecretEnc;
      }

      const [updated] = await db
        .update(schema.sites)
        .set(setValues)
        .where(eq(schema.sites.id, siteId))
        .returning();
      return updated ?? null;
    },

    async deleteSite(siteId: string): Promise<boolean> {
      const deleted = await db
        .delete(schema.sites)
        .where(eq(schema.sites.id, siteId))
        .returning({ id: schema.sites.id });
      return deleted.length > 0;
    },

    async listCustomDomains(siteId: string): Promise<CustomDomainRow[]> {
      return db
        .select()
        .from(schema.customDomains)
        .where(eq(schema.customDomains.siteId, siteId))
        .orderBy(asc(schema.customDomains.createdAt));
    },

    async getCustomDomain(siteId: string, domainId: string): Promise<CustomDomainRow | null> {
      const [row] = await db
        .select()
        .from(schema.customDomains)
        .where(
          and(eq(schema.customDomains.siteId, siteId), eq(schema.customDomains.id, domainId)),
        )
        .limit(1);
      return row ?? null;
    },

    async createCustomDomain(input: CreateCustomDomainInput): Promise<CustomDomainRow> {
      return db.transaction(async (tx) => {
        if (input.isCanonical) {
          await tx
            .update(schema.customDomains)
            .set({ isCanonical: false, updatedAt: new Date() })
            .where(
              and(
                eq(schema.customDomains.siteId, input.siteId),
                eq(schema.customDomains.isCanonical, true),
              ),
            );
        }

        const [created] = await tx
          .insert(schema.customDomains)
          .values({
            siteId: input.siteId,
            hostname: input.hostname,
            isCanonical: input.isCanonical ?? false,
            status: input.status ?? 'pending',
            cloudflareHostnameId: input.cloudflareHostnameId ?? null,
            sslStatus: input.sslStatus ?? 'pending',
            verificationTxtName: input.verificationTxtName ?? null,
            verificationTxtValue: input.verificationTxtValue ?? null,
            lastCheckedAt: input.lastCheckedAt ?? null,
            lastError: input.lastError ?? null,
            dnsVerifiedAt: input.dnsVerifiedAt ?? null,
          })
          .returning();

        if (!created) {
          throw new Error('Failed to create custom domain record');
        }
        return created;
      });
    },

    async updateCustomDomain(
      siteId: string,
      domainId: string,
      patch: UpdateCustomDomainInput,
    ): Promise<CustomDomainRow | null> {
      const setValues: Partial<typeof schema.customDomains.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (patch.status !== undefined) setValues.status = patch.status;
      if (patch.cloudflareHostnameId !== undefined) {
        setValues.cloudflareHostnameId = patch.cloudflareHostnameId;
      }
      if (patch.sslStatus !== undefined) setValues.sslStatus = patch.sslStatus;
      if (patch.verificationTxtName !== undefined) {
        setValues.verificationTxtName = patch.verificationTxtName;
      }
      if (patch.verificationTxtValue !== undefined) {
        setValues.verificationTxtValue = patch.verificationTxtValue;
      }
      if (patch.lastCheckedAt !== undefined) setValues.lastCheckedAt = patch.lastCheckedAt;
      if (patch.lastError !== undefined) setValues.lastError = patch.lastError;
      if (patch.dnsVerifiedAt !== undefined) setValues.dnsVerifiedAt = patch.dnsVerifiedAt;

      const [updated] = await db
        .update(schema.customDomains)
        .set(setValues)
        .where(
          and(eq(schema.customDomains.siteId, siteId), eq(schema.customDomains.id, domainId)),
        )
        .returning();
      return updated ?? null;
    },

    async setCanonicalCustomDomain(
      siteId: string,
      domainId: string,
    ): Promise<CustomDomainRow | null> {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(schema.customDomains)
          .where(
            and(eq(schema.customDomains.siteId, siteId), eq(schema.customDomains.id, domainId)),
          )
          .limit(1);
        if (!existing) return null;

        const now = new Date();
        await tx
          .update(schema.customDomains)
          .set({ isCanonical: false, updatedAt: now })
          .where(
            and(
              eq(schema.customDomains.siteId, siteId),
              eq(schema.customDomains.isCanonical, true),
            ),
          );

        const [updated] = await tx
          .update(schema.customDomains)
          .set({ isCanonical: true, updatedAt: now })
          .where(
            and(eq(schema.customDomains.siteId, siteId), eq(schema.customDomains.id, domainId)),
          )
          .returning();

        return updated ?? null;
      });
    },

    async deleteCustomDomain(siteId: string, domainId: string): Promise<boolean> {
      const deleted = await db
        .delete(schema.customDomains)
        .where(
          and(eq(schema.customDomains.siteId, siteId), eq(schema.customDomains.id, domainId)),
        )
        .returning({ id: schema.customDomains.id });
      return deleted.length > 0;
    },

    async recordWebhookDelivery(input): Promise<'recorded' | 'duplicate'> {
      const inserted = await db
        .insert(schema.webhookDeliveries)
        .values({
          deliveryId: input.deliveryId,
          siteId: input.siteId,
          event: input.event,
          purgedUrls: input.purgedUrls,
        })
        .onConflictDoNothing({ target: schema.webhookDeliveries.deliveryId })
        .returning({ id: schema.webhookDeliveries.id });
      return inserted.length > 0 ? 'recorded' : 'duplicate';
    },

    async createAdminSession(input: CreateAdminSessionInput): Promise<AdminSessionRow> {
      const [created] = await db
        .insert(schema.adminSessions)
        .values({
          tokenHash: input.tokenHash,
          siteId: input.siteId,
          userId: input.userId,
          email: input.email,
          role: input.role,
          expiresAt: input.expiresAt,
        })
        .returning();
      if (!created) {
        throw new Error('Failed to create admin session');
      }
      return created;
    },

    async findAdminSessionByTokenHash(tokenHash: string): Promise<AdminSessionRow | null> {
      const now = new Date();
      const [row] = await db
        .select()
        .from(schema.adminSessions)
        .where(
          and(
            eq(schema.adminSessions.tokenHash, tokenHash),
            gt(schema.adminSessions.expiresAt, now),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async deleteAdminSessionByTokenHash(tokenHash: string): Promise<void> {
      await db
        .delete(schema.adminSessions)
        .where(eq(schema.adminSessions.tokenHash, tokenHash));
    },

    async createMagicLinkToken(input: CreateMagicLinkTokenInput): Promise<MagicLinkTokenRow> {
      const [created] = await db
        .insert(schema.magicLinkTokens)
        .values({
          tokenHash: input.tokenHash,
          siteId: input.siteId,
          email: input.email,
          expiresAt: input.expiresAt,
        })
        .returning();
      if (!created) {
        throw new Error('Failed to create magic link token');
      }
      return created;
    },

    async consumeMagicLinkToken(
      tokenHash: string,
      now = new Date(),
    ): Promise<MagicLinkTokenRow | null> {
      const [consumed] = await db
        .update(schema.magicLinkTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(schema.magicLinkTokens.tokenHash, tokenHash),
            isNull(schema.magicLinkTokens.usedAt),
            gt(schema.magicLinkTokens.expiresAt, now),
          ),
        )
        .returning();
      return consumed ?? null;
    },

    async consumeHandoffJti(jti: string, expiresAt: Date): Promise<boolean> {
      const inserted = await db
        .insert(schema.usedHandoffJtis)
        .values({
          jti,
          expiresAt,
        })
        .onConflictDoNothing({ target: schema.usedHandoffJtis.jti })
        .returning({ jti: schema.usedHandoffJtis.jti });
      return inserted.length > 0;
    },
  };

  return { pool, store };
}
