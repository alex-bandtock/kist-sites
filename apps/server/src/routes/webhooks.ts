import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import type { TtlLruCache } from '../cache/lru.js';
import type { CachePurger } from '../cache/purger.js';
import { verifyKistWebhookSignature, type SecretCipher } from '../crypto/secrets.js';
import type { ResolvedSiteRecord, SiteStore } from '../db/index.js';
import { planPurgeUrls, type KistWebhookPayload } from '../kist/urls.js';

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

async function readBodyWithLimit(req: Request, maxBytes: number): Promise<string | null> {
  const body = req.body;
  if (!body) {
    return '';
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(combined);
}

export function createWebhookRoutes(deps: {
  store: SiteStore;
  cipher: SecretCipher;
  purger: CachePurger;
  tenantCache: TtlLruCache<string, ResolvedSiteRecord | null>;
  subdomainSuffix: string;
}) {
  const router = new Hono();

  router.post('/_webhooks/kist', async (c) => {
    c.header('Cache-Control', 'no-store');

    const contentLength = Number.parseInt(c.req.header('content-length') ?? '0', 10);
    if (contentLength > MAX_WEBHOOK_BODY_BYTES) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const rawBody = await readBodyWithLimit(c.req.raw, MAX_WEBHOOK_BODY_BYTES);
    if (rawBody === null) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    let payload: KistWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as KistWebhookPayload;
    } catch {
      return c.json({ error: 'Invalid JSON payload' }, 400);
    }

    const spaceSlug = payload?.space?.slug;
    if (typeof spaceSlug !== 'string' || !spaceSlug.trim()) {
      return c.json({ error: 'Missing space.slug' }, 400);
    }

    const record = await deps.store.findBySpaceSlug(spaceSlug.trim());
    if (!record) {
      return c.json({ error: 'Unknown site space' }, 404);
    }

    const signingSecret = deps.cipher.decrypt(record.site.kistWebhookSecretEnc);
    const timestampHeader = c.req.header('x-kist-timestamp');
    const verification = verifyKistWebhookSignature({
      signingSecret,
      timestampHeader,
      signatureHeader: c.req.header('x-kist-signature-256'),
      rawBody,
    });

    if (!verification.ok) {
      return c.json({ error: verification.reason ?? 'Unauthorized webhook' }, 401);
    }

    const signedDigestId = `sig:${createHash('sha256')
      .update(`${(timestampHeader ?? '').trim()}.${rawBody}`, 'utf8')
      .digest('hex')}`;
    const deliveryId = c.req.header('x-kist-delivery') || payload.id || signedDigestId;
    const event = c.req.header('x-kist-event') || payload.event || 'unknown';

    const urls = planPurgeUrls({
      record,
      subdomainSuffix: deps.subdomainSuffix,
      payload,
    });

    // Deduplicate on signed payload digest so mutating unsigned X-Kist-Delivery cannot replay a webhook
    const recordedSigned = await deps.store.recordWebhookDelivery({
      deliveryId: signedDigestId,
      siteId: record.site.id,
      event,
      purgedUrls: urls,
    });
    if (recordedSigned === 'duplicate') {
      return c.json({ status: 'duplicate', deliveryId }, 200);
    }

    if (deliveryId !== signedDigestId) {
      const recordedHeader = await deps.store.recordWebhookDelivery({
        deliveryId,
        siteId: record.site.id,
        event,
        purgedUrls: urls,
      });
      if (recordedHeader === 'duplicate') {
        return c.json({ status: 'duplicate', deliveryId }, 200);
      }
    }

    // Evict in-process tenant metadata cache for all hosts belonging to this site
    deps.tenantCache.delete(`${record.site.subdomain}.${deps.subdomainSuffix}`);
    for (const d of record.customDomains) {
      deps.tenantCache.delete(d.hostname);
    }

    const purgeResult = await deps.purger.purgeUrls(urls);

    return c.json(
      {
        status: purgeResult.ok ? 'purged' : 'purge_failed',
        deliveryId,
        event,
        purgedCount: purgeResult.purgedCount,
        provider: purgeResult.provider,
        ...(purgeResult.error ? { error: purgeResult.error } : {}),
      },
      purgeResult.ok ? 200 : 502,
    );
  });

  return router;
}
