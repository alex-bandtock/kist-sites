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

export interface KistSitesHandoffPayload {
  userId: string;
  email: string;
  spaceId: string;
  spaceSlug: string;
  role: string;
  iat: number;
  exp: number;
  jti: string;
}

/**
 * Signs a Kist CMS -> Kist Sites SSO handoff token.
 * Matches `cairn-cms/apps/api/src/auth/sites-handoff.ts` byte-for-byte:
 * `base64url(JSON(payload)).base64url(HMAC-SHA256(secretUtf8, encodedPayload))`
 */
export function signKistSitesHandoffToken(
  payload: KistSitesHandoffPayload,
  secret: string,
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies a Kist CMS -> Kist Sites SSO handoff token using raw UTF-8 HMAC-SHA256
 * and constant-time signature comparison.
 * Intentionally accepts any non-empty `role` string so the route handler can
 * distinguish invalid/expired tokens (401) from disallowed roles (403).
 */
export function verifyKistSitesHandoffToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): KistSitesHandoffPayload | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) return null;

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');

  const providedBuf = Buffer.from(providedSignature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const raw = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<KistSitesHandoffPayload>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.userId !== 'string' ||
      parsed.userId.trim().length === 0 ||
      typeof parsed.email !== 'string' ||
      parsed.email.trim().length === 0 ||
      typeof parsed.spaceId !== 'string' ||
      parsed.spaceId.trim().length === 0 ||
      typeof parsed.spaceSlug !== 'string' ||
      parsed.spaceSlug.trim().length === 0 ||
      typeof parsed.role !== 'string' ||
      parsed.role.trim().length === 0 ||
      typeof parsed.jti !== 'string' ||
      parsed.jti.trim().length === 0 ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }

    if (parsed.exp <= nowSeconds) {
      return null;
    }

    return {
      userId: parsed.userId,
      email: parsed.email,
      spaceId: parsed.spaceId,
      spaceSlug: parsed.spaceSlug,
      role: parsed.role,
      iat: parsed.iat,
      exp: parsed.exp,
      jti: parsed.jti,
    };
  } catch {
    return null;
  }
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Length-safe constant-time string comparison via SHA-256 digest comparison.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
