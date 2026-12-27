export type DomainProviderStatus = 'pending' | 'active' | 'failed';
export type DomainProviderKind = 'cloudflare' | 'noop' | 'mock';

export interface DomainRegistrationResult {
  provider: DomainProviderKind;
  ok: boolean;
  providerHostnameId?: string;
  status: DomainProviderStatus;
  sslStatus: string;
  dcvTxtName?: string;
  dcvTxtValue?: string;
  errors?: string[];
}

export interface DomainStatusResult {
  provider: DomainProviderKind;
  ok: boolean;
  status: DomainProviderStatus;
  sslStatus: string;
  dcvTxtName?: string;
  dcvTxtValue?: string;
  errors?: string[];
}

export interface DomainDeleteResult {
  provider: DomainProviderKind;
  ok: boolean;
  error?: string;
}

export interface DomainProvider {
  registerHostname(hostname: string): Promise<DomainRegistrationResult>;
  getHostnameStatus(providerHostnameId: string): Promise<DomainStatusResult>;
  deleteHostname(providerHostnameId: string): Promise<DomainDeleteResult>;
}

interface CloudflareApiError {
  code?: number;
  message?: string;
}

interface CloudflareValidationRecord {
  txt_name?: string;
  txt_value?: string;
}

interface CloudflareCustomHostnameResult {
  id?: string;
  hostname?: string;
  status?: string;
  verification_errors?: string[];
  ownership_verification?: {
    type?: string;
    name?: string;
    value?: string;
  };
  ssl?: {
    status?: string;
    validation_records?: CloudflareValidationRecord[];
    validation_errors?: Array<{ message?: string }>;
  };
}

interface CloudflareApiResponse<T> {
  success?: boolean;
  result?: T;
  errors?: CloudflareApiError[];
}

const FAILED_HOSTNAME_STATUSES = new Set([
  'blocked',
  'test_blocked',
  'deleted',
  'moved',
  'pending_deletion',
  'failed',
]);

const FAILED_SSL_STATUSES = new Set([
  'validation_timed_out',
  'deletion_timed_out',
  'expired',
  'deleted',
  'failed',
]);

function mapCloudflareStatus(
  hostnameStatus: string | undefined,
  sslStatus: string | undefined,
): DomainProviderStatus {
  const hStatus = (hostnameStatus ?? '').toLowerCase();
  const sStatus = (sslStatus ?? '').toLowerCase();

  if (hStatus === 'active' && sStatus === 'active') {
    return 'active';
  }
  if (FAILED_HOSTNAME_STATUSES.has(hStatus) || FAILED_SSL_STATUSES.has(sStatus)) {
    return 'failed';
  }
  return 'pending';
}

function extractCloudflareDcv(result: CloudflareCustomHostnameResult | undefined): {
  dcvTxtName?: string;
  dcvTxtValue?: string;
} {
  if (!result) return {};
  if (result.ownership_verification?.name && result.ownership_verification?.value) {
    return {
      dcvTxtName: result.ownership_verification.name,
      dcvTxtValue: result.ownership_verification.value,
    };
  }
  const validationRec = result.ssl?.validation_records?.find(
    (rec) => Boolean(rec.txt_name) && Boolean(rec.txt_value),
  );
  if (validationRec?.txt_name && validationRec?.txt_value) {
    return {
      dcvTxtName: validationRec.txt_name,
      dcvTxtValue: validationRec.txt_value,
    };
  }
  return {};
}

function extractCloudflareErrors(
  body: CloudflareApiResponse<CloudflareCustomHostnameResult>,
): string[] {
  const errors: string[] = [];
  for (const err of body.errors ?? []) {
    if (err.message) errors.push(err.message);
  }
  for (const msg of body.result?.verification_errors ?? []) {
    if (msg) errors.push(msg);
  }
  for (const err of body.result?.ssl?.validation_errors ?? []) {
    if (err.message) errors.push(err.message);
  }
  return errors;
}

/**
 * Cloudflare for SaaS Custom Hostnames adapter.
 * Manages custom domain registration, DCV TXT records, SSL status polling, and deletion.
 */
