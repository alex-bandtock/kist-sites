import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import type { CustomDomainRow, SiteRow } from './schema.js';

const MIGRATION_ADVISORY_LOCK_ID = 842019382;

export interface ResolvedSiteRecord {
  site: SiteRow;
  customDomains: CustomDomainRow[];
  canonicalHost: string;
}

export interface SiteStore {
  ping(): Promise<boolean>;
  findBySubdomain(subdomain: string): Promise<ResolvedSiteRecord | null>;
  findByCustomDomain(hostname: string): Promise<ResolvedSiteRecord | null>;
  findBySpaceSlug(spaceSlug: string): Promise<ResolvedSiteRecord | null>;
  recordWebhookDelivery(params: {
    deliveryId: string;
    siteId: string;
    event: string;
    purgedUrls: string[];
  }): Promise<'recorded' | 'duplicate'>;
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
    const migrationPath = path.resolve(currentDir, '../../drizzle/0000_init.sql');
    const sql = await fs.readFile(migrationPath, 'utf8');
    await client.query(sql);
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
      .where(eq(schema.customDomains.siteId, site.id));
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
  };

  return { pool, store };
}
