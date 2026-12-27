# Charity Graduation Guide (Zero Vendor Lock-In)

Kist Sites is intentionally built as a **stateless, replaceable presentation layer** ("head") on top of **Kist CMS**. Your charity can graduate from Kist Sites to a bespoke website (Next.js, Astro, SvelteKit, Remix, or any static/SSR host) at any time with **zero content migration** and **zero downtime**.

## 1. System Boundary: Where Your Data Lives

Kist Sites never owns your editorial content, media assets, or revision history:

- **Owned by Kist CMS (`cairn-cms`):**
  - All structured content entries (`org_profile`, `support_service`, `event`, `news_story`, `fundraising_appeal`, `team_member`, `policy_document`, and `page` block-builder entries)
  - All locales (`en-GB`, `gd`, `cy`), drafts, scheduled releases, and revision history
  - All uploaded media assets and document files in Google Cloud Storage
  - User accounts, RBAC roles, and API keys
- **Owned by Kist Sites (`kist-sites`):**
  - Only site routing (`subdomain`, `custom_domains`), encrypted Kist CMS API keys, and theme/navigation preferences (`themeConfig`)

Because your content remains in Kist CMS's open REST API, graduating to a custom frontend only requires building a new frontend against the exact same API and switching DNS.

## 2. Step-by-Step Graduation Path

### Step 1: Keep Your Kist CMS Space Running
Do not delete or modify your Kist CMS space. Your editors can continue publishing news, events, support services, and policy documents throughout the transition.

If your charity also wishes to self-host Kist CMS in the future, Kist CMS supports `single-tenant` mode and full content export.

### Step 2: Scaffold Your Bespoke Frontend
Use the official Kist CMS CLI and TypeScript SDK (`@kist-cms/sdk`) to scaffold a custom site and generate strongly typed models for your space:

```bash
npx @kist-cms/cli init my-charity-website
cd my-charity-website
npx @kist-cms/cli typegen
```

Alternatively, fork the `examples/charity-starter` template in `cairn-cms` and connect it with `@kist-cms/sdk`.

### Step 3: Create Dedicated API Keys & Verify on Staging
1. In **Kist Studio → Settings → API Keys**, create a new **Delivery API Key** (`crn_live_...`) and **Preview API Key** (`crn_prev_...`) specifically for your new frontend.
2. Deploy your new frontend to a staging URL on your chosen host (Google Cloud Run, Vercel, Netlify, Cloudflare Pages, etc.).
3. Verify all charity routes, UK locales (`en-GB`, `/gd`, `/cy`), media URLs, sitemaps, and WCAG 2.1 AA accessibility before touching DNS.

### Step 4: Zero-Downtime DNS Cutover
1. **24–48 hours before cutover:** Lower the DNS TTL on your `www` record (and apex record if applicable) to `300` seconds (5 minutes).
2. **At cutover:** Update your registrar's DNS records from `fallback.kistsites.org.uk` to your new hosting provider's target (`CNAME` / `A` / `ALIAS`).
3. Confirm HTTPS certificate issuance and live traffic on your new host.
4. Restore your DNS TTL to `3600` seconds once propagation is confirmed.

### Step 5: Clean Offboarding from Kist Sites
Once your custom domain is serving traffic on the new host:

1. **Revoke Kist Sites' API keys** in Kist Studio (and delete the Kist Sites webhook pointing to `https://sites.kistcms.org.uk/_webhooks/kist`).
2. **Deprovision the site from Kist Sites** (performed by a platform operator or automated offboarding):
   ```bash
   curl -X DELETE \
     -H "Authorization: Bearer ${PROVISIONING_API_SECRET}" \
     "https://sites.kistcms.org.uk/api/v1/provision/${SPACE_SLUG}"
   ```
   This atomically:
   - Deletes all Cloudflare for SaaS custom hostnames registered for the charity
   - Evicts the tenant from Kist Sites' in-memory routing cache
   - Permanently deletes the site row, custom domain records, admin sessions, and encrypted API keys from the `kist_sites` PostgreSQL database
