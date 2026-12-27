import type { MiddlewareHandler } from 'hono';
import type { TtlLruCache } from '../cache/lru.js';
import type { ResolvedSiteRecord, SiteStore } from '../db/index.js';

const VALID_HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

export function normalizeHost(rawHost: string | undefined | null): string | null {
  if (!rawHost) return null;
  // Take first value if comma-separated proxy header
  const first = rawHost.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!first) return null;
  // Strip optional :port (IPv4/hostname)
  const withoutPort = first.replace(/:\d+$/, '');
  const trimmedDot = withoutPort.endsWith('.') ? withoutPort.slice(0, -1) : withoutPort;
  if (!trimmedDot || trimmedDot.length > 253 || !VALID_HOSTNAME_RE.test(trimmedDot)) {
    return null;
  }
  return trimmedDot;
}

export function extractSubdomain(host: string, suffix: string): string | null {
  const cleanSuffix = suffix.toLowerCase().replace(/^\.+/, '');
  const dotSuffix = `.${cleanSuffix}`;
  if (!host.endsWith(dotSuffix)) return null;
  const sub = host.slice(0, -dotSuffix.length);
  // Only single-label subdomains (e.g. `forth-pantry.kistsites.org.uk`)
  if (!sub || sub.includes('.')) return null;
  return sub;
}

export interface HostVariables {
  resolvedHost: string;
  isControlPlane: boolean;
  tenant: ResolvedSiteRecord | null;
}

export function createHostResolutionMiddleware(deps: {
  controlHost: string;
  subdomainSuffix: string;
  store: SiteStore;
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>;
}): MiddlewareHandler<{ Variables: HostVariables }> {
  const controlHost = deps.controlHost.toLowerCase();

  return async (c, next) => {
    const rawHost = c.req.header('x-forwarded-host') ?? c.req.header('host');
    const host = normalizeHost(rawHost);

    if (!host) {
      return c.text('Bad Request: invalid Host header', 400);
    }

    c.set('resolvedHost', host);

    if (host === controlHost || host === 'localhost' || host === '127.0.0.1') {
      // Allow control plane routes (health, webhooks) on control host / localhost
      // If localhost has an explicit X-Kist-Site-Host override in dev, we still keep strict host matching
      c.set('isControlPlane', true);
      c.set('tenant', null);
      return next();
    }

    c.set('isControlPlane', false);

    let tenant = deps.tenantCache.get(host);
    if (tenant === undefined) {
      const subdomain = extractSubdomain(host, deps.subdomainSuffix);
      tenant = subdomain
        ? await deps.store.findBySubdomain(subdomain)
        : await deps.store.findByCustomDomain(host);
      deps.tenantCache.set(host, tenant);
    }

    if (!tenant) {
      return c.text('Site not found', 404);
    }

    // Redirect non-canonical custom domain aliases to canonical host (skip preview/internal paths)
    const pathname = new URL(c.req.url).pathname;
    if (
      host !== tenant.canonicalHost &&
      !host.endsWith(`.${deps.subdomainSuffix.toLowerCase()}`) &&
      !pathname.startsWith('/_preview/') &&
      !pathname.startsWith('/_media/')
    ) {
      const proto = c.req.header('x-forwarded-proto') === 'http' ? 'http' : 'https';
      const url = new URL(c.req.url);
      return c.redirect(`${proto}://${tenant.canonicalHost}${url.pathname}${url.search}`, 301);
    }

    c.set('tenant', tenant);
    return next();
  };
}
