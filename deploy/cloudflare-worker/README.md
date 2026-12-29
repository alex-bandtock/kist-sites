# Kist Edge Router (Cloudflare Worker)

Replaces the **\$18.25/mo** GCP Global External Application Load Balancer (`kistcms-http-rule` / `kistcms-https-rule`) in project `cairn-519016` (`europe-west2`) with **Cloudflare Free** + a single Worker (**\$0/mo** up to 100,000 requests/day).

## Routing

| Hostname | Action |
|---|---|
| `www.kistcms.uk/*` | `301` → `https://kistcms.uk/*` |
| `kistcms.uk/*` | Proxy to `cairn-cms` Cloud Run (`x-kist-edge-secret` stripped) |
| `sites.kistcms.uk/*` | Proxy to `kist-sites` control plane (`x-forwarded-host` + `x-kist-edge-secret`) |
| `<slug>.kistcms.uk/*` | Proxy to `kist-sites` tenant site (1st-level wildcard, covered by Free Universal SSL) |
| Custom charity domains (Cloudflare for SaaS) | Proxy to `kist-sites` tenant site |

> Note: Cloudflare terminates TLS at UK PoPs for UK visitors while Cloud SQL, GCS, and Cloud Run stay pinned to `europe-west2` (London).

---

## Zero-Downtime Cutover (`cairn-519016`)

### 1. Create `EDGE_PROXY_SECRET` in GCP Secret Manager and deploy `kist-sites`

```bash
export PROJECT_ID="cairn-519016"
export REGION="europe-west2"
export EDGE_SECRET="$(openssl rand -hex 32)"

# Create secret strictly replicated in europe-west2 (UK GDPR)
printf '%s' "$EDGE_SECRET" | gcloud secrets create kist-sites-edge-proxy-secret \
  --project="$PROJECT_ID" \
  --replication-policy=user-managed \
  --locations="$REGION" \
  --data-file=- \
  --quiet

# Grant kist-sites Cloud Run service account access
gcloud secrets add-iam-policy-binding kist-sites-edge-proxy-secret \
  --project="$PROJECT_ID" \
  --member="serviceAccount:kist-sites-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor" \
  --quiet

# Deploy the updated kist-sites image (from repo root) and attach the secret
gcloud run deploy kist-sites \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --update-secrets=EDGE_PROXY_SECRET=kist-sites-edge-proxy-secret:latest \
  --quiet
```

*(Existing GCP Load Balancer traffic continues to work because `kist-sites` still accepts direct `Host` headers when `X-Kist-Edge-Secret` is absent.)*

### 2. Configure Cloudflare Free zone and deploy the Worker

1. Add `kistcms.uk` to Cloudflare on the **Free** plan.
2. Add three **proxied** (orange-cloud) placeholder DNS records so the Worker intercepts every request:
   - `AAAA` `@` → `100::` (Proxied)
   - `AAAA` `www` → `100::` (Proxied)
   - `AAAA` `*` → `100::` (Proxied)
3. Set SSL/TLS encryption mode to **Full (strict)**.
4. Add a Cloudflare **Cache Rule** to bypass edge caching when:
   - `Cookie` contains `__kist_preview`, **or**
   - `URI Query String` contains `preview=1`, **or**
   - `URI Path` starts with `/_preview/`, `/_admin`, `/auth/`, or `/api/v1/`
   *(Also set a bypass rule for `kistcms.uk` if you ever enable "Cache Everything".)*
5. Deploy the Worker from `deploy/cloudflare-worker/`:

```bash
cd deploy/cloudflare-worker
printf '%s' "$EDGE_SECRET" | npx wrangler secret put EDGE_PROXY_SECRET
npx wrangler deploy
```

6. Switch `kistcms.uk`'s nameservers in Google Cloud Domains to the two Cloudflare nameservers shown in the dashboard.

### 3. Verify through Cloudflare

Wait until Cloudflare marks the zone **Active** (typically a few minutes to an hour), then verify:

```bash
curl -sI https://kistcms.uk/healthz | grep -iE 'HTTP/|cf-ray'
curl -sI https://www.kistcms.uk/ | grep -iE 'HTTP/|location:|cf-ray'
curl -sI https://sites.kistcms.uk/healthz | grep -iE 'HTTP/|cf-ray'
```

### 4. Switch `kist-sites` to `<slug>.kistcms.uk`

```bash
gcloud run services update kist-sites \
  --project=cairn-519016 \
  --region=europe-west2 \
  --update-env-vars=PLATFORM_SUBDOMAIN_SUFFIX=kistcms.uk,CLOUDFLARE_FALLBACK_ORIGIN=sites.kistcms.uk \
  --quiet

# Optional: account for Cloudflare + GFE proxy hops on cairn-cms
gcloud run services update cairn-cms \
  --project=cairn-519016 \
  --region=europe-west2 \
  --update-env-vars=TRUST_PROXY_HOPS=2 \
  --quiet
```

*(If you are using Cloudflare for SaaS custom hostnames, set the Fallback Origin to `sites.kistcms.uk` in **SSL/TLS → Custom Hostnames** and ensure `kistcms.uk` is on Cloudflare.)*

---

## 5. Tear Down the GCP Load Balancer, Certs & Cloud DNS

Only run these **after** Step 3 & Step 4 are verified live via Cloudflare (`cf-ray` header present):

```bash
export PROJECT_ID="cairn-519016"
export REGION="europe-west2"

# 1. Forwarding rules (this stops the $18.25/mo charge)
gcloud compute forwarding-rules delete kistcms-http-rule kistcms-https-rule \
  --global --project="$PROJECT_ID" --quiet

# 2. Target proxies
gcloud compute target-https-proxies delete kistcms-https-proxy \
  --global --project="$PROJECT_ID" --quiet
gcloud compute target-http-proxies delete kistcms-http-proxy \
  --global --project="$PROJECT_ID" --quiet

# 3. URL maps
gcloud compute url-maps delete kistcms-url-map kistcms-http-redirect \
  --global --project="$PROJECT_ID" --quiet

# 4. Backend services
gcloud compute backend-services delete kistcms-backend kist-sites-backend \
  --global --project="$PROJECT_ID" --quiet

# 5. Serverless NEGs
gcloud compute network-endpoint-groups delete kistcms-neg kist-sites-neg \
  --region="$REGION" --project="$PROJECT_ID" --quiet

# 6. Static external IP
gcloud compute addresses delete kistcms-lb-ip \
  --global --project="$PROJECT_ID" --quiet

# 7. Certificate Manager map entries, map, certs, and DNS authorizations
for entry in kistcms-apex kistcms-www kist-sites-root kist-sites-wildcard; do
  gcloud certificate-manager maps entries delete "$entry" \
    --map=kistcms-cert-map --location=global --project="$PROJECT_ID" --quiet
done
gcloud certificate-manager maps delete kistcms-cert-map \
  --location=global --project="$PROJECT_ID" --quiet
gcloud certificate-manager certificates delete kistcms-root-cert kist-sites-wildcard-cert \
  --location=global --project="$PROJECT_ID" --quiet
gcloud certificate-manager dns-authorizations delete kistcms-root-dns-auth kist-sites-dns-auth \
  --location=global --project="$PROJECT_ID" --quiet
```

Once DNS propagation to Cloudflare has settled (24–48 hrs), remove all non-NS/SOA records from the `kistcms-uk` Cloud DNS zone and delete it to save the remaining \$0.20/mo:

```bash
gcloud dns managed-zones delete kistcms-uk --project=cairn-519016 --quiet
```
