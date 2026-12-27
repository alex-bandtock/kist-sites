import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createCloudflareUrlPurger, createNoopPurger } from './cache/purger.js';
import { loadEnv } from './config/env.js';
import { createSecretCipher } from './crypto/secrets.js';
import { createPostgresSiteStore, runMigrations } from './db/index.js';
import {
  createCloudflareDomainProvider,
  createNoopDomainProvider,
} from './domains/provider.js';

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

  const app = createApp({
    controlHost: env.PLATFORM_CONTROL_HOST,
    subdomainSuffix: env.PLATFORM_SUBDOMAIN_SUFFIX,
    previewSigningSecret: env.PREVIEW_SIGNING_SECRET,
    isProduction: env.NODE_ENV === 'production',
    store,
    cipher,
    purger,
    domainProvider,
    fallbackOrigin: env.CLOUDFLARE_FALLBACK_ORIGIN,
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
