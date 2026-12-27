# Kist Sites (`kist-sites`)

Multi-tenant **Head-Builder & Managed Hosting** platform for UK charities paired with **Kist CMS** (`alex-bandtock/cairn-cms`), built on Node 22, Hono + Hono JSX, Drizzle + PostgreSQL 16, and Google Cloud Run (`europe-west2`, London, UK GDPR).

## Phase 1 Implemented

- **Multi-Tenant `Host` Resolution:** Instant free `<slug>.kistsites.org.uk` subdomains + custom domain routing with canonical `301` redirects and bounded TTL LRU tenant caching.
- **Logical Database Isolation (`kist_sites`):** Drizzle PG16 schema (`sites`, `custom_domains`, `webhook_deliveries`) with advisory-locked auto-migrations (`AUTO_MIGRATE=true`), designed to share Kist CMS's Cloud SQL PG16 instance at £0 extra DB cost.
- **Encrypted Tenant Secrets:** AES-256-GCM envelope encryption (`SITE_SECRETS_KEK`) for per-charity Kist Delivery keys, Preview keys, and webhook secrets.
- **7 UK Charity Blueprints + UK Locales:** Full SSR routes for `org_profile`, `support_service`, `event`, `news_story`, `fundraising_appeal`, `team_member`, and `policy_document` across `en-GB` (default), Scottish Gaelic (`gd`), and Welsh (`cy`).
- **Cairn WCAG 2.1 AA/AAA Theme:** Zero client JS required, semantic HTML5 landmarks, skip-to-content link, automated WCAG contrast enforcement (`>= 4.5:1` AA / `>= 7:1` AAA), self-hosted system font stack (zero third-party font CDNs), and statutory UK charity footer (OSCR/CCEW/CCNI).
- **Live Draft Preview:** Signed short-lived preview tokens (`/_preview/enter`), `HttpOnly` `__kist_preview` cookie, and defense-in-depth `Cache-Control: private, no-store` + `CDN-Cache-Control: no-store` + `X-Robots-Tag: noindex, nofollow`.
- **Instant Webhook Cache Purge:** `POST /_webhooks/kist` verifying Kist CMS's `X-Kist-Signature-256` HMAC-SHA256 signature with ±300s replay guard, delivery deduplication, and Cloudflare exact-URL purging across subdomains, custom domains, and locales.
- **First-Party Edge Media Proxy & SEO:** `/_media/:assetId`, `/robots.txt`, multi-locale `/sitemap.xml`, and `/rss.xml`.

## Local Development

```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm dev
```

## Verification

```bash
pnpm typecheck
pnpm build
pnpm test
```
