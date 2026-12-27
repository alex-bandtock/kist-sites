# Custom Domains & UK Registrar DNS Guide

Kist Sites provides every charity with an instant free subdomain (`<slug>.kistsites.org.uk`) and supports bringing a custom charity domain (for example `www.forthpantry.org.uk` and `forthpantry.org.uk`) with automated TLS via **Cloudflare for SaaS**.

## 1. Architecture Overview

- **Cloudflare for SaaS (`DomainProvider` + `CachePurger`):** Kist Sites registers each charity custom hostname against the platform's Cloudflare zone with a fallback origin (`fallback.kistsites.org.uk`, pointing to the Cloud Run service).
- **Automated SSL/TLS:** Cloudflare provisions DV certificates automatically using HTTP-01 validation (once `CNAME` points to `fallback.kistsites.org.uk`) or pre-validation TXT DCV (`_cf-custom-hostname.<domain>`) for zero-downtime migration from an existing website.
- **Canonical `301` Redirects:** Each site marks one custom domain as canonical (typically `www.<charity>.org.uk`). Requests to non-canonical custom domains automatically redirect `301` to the canonical host while preserving path and query string.
- **Draft Preview Cache Bypass:** Public responses include `Cache-Control` / `CDN-Cache-Control` headers; preview sessions (`__kist_preview` cookie or `preview=1` query) emit `private, no-store` and `CDN-Cache-Control: no-store`.

## 2. Platform Operator Setup (Cloudflare)

1. Add the platform domain (`kistsites.org.uk`) to Cloudflare and enable **SSL/TLS → Custom Hostnames (Cloudflare for SaaS)**.
2. Create a proxied DNS record for the fallback origin (`fallback.kistsites.org.uk`) pointing to your Cloud Run custom domain / load balancer, and set it as the **Fallback Origin** in Cloudflare for SaaS.
3. Create a scoped Cloudflare API token with:
   - `Zone → SSL and Certificates → Edit`
   - `Zone → Cache Purge → Purge`
4. Configure Kist Sites environment variables (or Terraform `variables.tf`):
   - `CLOUDFLARE_ZONE_ID`
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_FALLBACK_ORIGIN=fallback.kistsites.org.uk`
5. Add a Cloudflare **Cache Rule** to bypass edge caching whenever:
   - `Cookie` contains `__kist_preview`, **OR**
   - `URI Query String` contains `preview=1`, **OR**
   - `URI Path` starts with `/_preview/`, `/_admin`, `/auth/`, or `/api/v1/`

## 3. Charity Onboarding Workflow (`/_admin` Domain Wizard)

Charity administrators connect a domain inside `/_admin` (**Custom Domains**):

1. Enter the domain (e.g. `www.forthpantry.org.uk`) and select the charity's UK registrar.
2. Add the displayed DNS records at the registrar:
   - **`www` record:** `CNAME` with Name `www` → Target `fallback.kistsites.org.uk`.
   - **Optional pre-validation TXT record** (for zero-downtime migration from an existing host): `TXT` with the `_cf-custom-hostname` name and token shown in the wizard.
   - **Apex (`@`) domain:** Configure an HTTP `301` forwarding/redirect rule from `example.org.uk` → `https://www.example.org.uk` (or use an `ALIAS` / `ANAME` / CNAME-flattening record if supported by your registrar).
3. Click **Verify DNS**. Kist Sites runs live `dns.resolveCname` and `dns.resolveTxt` checks and polls Cloudflare for SaaS certificate status:
   - `waiting_dns` → DNS records not yet visible
   - `issuing_ssl` → DNS verified, TLS certificate provisioning in progress
   - `active` → HTTPS live and serving traffic
   - `failed` → Certificate or DNS error (details displayed in the wizard)
4. Need help from an IT volunteer? Click **Generate IT Volunteer Email** to produce a plain-English email containing the exact DNS records and registrar instructions.

## 4. Supported UK Registrars

| Registrar | `www` Record | Apex (`@`) Strategy | Notes |
|---|---|---|---|
| **123-reg** | `CNAME` `www` → `fallback.kistsites.org.uk` | Web Forwarding (`301`) to `https://www.<domain>` | Remove any existing `A` / `AAAA` record on `www` first. |
| **GoDaddy UK** | `CNAME` `www` → `fallback.kistsites.org.uk` | Domain Forwarding (`301`, Permanent) to `https://www.<domain>` | Set TTL to 600s for faster cutover. |
| **IONOS UK** | `CNAME` `www` → `fallback.kistsites.org.uk` | Domain Redirect (`301`) to `https://www.<domain>` | Disable IONOS parking page before saving. |
| **Fasthosts** | `CNAME` `www` → `fallback.kistsites.org.uk` | Web Forwarding (`301`) to `https://www.<domain>` | Confirm no conflicting `A` record exists for `www`. |
| **Mythic Beasts** | `CNAME` `www` → `fallback.kistsites.org.uk` | `ANAME` / `ALIAS` or HTTPS redirect service | Excellent UK registrar with native `ANAME` support. |
| **Namecheap** | `CNAME` `www` → `fallback.kistsites.org.uk` | URL Redirect Record (`301`) or `ALIAS` | Ensure Namecheap BasicDNS is active if using Advanced DNS. |

## 5. Troubleshooting

- **Conflicting `A` or `AAAA` records on `www`:** DNS does not allow a `CNAME` to coexist with `A`/`AAAA` records on the same host. Delete old `A`/`AAAA` records for `www` before adding the `CNAME`.
- **Propagation delay:** Existing records with high TTLs (e.g. `86400`s) can take up to 24 hours to clear worldwide caches. Wait and re-run **Verify DNS**.
- **CAA records blocking certificate issuance:** If the domain has restrictive DNS `CAA` records, ensure `letsencrypt.org` and `pki.goog` (Google Trust Services) are permitted so Cloudflare for SaaS can issue certificates.
- **Apex redirect loops:** Ensure your registrar's apex forwarding points to `https://www.<domain>` and that `www.<domain>` is marked as the canonical domain in `/_admin`.
