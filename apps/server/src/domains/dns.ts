import dns from 'node:dns/promises';
import { normalizeHost } from '../middleware/host.js';
import type { DomainProvider, DomainStatusResult } from './provider.js';

export interface DnsResolver {
  resolveCname(hostname: string): Promise<string[]>;
  resolveTxt(hostname: string): Promise<string[][]>;
}

const DEFAULT_DNS_RESOLVER: DnsResolver = {
  resolveCname: (hostname) => dns.resolveCname(hostname),
  resolveTxt: (hostname) => dns.resolveTxt(hostname),
};

const NOT_FOUND_DNS_CODES = new Set(['ENOTFOUND', 'ENODATA', 'NODATA', 'NXDOMAIN']);

function getDnsErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

function normalizeDnsTarget(value: string): string {
  const trimmed = value.trim().replace(/\.$/, '');
  return normalizeHost(trimmed) ?? trimmed.toLowerCase();
}

export interface DnsVerificationResult {
  cnameValid: boolean;
  cnameRecords: string[];
  txtValid: boolean;
  txtRecords: string[];
  summaryStatus: 'waiting_dns' | 'dns_verified' | 'error';
  message: string;
  error?: string;
}

export interface VerifyDomainDnsParams {
  hostname: string;
  expectedCnameTarget: string | string[];
  acceptedCnameTargets?: string[];
  expectedTxtName?: string | null;
  expectedTxtValue?: string | null;
  resolver?: DnsResolver;
}

/**
 * Checks live DNS records (CNAME and optional DCV TXT) for a custom domain.
 * Handles NXDOMAIN / ENODATA gracefully without throwing so callers can poll safely.
 */
export async function verifyDomainDns(
  params: VerifyDomainDnsParams,
): Promise<DnsVerificationResult> {
  const resolver = params.resolver ?? DEFAULT_DNS_RESOLVER;
  const normalizedHost = normalizeHost(params.hostname);
  const primaryTargets = Array.isArray(params.expectedCnameTarget)
    ? params.expectedCnameTarget
    : [params.expectedCnameTarget];
  const expectedTargets = Array.from(
    new Set(
      [...primaryTargets, ...(params.acceptedCnameTargets ?? [])]
        .map(normalizeDnsTarget)
        .filter((t) => t.length > 0),
    ),
  );
  const expectedTarget = expectedTargets[0] ?? '';

  if (!normalizedHost) {
    return {
      cnameValid: false,
      cnameRecords: [],
      txtValid: false,
      txtRecords: [],
      summaryStatus: 'error',
      message: 'Invalid hostname provided for DNS verification.',
      error: 'Invalid hostname',
    };
  }

  let cnameRecords: string[] = [];
  let cnameValid = false;
  let lookupError: string | undefined;

  try {
    const rawCnames = await resolver.resolveCname(normalizedHost);
    cnameRecords = rawCnames.map(normalizeDnsTarget);
    cnameValid = cnameRecords.some((rec) => expectedTargets.includes(rec));
  } catch (err) {
    const code = getDnsErrorCode(err);
    if (!code || !NOT_FOUND_DNS_CODES.has(code)) {
      lookupError =
        err instanceof Error ? err.message : `DNS CNAME lookup failed (${code ?? 'UNKNOWN'})`;
    }
  }

  const requiresTxt = Boolean(
    params.expectedTxtName?.trim() && params.expectedTxtValue?.trim(),
  );
  let txtRecords: string[] = [];
  let txtValid = !requiresTxt;

  if (requiresTxt && params.expectedTxtName && params.expectedTxtValue) {
    // Allow underscore labels in DCV TXT names (e.g. `_cf-custom-hostname.www.charity.org.uk`)
    const txtHost = params.expectedTxtName.trim().replace(/\.$/, '').toLowerCase();
    const expectedTxt = params.expectedTxtValue.trim();

    try {
      const rawTxtChunks = await resolver.resolveTxt(txtHost);
      txtRecords = rawTxtChunks.map((chunks) => chunks.join('').trim());
      txtValid = txtRecords.some((rec) => rec === expectedTxt);
    } catch (err) {
      const code = getDnsErrorCode(err);
      if (!code || !NOT_FOUND_DNS_CODES.has(code)) {
        const txtErr =
          err instanceof Error ? err.message : `DNS TXT lookup failed (${code ?? 'UNKNOWN'})`;
        lookupError = lookupError ? `${lookupError}; ${txtErr}` : txtErr;
      }
    }
  }

  if (lookupError) {
    return {
      cnameValid,
      cnameRecords,
      txtValid,
      txtRecords,
      summaryStatus: 'error',
      message: `DNS lookup encountered an error: ${lookupError}`,
      error: lookupError,
    };
  }

  if (cnameValid && txtValid) {
    const matchedTarget =
      cnameRecords.find((rec) => expectedTargets.includes(rec)) ?? expectedTarget;
    return {
      cnameValid: true,
      cnameRecords,
      txtValid: true,
      txtRecords,
      summaryStatus: 'dns_verified',
      message: `DNS verified: ${normalizedHost} points to ${matchedTarget}.`,
    };
  }

  if (!cnameValid && !txtValid) {
    return {
      cnameValid: false,
      cnameRecords,
      txtValid: false,
      txtRecords,
      summaryStatus: 'waiting_dns',
      message: `Waiting for CNAME (${normalizedHost} -> ${expectedTarget}) and verification TXT record to propagate.`,
    };
  }

  if (!cnameValid) {
    const found = cnameRecords.length > 0 ? ` (currently pointing to ${cnameRecords.join(', ')})` : '';
    return {
      cnameValid: false,
      cnameRecords,
      txtValid,
      txtRecords,
      summaryStatus: 'waiting_dns',
      message: `Waiting for CNAME record: expected ${normalizedHost} to point to ${expectedTarget}${found}.`,
    };
  }

  return {
    cnameValid: true,
    cnameRecords,
    txtValid: false,
    txtRecords,
    summaryStatus: 'waiting_dns',
    message: 'CNAME is active; waiting for ownership verification TXT record to propagate.',
  };
}

