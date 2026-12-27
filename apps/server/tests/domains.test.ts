import { describe, expect, it, vi } from 'vitest';
import { TtlLruCache } from '../src/cache/lru.js';
import type { ResolvedSiteRecord } from '../src/db/index.js';
import {
  computeDomainOnboardingStatus,
  pollDomainVerification,
  verifyDomainDns,
  type DnsResolver,
} from '../src/domains/dns.js';
import {
  createCloudflareDomainProvider,
  createMockDomainProvider,
  createNoopDomainProvider,
} from '../src/domains/provider.js';
import {
  generateVolunteerDnsEmail,
  getRegistrarDnsGuide,
  UK_REGISTRARS,
} from '../src/domains/registrars.js';
import { evictTenantCacheForSite, normalizeHost } from '../src/middleware/host.js';

describe('DomainProvider adapters', () => {
  it('registers, polls, and deletes hostnames via Cloudflare for SaaS API', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });

      if (method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              id: 'cf-host-123',
              hostname: 'www.forthpantry.org.uk',
              status: 'pending',
              ownership_verification: {
                type: 'txt',
                name: '_cf-custom-hostname.www.forthpantry.org.uk',
                value: 'cf-verify-token-abc',
              },
              ssl: {
                status: 'pending_validation',
                validation_records: [
                  {
                    txt_name: '_acme-challenge.www.forthpantry.org.uk',
                    txt_value: 'acme-token-xyz',
                  },
                ],
              },
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (method === 'GET' && url.endsWith('/cf-host-123')) {
        return new Response(
          JSON.stringify({
            success: true,
            result: {
              id: 'cf-host-123',
              hostname: 'www.forthpantry.org.uk',
              status: 'active',
              ssl: { status: 'active' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (method === 'DELETE' && url.endsWith('/cf-host-123')) {
        return new Response(
          JSON.stringify({ success: true, result: { id: 'cf-host-123' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('Not found', { status: 404 });
    };

    const provider = createCloudflareDomainProvider({
      zoneId: 'zone-uk-1',
      apiToken: 'cf-secret-token',
      fallbackOrigin: 'fallback.kistsites.org.uk',
      fetchImpl,
    });

    const reg = await provider.registerHostname('www.forthpantry.org.uk');
    expect(reg.ok).toBe(true);
    expect(reg.provider).toBe('cloudflare');
    expect(reg.providerHostnameId).toBe('cf-host-123');
    expect(reg.status).toBe('pending');
    expect(reg.sslStatus).toBe('pending_validation');
    expect(reg.dcvTxtName).toBe('_cf-custom-hostname.www.forthpantry.org.uk');
    expect(reg.dcvTxtValue).toBe('cf-verify-token-abc');

    const parsedBody = JSON.parse(calls[0]!.body!) as Record<string, unknown>;
    expect(parsedBody.hostname).toBe('www.forthpantry.org.uk');
    expect(parsedBody.custom_origin_server).toBe('fallback.kistsites.org.uk');

    const status = await provider.getHostnameStatus('cf-host-123');
    expect(status.ok).toBe(true);
    expect(status.status).toBe('active');
    expect(status.sslStatus).toBe('active');

    const del = await provider.deleteHostname('cf-host-123');
    expect(del.ok).toBe(true);
    expect(del.provider).toBe('cloudflare');
  });

  it('handles Cloudflare API errors, failed SSL statuses, and network failures without throwing', async () => {
    const apiErrorProvider = createCloudflareDomainProvider({
      zoneId: 'zone-uk-1',
      apiToken: 'cf-secret-token',
      fetchImpl: async (_input, init) => {
        if (init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              success: false,
              errors: [{ code: 1406, message: 'Duplicate custom hostname found' }],
            }),
            { status: 409 },
          );
        }
        if (init?.method === 'GET') {
          return new Response(
            JSON.stringify({
              success: true,
              result: {
                id: 'cf-failed',
                status: 'blocked',
                ssl: {
                  status: 'validation_timed_out',
                  validation_errors: [{ message: 'CAA record prevented issuance' }],
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            errors: [{ message: 'Cannot delete hostname' }],
          }),
          { status: 500 },
        );
      },
    });

    const regErr = await apiErrorProvider.registerHostname('www.dup.org.uk');
    expect(regErr.ok).toBe(false);
    expect(regErr.status).toBe('failed');
    expect(regErr.errors).toContain('Duplicate custom hostname found');

    const failedStatus = await apiErrorProvider.getHostnameStatus('cf-failed');
    expect(failedStatus.ok).toBe(true);
    expect(failedStatus.status).toBe('failed');
    expect(failedStatus.sslStatus).toBe('validation_timed_out');
    expect(failedStatus.errors).toContain('CAA record prevented issuance');

    const delErr = await apiErrorProvider.deleteHostname('cf-failed');
    expect(delErr.ok).toBe(false);
    expect(delErr.error).toContain('Cannot delete hostname');

    const networkErrorProvider = createCloudflareDomainProvider({
      zoneId: 'zone-uk-1',
      apiToken: 'cf-secret-token',
      fetchImpl: async () => {
        throw new Error('ECONNRESET');
      },
    });

    const netReg = await networkErrorProvider.registerHostname('www.neterr.org.uk');
    expect(netReg.ok).toBe(false);
    expect(netReg.status).toBe('failed');
    expect(netReg.errors?.[0]).toContain('ECONNRESET');

    const netStatus = await networkErrorProvider.getHostnameStatus('cf-1');
    expect(netStatus.ok).toBe(false);
    expect(netStatus.status).toBe('failed');

    const netDel = await networkErrorProvider.deleteHostname('cf-1');
    expect(netDel.ok).toBe(false);
    expect(netDel.error).toContain('ECONNRESET');
  });

  it('fails deleteHostname on HTTP 200 with malformed HTML or missing success: true', async () => {
    const htmlProvider = createCloudflareDomainProvider({
      zoneId: 'zone-uk-1',
      apiToken: 'cf-secret-token',
      fetchImpl: async () =>
        new Response('<html>502 proxy page with 200</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    });

    const htmlRes = await htmlProvider.deleteHostname('cf-host-123');
    expect(htmlRes.provider).toBe('cloudflare');
    expect(htmlRes.ok).toBe(false);
    expect(htmlRes.error).toBeTruthy();

    const emptyJsonProvider = createCloudflareDomainProvider({
      zoneId: 'zone-uk-1',
      apiToken: 'cf-secret-token',
      fetchImpl: async () =>
        new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const emptyJsonRes = await emptyJsonProvider.deleteHostname('cf-host-123');
    expect(emptyJsonRes.provider).toBe('cloudflare');
    expect(emptyJsonRes.ok).toBe(false);
    expect(emptyJsonRes.error).toBeTruthy();
  });

  it('supports Noop and stateful Mock domain providers', async () => {
    const noop = createNoopDomainProvider();
    const noopReg = await noop.registerHostname('www.local-charity.org.uk');
    expect(noopReg.ok).toBe(true);
    expect(noopReg.provider).toBe('noop');
    expect(noopReg.providerHostnameId).toBe('noop_www.local-charity.org.uk');
    expect((await noop.getHostnameStatus(noopReg.providerHostnameId!)).status).toBe('active');
    expect((await noop.deleteHostname(noopReg.providerHostnameId!)).ok).toBe(true);

    const mock = createMockDomainProvider();
    const reg = await mock.registerHostname('www.forthpantry.org.uk');
    expect(reg.ok).toBe(true);
    expect(reg.provider).toBe('mock');
    expect(reg.status).toBe('pending');
    expect(reg.dcvTxtName).toBe('_cf-custom-hostname.www.forthpantry.org.uk');

    const pending = await mock.getHostnameStatus(reg.providerHostnameId!);
    expect(pending.status).toBe('pending');

    mock.setStatus(reg.providerHostnameId!, { status: 'active', sslStatus: 'active' });
    const active = await mock.getHostnameStatus(reg.providerHostnameId!);
    expect(active.status).toBe('active');
    expect(active.sslStatus).toBe('active');

    const deleted = await mock.deleteHostname(reg.providerHostnameId!);
    expect(deleted.ok).toBe(true);
    const missing = await mock.getHostnameStatus(reg.providerHostnameId!);
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe('failed');
  });
});

describe('Live DNS verification poller & onboarding status transitions', () => {
  it('verifies matching CNAME (case-insensitive & trailing dot) and multi-chunk TXT records', async () => {
    const resolver: DnsResolver = {
      resolveCname: vi.fn(async () => ['FALLBACK.KistSites.org.uk.']),
      resolveTxt: vi.fn(async () => [['part-one-', 'part-two']]),
    };

    const res = await verifyDomainDns({
      hostname: 'WWW.ForthPantry.org.uk.',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: '_cf-custom-hostname.www.forthpantry.org.uk',
      expectedTxtValue: 'part-one-part-two',
      resolver,
    });

    expect(res.cnameValid).toBe(true);
    expect(res.txtValid).toBe(true);
    expect(res.summaryStatus).toBe('dns_verified');
    expect(res.cnameRecords).toEqual(['fallback.kistsites.org.uk']);
    expect(res.txtRecords).toEqual(['part-one-part-two']);
  });

  it('handles CNAME mismatch, NXDOMAIN/ENODATA, and TXT mismatch gracefully', async () => {
    const mismatchResolver: DnsResolver = {
      resolveCname: async () => ['old-host.example.com'],
      resolveTxt: async () => [['wrong-token']],
    };
    const mismatch = await verifyDomainDns({
      hostname: 'www.forthpantry.org.uk',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: '_cf-custom-hostname.www.forthpantry.org.uk',
      expectedTxtValue: 'expected-token',
      resolver: mismatchResolver,
    });
    expect(mismatch.cnameValid).toBe(false);
    expect(mismatch.txtValid).toBe(false);
    expect(mismatch.summaryStatus).toBe('waiting_dns');

    const nxResolver: DnsResolver = {
      resolveCname: async () => {
        const err = Object.assign(new Error('queryCname ENOTFOUND'), { code: 'ENOTFOUND' });
        throw err;
      },
      resolveTxt: async () => {
        const err = Object.assign(new Error('queryTxt ENODATA'), { code: 'ENODATA' });
        throw err;
      },
    };
    const nx = await verifyDomainDns({
      hostname: 'www.forthpantry.org.uk',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: '_cf-custom-hostname.www.forthpantry.org.uk',
      expectedTxtValue: 'expected-token',
      resolver: nxResolver,
    });
    expect(nx.cnameValid).toBe(false);
    expect(nx.txtValid).toBe(false);
    expect(nx.summaryStatus).toBe('waiting_dns');
    expect(nx.error).toBeUndefined();
  });

  it('transitions onboarding status cleanly through waiting_dns -> issuing_ssl -> active and failed', async () => {
    const mockProvider = createMockDomainProvider();
    const reg = await mockProvider.registerHostname('www.forthpantry.org.uk');

    // 1. Waiting for DNS
    const waiting = await pollDomainVerification({
      hostname: 'www.forthpantry.org.uk',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: reg.dcvTxtName,
      expectedTxtValue: reg.dcvTxtValue,
      providerHostnameId: reg.providerHostnameId,
      domainProvider: mockProvider,
      resolver: {
        resolveCname: async () => {
          throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
        },
        resolveTxt: async () => {
          throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' });
        },
      },
    });
    expect(waiting.status).toBe('waiting_dns');
    expect(waiting.label).toBe('Waiting for DNS');

    // 2. DNS verified, provider SSL still pending -> issuing_ssl
    const verifiedResolver: DnsResolver = {
      resolveCname: async () => ['fallback.kistsites.org.uk'],
      resolveTxt: async () => [[reg.dcvTxtValue!]],
    };
    const issuing = await pollDomainVerification({
      hostname: 'www.forthpantry.org.uk',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: reg.dcvTxtName,
      expectedTxtValue: reg.dcvTxtValue,
      providerHostnameId: reg.providerHostnameId,
      domainProvider: mockProvider,
      resolver: verifiedResolver,
    });
    expect(issuing.status).toBe('issuing_ssl');
    expect(issuing.label).toBe('Issuing SSL');

    // 3. Provider active + SSL active -> active
    mockProvider.setStatus(reg.providerHostnameId!, { status: 'active', sslStatus: 'active' });
    const active = await pollDomainVerification({
      hostname: 'www.forthpantry.org.uk',
      expectedCnameTarget: 'fallback.kistsites.org.uk',
      expectedTxtName: reg.dcvTxtName,
      expectedTxtValue: reg.dcvTxtValue,
      providerHostnameId: reg.providerHostnameId,
      domainProvider: mockProvider,
      resolver: verifiedResolver,
    });
    expect(active.status).toBe('active');
    expect(active.label).toBe('Live over HTTPS');

    // 4. Provider failed -> failed
    const failed = computeDomainOnboardingStatus(active.dns, {
      provider: 'cloudflare',
      ok: true,
      status: 'failed',
      sslStatus: 'validation_timed_out',
      errors: ['CAA check failed'],
    });
    expect(failed.status).toBe('failed');
    expect(failed.label).toBe('Action needed');
    expect(failed.message).toContain('CAA check failed');
  });
});

describe('UK registrar DNS onboarding wizard', () => {
  it('provides plain-English www CNAME and apex instructions for all 6 UK registrars', () => {
    expect(UK_REGISTRARS).toHaveLength(6);

    for (const registrar of UK_REGISTRARS) {
      const guide = getRegistrarDnsGuide(registrar.id, {
        hostname: 'www.forthpantry.org.uk',
        fallbackOrigin: 'fallback.kistsites.org.uk',
        txtName: '_cf-custom-hostname.www.forthpantry.org.uk',
        txtValue: 'verify-123',
      });

      expect(guide.registrar.id).toBe(registrar.id);
      expect(guide.apexDomain).toBe('forthpantry.org.uk');
      expect(guide.wwwHostname).toBe('www.forthpantry.org.uk');
      expect(guide.records).toHaveLength(2);
      expect(guide.records[0]).toMatchObject({
        type: 'CNAME',
        host: 'www',
        value: 'fallback.kistsites.org.uk',
      });
      expect(guide.records[1]).toMatchObject({
        type: 'TXT',
        host: '_cf-custom-hostname.www',
        value: 'verify-123',
      });
      expect(guide.wwwSteps.length).toBeGreaterThanOrEqual(3);
      expect(guide.apexSteps.length).toBeGreaterThanOrEqual(2);
      expect(guide.wwwSteps.join(' ')).toContain('fallback.kistsites.org.uk');
    }
  });

  it('generates a copy-pasteable IT volunteer DNS email with charity name, CNAME, and optional TXT', () => {
    const email = generateVolunteerDnsEmail({
      charityName: 'Forth Community Pantry',
      hostname: 'forthpantry.org.uk',
      fallbackOrigin: 'fallback.kistsites.org.uk',
      txtName: '_cf-custom-hostname.www.forthpantry.org.uk',
      txtValue: 'verify-xyz',
      registrarId: '123-reg',
      senderName: 'Mairi MacLeod',
    });

    expect(email.subject).toContain('Forth Community Pantry');
    expect(email.subject).toContain('www.forthpantry.org.uk');
    expect(email.body).toContain('fallback.kistsites.org.uk');
    expect(email.body).toContain('verify-xyz');
    expect(email.body).toContain('123-reg');
    expect(email.body).toContain('Mairi MacLeod');
    expect(email.body).toContain('MX');
  });
});

describe('Host IDNA normalization & tenant cache eviction', () => {
  it('normalizes Unicode IDNA domains to punycode, strips ports and trailing dots, and rejects invalid hosts', () => {
    expect(normalizeHost('café.org.uk')).toBe('xn--caf-dma.org.uk');
    expect(normalizeHost('WWW.ForthPantry.org.uk.:443')).toBe('www.forthpantry.org.uk');
    expect(normalizeHost('www.forthpantry.org.uk:8080, proxy.internal')).toBe(
      'www.forthpantry.org.uk',
    );
    expect(normalizeHost('')).toBeNull();
    expect(normalizeHost('bad host with spaces')).toBeNull();
    expect(normalizeHost('https://evil.example')).toBeNull();
  });

  it('rejects URL delimiters, control characters, and IPv4 shorthand coercions while keeping 127.0.0.1 and IDNA', () => {
    // URL delimiters
    expect(normalizeHost('example.org.uk/path')).toBeNull();
    expect(normalizeHost('example.org.uk?query=1')).toBeNull();
    expect(normalizeHost('example.org.uk#hash')).toBeNull();
    expect(normalizeHost('example.org.uk\\evil')).toBeNull();

    // Control characters
    expect(normalizeHost('example.org.uk\r\n')).toBeNull();
    expect(normalizeHost('example.org.uk\t')).toBeNull();
    expect(normalizeHost('example.org.uk\0')).toBeNull();

    // WHATWG IPv4 shorthand coercions
    expect(normalizeHost('0x7f000001')).toBeNull();
    expect(normalizeHost('2130706433')).toBeNull();
    expect(normalizeHost('0177.0.0.1')).toBeNull();
    expect(normalizeHost('127.1')).toBeNull();

    // Valid local dev dotted-quad IPv4 and Unicode IDNA still accepted
    expect(normalizeHost('127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeHost('127.0.0.1:4000')).toBe('127.0.0.1');
    expect(normalizeHost('münchen.de:8443')).toBe('xn--mnchen-3ya.de');
  });

  it('evicts subdomain and custom domain entries from tenant LRU cache', () => {
    const cache = new TtlLruCache<string, ResolvedSiteRecord | null>(50, 60_000);
    cache.set('forth-pantry.kistsites.org.uk', null);
    cache.set('www.forthpantry.org.uk', null);
    cache.set('xn--caf-dma.org.uk', null);
    cache.set('other-charity.kistsites.org.uk', null);

    evictTenantCacheForSite(cache, {
      subdomain: 'forth-pantry',
      subdomainSuffix: 'kistsites.org.uk',
      hostnames: ['WWW.ForthPantry.org.uk.', 'café.org.uk'],
    });

    expect(cache.get('forth-pantry.kistsites.org.uk')).toBeUndefined();
    expect(cache.get('www.forthpantry.org.uk')).toBeUndefined();
    expect(cache.get('xn--caf-dma.org.uk')).toBeUndefined();
    expect(cache.get('other-charity.kistsites.org.uk')).toBeNull();
  });
});
