import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createCloudflareUrlPurger, createNoopPurger } from './cache/purger.js';
import { loadEnv } from './config/env.js';
import { createSecretCipher } from './crypto/secrets.js';
import { createPostgresSiteStore, isAuthStore, runMigrations } from './db/index.js';
import {
  createCloudflareDomainProvider,
  createNoopDomainProvider,
} from './domains/provider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const env = loadEnv();
  const cipher = createSecretCipher(env.SITE_SECRETS_KEK);
  const { pool, store } = createPostgresSiteStore({
    databaseUrl: env.DATABASE_URL,
    poolMax: env.DB_POOL_MAX,
    subdomainSuffix: env.PLATFORM_SUBDOMAIN_SUFFIX,
  });

  if (env.AUTO_MIGRATE) {
    await runMigrations(pool);
  }

  const purger =
    env.CLOUDFLARE_ZONE_ID && env.CLOUDFLARE_API_TOKEN
      ? createCloudflareUrlPurger({
          zoneId: env.CLOUDFLARE_ZONE_ID,
          apiToken: env.CLOUDFLARE_API_TOKEN,
        })
      : createNoopPurger();

  const domainProvider =
    env.CLOUDFLARE_ZONE_ID && env.CLOUDFLARE_API_TOKEN
      ? createCloudflareDomainProvider({
          zoneId: env.CLOUDFLARE_ZONE_ID,
          apiToken: env.CLOUDFLARE_API_TOKEN,
          fallbackOrigin: env.CLOUDFLARE_FALLBACK_ORIGIN,
        })
      : createNoopDomainProvider();

  const defaultCustomiserDist = path.resolve(__dirname, '../../customiser/dist');
  const customiserDistDir =
    env.CUSTOMISER_DIST_DIR ??
    (fs.existsSync(defaultCustomiserDist) ? defaultCustomiserDist : undefined);

  const app = createApp({
    controlHost: env.PLATFORM_CONTROL_HOST,
    subdomainSuffix: env.PLATFORM_SUBDOMAIN_SUFFIX,
    previewSigningSecret: env.PREVIEW_SIGNING_SECRET,
    kistCmsBaseUrl: env.DEFAULT_KIST_BASE_URL,
    ssoSecret: env.KIST_SITES_SSO_SECRET,
    provisioningSecret: env.PROVISIONING_API_SECRET,
    edgeProxySecret: env.EDGE_PROXY_SECRET,
    isProduction: env.NODE_ENV === 'production',
    store,
    authStore: isAuthStore(store) ? store : undefined,
    cipher,
    purger,
    domainProvider,
    fallbackOrigin: env.CLOUDFLARE_FALLBACK_ORIGIN,
    customiserDistDir,
  });

  const server = serve(
    {
      fetch: app.fetch,
      port: env.PORT,
    },
    (info) => {
      console.log(
        `[kist-sites] listening on http://0.0.0.0:${info.port} (control=${env.PLATFORM_CONTROL_HOST}, suffix=.${env.PLATFORM_SUBDOMAIN_SUFFIX})`,
      );
    },
  );

  const shutdown = async () => {
    server.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[kist-sites] fatal startup error:', err);
  process.exit(1);
});