export type DomainOnboardingStatus = 'waiting_dns' | 'issuing_ssl' | 'active' | 'failed';

export interface DomainOnboardingSummary {
  status: DomainOnboardingStatus;
  label: string;
  message: string;
  dns: DnsVerificationResult;
  provider?: DomainStatusResult;
}

/**
 * Combines live DNS verification results with Cloudflare for SaaS hostname/SSL status
 * into a clear charity-friendly onboarding status pill.
 */
export function computeDomainOnboardingStatus(
  dnsResult: DnsVerificationResult,
  providerStatus?: DomainStatusResult,
): DomainOnboardingSummary {
  if (providerStatus && (!providerStatus.ok || providerStatus.status === 'failed')) {
    const detail = providerStatus.errors?.join('; ') || 'SSL certificate provisioning failed.';
    return {
      status: 'failed',
      label: 'Action needed',
      message: detail,
      dns: dnsResult,
      provider: providerStatus,
    };
  }

  if (dnsResult.summaryStatus === 'error') {
    return {
      status: 'failed',
      label: 'Action needed',
      message: dnsResult.message,
      dns: dnsResult,
      ...(providerStatus ? { provider: providerStatus } : {}),
    };
  }

  if (dnsResult.summaryStatus !== 'dns_verified') {
    return {
      status: 'waiting_dns',
      label: 'Waiting for DNS',
      message: dnsResult.message,
      dns: dnsResult,
      ...(providerStatus ? { provider: providerStatus } : {}),
    };
  }

  if (
    providerStatus &&
    providerStatus.status === 'active' &&
    providerStatus.sslStatus.toLowerCase() === 'active'
  ) {
    return {
      status: 'active',
      label: 'Live over HTTPS',
      message: 'Your custom domain is verified and live with automatic HTTPS.',
      dns: dnsResult,
      provider: providerStatus,
    };
  }

  return {
    status: 'issuing_ssl',
    label: 'Issuing SSL',
    message: 'DNS is verified. Your free HTTPS security certificate is being issued.',
    dns: dnsResult,
    ...(providerStatus ? { provider: providerStatus } : {}),
  };
}

export async function pollDomainVerification(params: {
  hostname: string;
  expectedCnameTarget: string | string[];
  acceptedCnameTargets?: string[];
  expectedTxtName?: string | null;
  expectedTxtValue?: string | null;
  providerHostnameId?: string | null;
  domainProvider?: DomainProvider;
  resolver?: DnsResolver;
}): Promise<DomainOnboardingSummary> {
  const dnsResult = await verifyDomainDns({
    hostname: params.hostname,
    expectedCnameTarget: params.expectedCnameTarget,
    acceptedCnameTargets: params.acceptedCnameTargets,
    expectedTxtName: params.expectedTxtName,
    expectedTxtValue: params.expectedTxtValue,
    resolver: params.resolver,
  });

  let providerStatus: DomainStatusResult | undefined;
  if (params.providerHostnameId && params.domainProvider) {
    providerStatus = await params.domainProvider.getHostnameStatus(params.providerHostnameId);
  }

  return computeDomainOnboardingStatus(dnsResult, providerStatus);
}
