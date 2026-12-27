import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createSecretCipher,
  signPreviewToken,
  verifyKistWebhookSignature,
  verifyPreviewToken,
} from '../src/crypto/secrets.js';

const TEST_KEK = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_PREVIEW_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('AES-256-GCM envelope secret cipher', () => {
  it('encrypts and decrypts Kist API keys with unique IVs', () => {
    const cipher = createSecretCipher(TEST_KEK);
    const plaintext = 'crn_live_example_secret_key_12345';
    const enc1 = cipher.encrypt(plaintext);
    const enc2 = cipher.encrypt(plaintext);

    expect(enc1).toMatch(/^v1:/);
    expect(enc1).not.toBe(enc2);
    expect(cipher.decrypt(enc1)).toBe(plaintext);
    expect(cipher.decrypt(enc2)).toBe(plaintext);
  });

  it('rejects tampered ciphertext or wrong KEK', () => {
    const cipher = createSecretCipher(TEST_KEK);
    const enc = cipher.encrypt('whsec_super_secret');
    const parts = enc.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');

    expect(() => cipher.decrypt(parts.join(':'))).toThrow();
    const otherCipher = createSecretCipher(TEST_PREVIEW_SECRET);
    expect(() => otherCipher.decrypt(enc)).toThrow();
  });
});

describe('Signed Live Preview tokens', () => {
  it('validates tokens bound to the matching siteId within TTL', () => {
    const now = 1_800_000_000;
    const token = signPreviewToken(TEST_PREVIEW_SECRET, 'site-123', 900, now);

    expect(verifyPreviewToken(TEST_PREVIEW_SECRET, token, 'site-123', now + 60)).toBe(true);
    expect(verifyPreviewToken(TEST_PREVIEW_SECRET, token, 'site-other', now + 60)).toBe(false);
    expect(verifyPreviewToken(TEST_PREVIEW_SECRET, token, 'site-123', now + 901)).toBe(false);
  });
});

describe('Kist CMS HMAC-SHA256 webhook verification', () => {
  it('accepts valid signatures and rejects tampered payloads or stale timestamps', () => {
    const secret = 'whsec_test_123';
    const ts = 1_800_000_000;
    const rawBody = JSON.stringify({ event: 'entry.published', space: { slug: 'forth-pantry' } });
    const sig = `sha256=${crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${rawBody}`, 'utf8')
      .digest('hex')}`;

    expect(
      verifyKistWebhookSignature({
        signingSecret: secret,
        timestampHeader: String(ts),
        signatureHeader: sig,
        rawBody,
        nowSeconds: ts + 30,
      }).ok,
    ).toBe(true);

    // Replay outside 5-minute window
    expect(
      verifyKistWebhookSignature({
        signingSecret: secret,
        timestampHeader: String(ts),
        signatureHeader: sig,
        rawBody,
        nowSeconds: ts + 400,
      }).ok,
    ).toBe(false);

    // Tampered body
    expect(
      verifyKistWebhookSignature({
        signingSecret: secret,
        timestampHeader: String(ts),
        signatureHeader: sig,
        rawBody: rawBody + ' ',
        nowSeconds: ts + 10,
      }).ok,
    ).toBe(false);
  });
});