export function createCloudflareDomainProvider(params: {
  zoneId: string;
  apiToken: string;
  fallbackOrigin?: string;
  fetchImpl?: typeof fetch;
}): DomainProvider {
  const fetchFn = params.fetchImpl ?? fetch;
  const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(params.zoneId)}/custom_hostnames`;
  const authHeaders = {
    Authorization: `Bearer ${params.apiToken}`,
    'Content-Type': 'application/json',
  };

  return {
    async registerHostname(hostname: string): Promise<DomainRegistrationResult> {
      const payload: Record<string, unknown> = {
        hostname: hostname.toLowerCase(),
        ssl: {
          method: 'txt',
          type: 'dv',
          settings: {
            min_tls_version: '1.2',
          },
        },
      };
      if (params.fallbackOrigin) {
        payload.custom_origin_server = params.fallbackOrigin;
      }

      try {
        const res = await fetchFn(baseUrl, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(payload),
        });

        const text = await res.text().catch(() => '');
        let body: CloudflareApiResponse<CloudflareCustomHostnameResult> = {};
        try {
          body = text ? (JSON.parse(text) as CloudflareApiResponse<CloudflareCustomHostnameResult>) : {};
        } catch {
          body = {};
        }

        const errors = extractCloudflareErrors(body);
        if (!res.ok || body.success === false || !body.result?.id) {
          return {
            provider: 'cloudflare',
            ok: false,
            status: 'failed',
            sslStatus: body.result?.ssl?.status ?? 'failed',
            errors:
              errors.length > 0
                ? errors
                : [`Cloudflare registerHostname failed (${res.status}): ${text.slice(0, 200)}`],
          };
        }

        const sslStatus = body.result.ssl?.status ?? 'pending_validation';
        const status = mapCloudflareStatus(body.result.status, sslStatus);
        const { dcvTxtName, dcvTxtValue } = extractCloudflareDcv(body.result);

        return {
          provider: 'cloudflare',
          ok: true,
          providerHostnameId: body.result.id,
          status,
          sslStatus,
          ...(dcvTxtName ? { dcvTxtName } : {}),
          ...(dcvTxtValue ? { dcvTxtValue } : {}),
          ...(errors.length > 0 ? { errors } : {}),
        };
      } catch (err) {
        return {
          provider: 'cloudflare',
          ok: false,
          status: 'failed',
          sslStatus: 'failed',
          errors: [err instanceof Error ? err.message : 'Network error contacting Cloudflare'],
        };
      }
    },

    async getHostnameStatus(providerHostnameId: string): Promise<DomainStatusResult> {
      const url = `${baseUrl}/${encodeURIComponent(providerHostnameId)}`;
      try {
        const res = await fetchFn(url, {
          method: 'GET',
          headers: authHeaders,
        });

        const text = await res.text().catch(() => '');
        let body: CloudflareApiResponse<CloudflareCustomHostnameResult> = {};
        try {
          body = text ? (JSON.parse(text) as CloudflareApiResponse<CloudflareCustomHostnameResult>) : {};
        } catch {
          body = {};
        }

        const errors = extractCloudflareErrors(body);
        if (!res.ok || body.success === false || !body.result) {
          return {
            provider: 'cloudflare',
            ok: false,
            status: 'failed',
            sslStatus: body.result?.ssl?.status ?? 'failed',
            errors:
              errors.length > 0
                ? errors
                : [`Cloudflare getHostnameStatus failed (${res.status}): ${text.slice(0, 200)}`],
          };
        }

        const sslStatus = body.result.ssl?.status ?? 'pending_validation';
        const status = mapCloudflareStatus(body.result.status, sslStatus);
        const { dcvTxtName, dcvTxtValue } = extractCloudflareDcv(body.result);

        return {
          provider: 'cloudflare',
          ok: true,
          status,
          sslStatus,
          ...(dcvTxtName ? { dcvTxtName } : {}),
          ...(dcvTxtValue ? { dcvTxtValue } : {}),
          ...(errors.length > 0 ? { errors } : {}),
        };
      } catch (err) {
        return {
          provider: 'cloudflare',
          ok: false,
          status: 'failed',
          sslStatus: 'failed',
          errors: [err instanceof Error ? err.message : 'Network error contacting Cloudflare'],
        };
      }
    },

    async deleteHostname(providerHostnameId: string): Promise<DomainDeleteResult> {
      const url = `${baseUrl}/${encodeURIComponent(providerHostnameId)}`;
      try {
        const res = await fetchFn(url, {
          method: 'DELETE',
          headers: authHeaders,
        });

        const text = await res.text().catch(() => '');
        let body: CloudflareApiResponse<{ id?: string }> = {};
        try {
          body = text ? (JSON.parse(text) as CloudflareApiResponse<{ id?: string }>) : {};
        } catch {
          body = {};
        }

        if (!res.ok || body.success !== true) {
          const cfErrors = body.errors?.map((e) => e.message).filter(Boolean).join('; ');
          const msg =
            cfErrors ||
            (res.ok
              ? `Cloudflare deleteHostname returned unexpected/malformed response (${res.status}): ${text.slice(0, 200)}`
              : `Cloudflare deleteHostname failed (${res.status}): ${text.slice(0, 200)}`);
          return {
            provider: 'cloudflare',
            ok: false,
            error: msg,
          };
        }

        return { provider: 'cloudflare', ok: true };
      } catch (err) {
        return {
          provider: 'cloudflare',
          ok: false,
          error: err instanceof Error ? err.message : 'Network error contacting Cloudflare',
        };
      }
    },
  };
}

/**
 * Deterministic no-op domain provider for local development without Cloudflare credentials.
 */
export function createNoopDomainProvider(): DomainProvider {
  return {
    async registerHostname(hostname: string): Promise<DomainRegistrationResult> {
      const clean = hostname.toLowerCase();
      return {
        provider: 'noop',
        ok: true,
        providerHostnameId: `noop_${clean}`,
        status: 'pending',
        sslStatus: 'pending_validation',
        dcvTxtName: `_cf-custom-hostname.${clean}`,
        dcvTxtValue: `noop-dcv-${clean}`,
      };
    },

    async getHostnameStatus(_providerHostnameId: string): Promise<DomainStatusResult> {
      return {
        provider: 'noop',
        ok: true,
        status: 'active',
        sslStatus: 'active',
      };
    },

    async deleteHostname(_providerHostnameId: string): Promise<DomainDeleteResult> {
      return {
        provider: 'noop',
        ok: true,
      };
    },
  };
}

export interface MockDomainRecord {
  providerHostnameId: string;
  hostname: string;
  status: DomainProviderStatus;
  sslStatus: string;
  dcvTxtName: string;
  dcvTxtValue: string;
  errors?: string[];
}

export interface MockDomainProvider extends DomainProvider {
  setStatus(
    providerHostnameId: string,
    patch: Partial<Pick<MockDomainRecord, 'status' | 'sslStatus' | 'errors'>>,
  ): void;
  getRecord(providerHostnameId: string): MockDomainRecord | undefined;
  listRecords(): MockDomainRecord[];
}

/**
 * Stateful in-memory mock domain provider for deterministic integration and unit tests.
 */
export function createMockDomainProvider(): MockDomainProvider {
  const records = new Map<string, MockDomainRecord>();
  let sequence = 0;

  return {
    async registerHostname(hostname: string): Promise<DomainRegistrationResult> {
      sequence += 1;
      const clean = hostname.toLowerCase();
      const id = `mock_cf_${sequence}`;
      const record: MockDomainRecord = {
        providerHostnameId: id,
        hostname: clean,
        status: 'pending',
        sslStatus: 'pending_validation',
        dcvTxtName: `_cf-custom-hostname.${clean}`,
        dcvTxtValue: `mock-dcv-token-${sequence}`,
      };
      records.set(id, record);
      return {
        provider: 'mock',
        ok: true,
        providerHostnameId: record.providerHostnameId,
        status: record.status,
        sslStatus: record.sslStatus,
        dcvTxtName: record.dcvTxtName,
        dcvTxtValue: record.dcvTxtValue,
      };
    },

    async getHostnameStatus(providerHostnameId: string): Promise<DomainStatusResult> {
      const record = records.get(providerHostnameId);
      if (!record) {
        return {
          provider: 'mock',
          ok: false,
          status: 'failed',
          sslStatus: 'not_found',
          errors: ['Custom hostname not found'],
        };
      }
      return {
        provider: 'mock',
        ok: true,
        status: record.status,
        sslStatus: record.sslStatus,
        dcvTxtName: record.dcvTxtName,
        dcvTxtValue: record.dcvTxtValue,
        ...(record.errors && record.errors.length > 0 ? { errors: record.errors } : {}),
      };
    },

    async deleteHostname(providerHostnameId: string): Promise<DomainDeleteResult> {
      if (!records.has(providerHostnameId)) {
        return {
          provider: 'mock',
          ok: false,
          error: 'Custom hostname not found',
        };
      }
      records.delete(providerHostnameId);
      return {
        provider: 'mock',
        ok: true,
      };
    },

    setStatus(providerHostnameId, patch) {
      const existing = records.get(providerHostnameId);
      if (!existing) return;
      records.set(providerHostnameId, { ...existing, ...patch });
    },

    getRecord(providerHostnameId) {
      return records.get(providerHostnameId);
    },

    listRecords() {
      return Array.from(records.values());
    },
  };
}
