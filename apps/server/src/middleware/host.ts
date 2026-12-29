import { domainToASCII } from 'node:url';
import type { MiddlewareHandler } from 'hono';
import type { TtlLruCache } from '../cache/lru.js';
import type { ResolvedSiteRecord, SiteStore } from '../db/index.js';
import { constantTimeEqual } from '../crypto/secrets.js';

export const EDGE_PROXY_SECRET_HEADER = 'x-kist-edge-secret';

const VALID_HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;
const FORBIDDEN_HOST_CHARS_RE = /[\s/?#\\@]/;
const DOTTED_QUAD_IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export function normalizeHost(rawHost: string | undefined | null): string | null {
  if (!rawHost || CONTROL_CHARS_RE.test(rawHost)) return null;
  // Take first value if comma-separated proxy header
  const first = rawHost.split(',')[0]?.trim() ?? '';
  if (!first) return null;
  // Strip optional :port (IPv4/hostname)
  const withoutPort = first.replace(/:\d+$/, '');
  const trimmedDot = withoutPort.endsWith('.') ? withoutPort.slice(0, -1) : withoutPort;
  if (!trimmedDot || FORBIDDEN_HOST_CHARS_RE.test(trimmedDot)) return null;

  // Convert internationalised domain names (IDNA) to ASCII punycode
  const ascii = domainToASCII(trimmedDot).toLowerCase();
  if (!ascii || ascii.length > 253 || !VALID_HOSTNAME_RE.test(ascii)) {
    return null;
  }
  // Reject WHATWG domainToASCII() IPv4 shorthand coercions (e.g. 0x7f000001, 2130706433, 0177.0.0.1, 127.1 -> 127.0.0.1)
  if (DOTTED_QUAD_IPV4_RE.test(ascii) && trimmedDot.toLowerCase() !== ascii) {
    return null;
  }
  return ascii;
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

/**
 * Evicts a site's platform subdomain and any associated custom domain hostnames
 * from the in-memory tenant resolution cache.
 */
export function evictTenantCacheForSite(
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>,
  params: {
    subdomain: string;
    subdomainSuffix: string;
    hostnames?: readonly string[];
  },
): void {
  const cleanSuffix = params.subdomainSuffix.toLowerCase().replace(/^\.+/, '');
  const subHost = normalizeHost(`${params.subdomain}.${cleanSuffix}`);
  if (subHost) {
    tenantCache.delete(subHost);
  }
  for (const raw of params.hostnames ?? []) {
    const normalized = normalizeHost(raw);
    if (normalized) {
      tenantCache.delete(normalized);
    }
  }
}

export interface HostVariables {
  resolvedHost: string;
  isControlPlane: boolean;
  tenant: ResolvedSiteRecord | null;
}

export interface HostMiddlewareOptions {
  controlHost: string;
  subdomainSuffix: string;
  store: SiteStore;
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>;
  isProduction?: boolean;
  trustForwardedHost?: boolean;
  edgeProxySecret?: string;
}

export function createHostResolutionMiddleware(
  deps: HostMiddlewareOptions,
): MiddlewareHandler<{ Variables: HostVariables }> {
  const controlHost = deps.controlHost.toLowerCase();
  const isProduction = Boolean(deps.isProduction);
  const trustForwardedHost = deps.trustForwardedHost ?? !isProduction;
  const configuredEdgeSecret = deps.edgeProxySecret?.trim() || undefined;

  return async (c, next) => {
    const edgeSecretHeader = c.req.header(EDGE_PROXY_SECRET_HEADER)?.trim();
    const hasValidEdgeSecret = Boolean(
      configuredEdgeSecret &&
        edgeSecretHeader &&
        constantTimeEqual(edgeSecretHeader, configuredEdgeSecret),
    );
    const canTrustForwardedHost = trustForwardedHost || hasValidEdgeSecret;
    const rawHost = canTrustForwardedHost
      ? (c.req.header('x-forwarded-host') ?? c.req.header('host'))
      : c.req.header('host');
    const host = normalizeHost(rawHost);

    if (!host) {
      return c.text('Bad Request: invalid Host header', 400);
    }

    c.set('resolvedHost', host);

    const isLocalDevControlHost =
      !isProduction && (host === 'localhost' || host === '127.0.0.1');

    if (host === controlHost || isLocalDevControlHost) {
      // Allow control plane routes (health, webhooks, admin) on control host (and localhost in non-prod)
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
