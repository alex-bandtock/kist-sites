# Kist Sites (`kist-sites`)

Multi-tenant **Head-Builder & Managed Hosting** platform for UK charities paired with **Kist CMS** (`alex-bandtock/cairn-cms`), built on Node 22, Hono + Hono JSX, React + Vite (`/_admin` Site Customiser), Drizzle + PostgreSQL 16, and Google Cloud Run (`europe-west2`, London, UK GDPR).

## Platform Capabilities (Phases 1–4)

- **Multi-Tenant `Host` Resolution & Custom Domains:**
  - Instant free `<slug>.kistsites.org.uk` subdomains plus custom domains (`www` + apex) via Cloudflare for SaaS (`DomainProvider` with Cloudflare, Noop, and Mock adapters).
  - Live DNS verification poller (`dns.resolveCname` / `dns.resolveTxt`), IDNA/punycode normalization, canonical `301` redirects, bounded TTL LRU tenant caching, and a UK Registrar DNS onboarding wizard (123-reg, GoDaddy UK, IONOS UK, Fasthosts, Mythic Beasts, Namecheap) with IT volunteer email generator.
- **3 WCAG 2.1 AA/AAA Themes & 8-Block Page Builder:**
  - **Cairn** (classic community charity), **Civic** (GOV.UK-inspired AAA), and **Beacon** (campaign & fundraising appeals) themes with zero client JS required on public pages, self-hosted system font stacks (zero third-party font CDNs), automated WCAG contrast guardrails (`>= 4.5:1`), and statutory UK charity footers (OSCR/CCEW/CCNI).
  - Full SSR routes for all 7 UK charity blueprints (`org_profile`, `support_service`, `event`, `news_story`, `fundraising_appeal`, `team_member`, `policy_document`) plus the `page` blueprint with 8 accessible blocks (`hero`, `rich_text`, `blueprint_feed`, `call_to_action`, `impact_stats`, `faq_accordion`, `document_list`, `contact_panel`) and automatic heading-hierarchy enforcement across `en-GB`, Scottish Gaelic (`gd`), and Welsh (`cy`).
- **`/_admin` Site Customiser SPA & Admin REST API:**
  - React + Vite SPA (`apps/customiser`) bundled directly into the single production container (`/app/public`) and served at `/_admin/*` on the platform control plane.
  - Theme picker, live WCAG 2.1 AA/AAA brand colour picker (enforced server-side with `422` on `< 4.5:1`), navigation/footer/Donate CTA settings, API key rotation with pre-flight verification, UK Domain Wizard, and same-origin live preview iframe (`/_admin/preview/:siteId`, CSP `frame-ancestors 'self'`).
- **SSO Handoff, Magic Link Fallback & Self-Serve Provisioning:**
  - Signed HMAC-SHA256 SSO handoff from Kist CMS (`GET /auth/handoff`) with single-use `jti` replay protection, `HttpOnly` `__kist_admin_session` cookie, tenant-scoped session middleware, `GET /auth/me`, `POST /auth/logout`, and non-enumerating Magic Link fallback (`POST /auth/magic-link/request`, `GET /auth/magic-link/verify`).
  - Bearer-authenticated self-serve charity provisioning & offboarding API (`POST /api/v1/provision`, `DELETE /api/v1/provision/:spaceSlug`).
- **Security, Caching & First-Party Media Proxy:**
  - AES-256-GCM envelope encryption (`SITE_SECRETS_KEK`) for per-charity Kist Delivery keys, Preview keys, and webhook secrets.
  - In-app IP token-bucket rate limiting on `/_webhooks/kist`, `/auth/*`, `/_preview/enter`, and `/api/v1/provision/*`.
  - Live Draft Preview (`/_preview/enter`) with `Cache-Control: private, no-store` + `X-Robots-Tag: noindex, nofollow`, instant HMAC-verified webhook cache purging (`POST /_webhooks/kist`), first-party `/_media/:assetId` proxy (`ETag`/`304`), `/robots.txt`, multi-locale `/sitemap.xml`, and `/rss.xml`.

## Local Development

```bash
cp .env.example .env
pnpm install
pnpm db:up
pnpm build
pnpm dev
```

To iterate on the `/_admin` Site Customiser SPA with Vite HMR alongside the server:

```bash
pnpm --filter @kist-sites/customiser dev
```

## Verification

```bash
pnpm typecheck
pnpm build
pnpm test
```

## Production Packaging (Docker & Terraform)

### Single-Container Docker Build
Builds `@kist-cms/sdk`, `@kist-sites/server`, and `@kist-sites/customiser` (copied to `/app/public` with `CUSTOMISER_DIST_DIR=/app/public`), running as non-root user `kist` with a built-in `/healthz` `HEALTHCHECK`:

```bash
docker build -t kist-sites:local .
docker run --rm -p 8080:8080 --env-file .env kist-sites:local
```

### Google Cloud Run (`europe-west2`) via Terraform
Terraform configuration lives in [`deploy/gcp/terraform/`](deploy/gcp/terraform/) and provisions a dedicated `kist_sites` logical database on the shared Kist CMS Cloud SQL PG16 instance, `europe-west2` user-managed Secret Manager secrets, Artifact Registry, least-privilege IAM, and Cloud Run v2:

```bash
cd deploy/gcp/terraform
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform plan
terraform apply
```

## Documentation

- [Custom Domains & UK Registrar DNS Guide](docs/custom-domains.md)
- [Charity Graduation Guide (Zero Vendor Lock-In)](docs/graduation.md)
