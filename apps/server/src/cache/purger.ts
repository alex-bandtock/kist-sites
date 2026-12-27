export interface CachePurgeResult {
  provider: 'cloudflare' | 'noop';
  purgedCount: number;
  ok: boolean;
  error?: string;
}

export interface CachePurger {
  purgeUrls(urls: readonly string[]): Promise<CachePurgeResult>;
}

const CLOUDFLARE_BATCH_LIMIT = 30;

export function createNoopPurger(): CachePurger {
  return {
    async purgeUrls(urls) {
      return { provider: 'noop', purgedCount: urls.length, ok: true };
    },
  };
}

/**
 * Cloudflare exact-URL cache purger (free on all Cloudflare plans, <300ms global purge).
 * Batches into chunks of 30 URLs per Cloudflare API limits.
 */
export function createCloudflareUrlPurger(params: {
  zoneId: string;
  apiToken: string;
  fetchImpl?: typeof fetch;
}): CachePurger {
  const fetchFn = params.fetchImpl ?? fetch;
  const endpoint = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(params.zoneId)}/purge_cache`;

  return {
    async purgeUrls(urls) {
      const uniqueUrls = Array.from(new Set(urls));
      if (uniqueUrls.length === 0) {
        return { provider: 'cloudflare', purgedCount: 0, ok: true };
      }

      let purged = 0;
      for (let i = 0; i < uniqueUrls.length; i += CLOUDFLARE_BATCH_LIMIT) {
        const batch = uniqueUrls.slice(i, i + CLOUDFLARE_BATCH_LIMIT);
        const res = await fetchFn(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ files: batch }),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          return {
            provider: 'cloudflare',
            purgedCount: purged,
            ok: false,
            error: `Cloudflare purge failed (${res.status}): ${text.slice(0, 200)}`,
          };
        }
        purged += batch.length;
      }

      return { provider: 'cloudflare', purgedCount: purged, ok: true };
    },
  };
}
