import crypto from 'node:crypto';

const CIPHER_VERSION = 'v1';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

export interface SecretCipher {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/**
 * AES-256-GCM envelope cipher for per-tenant Kist CMS API keys & webhook secrets.
 * Format: `v1:<iv_b64>:<tag_b64>:<ciphertext_b64>`
 */
export function createSecretCipher(kekHex: string): SecretCipher {
  const key = Buffer.from(kekHex, 'hex');
  if (key.length !== 32) {
    throw new Error('SITE_SECRETS_KEK must decode to exactly 32 bytes (256 bits)');
  }

  return {
    encrypt(plaintext: string): string {
      const iv = crypto.randomBytes(IV_LENGTH_BYTES);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      const encrypted = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final(),
      ]);
      const tag = cipher.getAuthTag();
      return [
        CIPHER_VERSION,
        iv.toString('base64'),
        tag.toString('base64'),
        encrypted.toString('base64'),
      ].join(':');
    },

    decrypt(payload: string): string {
      const parts = payload.split(':');
      if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
        throw new Error('Unsupported or malformed encrypted secret payload');
      }
      const [, ivB64, tagB64, dataB64] = parts;
      const iv = Buffer.from(ivB64, 'base64');
      const tag = Buffer.from(tagB64, 'base64');
      const data = Buffer.from(dataB64, 'base64');
      if (iv.length !== IV_LENGTH_BYTES || tag.length !== AUTH_TAG_LENGTH_BYTES) {
        throw new Error('Invalid AES-256-GCM IV or authentication tag length');
      }
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    },
  };
}

export interface PreviewTokenPayload {
  siteId: string;
  exp: number; // Unix epoch seconds
}

/**
 * Signs a short-lived HMAC-SHA256 preview token bound to a specific siteId.
 */
export function signPreviewToken(
  secretHex: string,
  siteId: string,
  ttlSeconds = 900,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const payload: PreviewTokenPayload = {
    siteId,
    exp: nowSeconds + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', Buffer.from(secretHex, 'hex'))
    .update(encoded, 'utf8')
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPreviewToken(
  secretHex: string,
  token: string,
  expectedSiteId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    return false;
  }
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);

  const expectedSig = crypto
    .createHmac('sha256', Buffer.from(secretHex, 'hex'))
    .update(encoded, 'utf8')
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<PreviewTokenPayload>;
    if (
      typeof parsed.siteId !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.siteId !== expectedSiteId
    ) {
      return false;
    }
    return parsed.exp > nowSeconds;
  } catch {
    return false;
  }
}

/**
 * Verifies Kist CMS webhook signature (`X-Kist-Signature-256` = `sha256=<hex>`).
 */
export function verifyKistWebhookSignature(params: {
  signingSecret: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string;
  nowSeconds?: number;
  maxSkewSeconds?: number;
}): { ok: boolean; reason?: string } {
  const {
    signingSecret,
    timestampHeader,
    signatureHeader,
    rawBody,
    nowSeconds = Math.floor(Date.now() / 1000),
    maxSkewSeconds = 300,
  } = params;

  if (!timestampHeader || !/^\d+$/.test(timestampHeader.trim())) {
    return { ok: false, reason: 'Missing or invalid X-Kist-Timestamp' };
  }
  const ts = Number.parseInt(timestampHeader.trim(), 10);
  if (Math.abs(nowSeconds - ts) > maxSkewSeconds) {
    return { ok: false, reason: 'Webhook timestamp outside replay window' };
  }

  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { ok: false, reason: 'Missing or invalid X-Kist-Signature-256' };
  }

  const expected = `sha256=${crypto
    .createHmac('sha256', signingSecret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex')}`;

  const providedBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, reason: 'Webhook HMAC signature mismatch' };
  }

  return { ok: true };
}
