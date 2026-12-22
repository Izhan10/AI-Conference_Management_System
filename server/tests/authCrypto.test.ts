import { describe, expect, it } from 'vitest';
import {
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../src/auth/crypto.js';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotpCode,
} from '../src/auth/totp.js';
import { sanitizeUserAgent } from '../src/auth/audit.js';

describe('authentication cryptography', () => {
  it('hashes passwords with Argon2id and verifies them', async () => {
    const password = 'Correct-Horse-Battery-9';
    const hash = await hashPassword(password);

    expect(hash).toMatch(/^\$argon2id\$v=19\$/);
    expect(hash).not.toContain(password);
    expect(await verifyPassword(hash, password)).toBe(true);
    expect(await verifyPassword(hash, 'wrong-password')).toBe(false);
    expect(await verifyPassword('not-a-valid-hash', password)).toBe(false);

    const secondHash = await hashPassword(password);
    expect(secondHash).not.toBe(hash);
  });

  it('produces unique opaque tokens with high entropy', () => {
    const tokens = new Set(Array.from({ length: 20 }, () => generateOpaqueToken(32)));
    expect(tokens.size).toBe(20);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(sha256Hex('abc')).toHaveLength(64);
  });

  it('encrypts TOTP secrets with authenticated encryption', () => {
    const key = Buffer.alloc(32, 7);
    const otherKey = Buffer.alloc(32, 8);
    const secret = generateTotpSecret();
    const encrypted = encryptTwoFactorSecret(key, secret);

    expect(encrypted).toMatch(/^v1\./);
    expect(encrypted).not.toContain(secret);
    expect(decryptTwoFactorSecret(key, encrypted)).toBe(secret);
    expect(() => decryptTwoFactorSecret(otherKey, encrypted)).toThrow();

    const parts = encrypted.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]?.slice(0, -2)}AA`;
    expect(() => decryptTwoFactorSecret(key, tampered)).toThrow();
    expect(() => decryptTwoFactorSecret(key, 'not-encrypted')).toThrow();
  });

  it('round-trips base32 secrets', () => {
    const bytes = Buffer.from('12345678901234567890', 'utf8');
    expect(base32Encode(bytes)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').toString('utf8')).toBe(
      '12345678901234567890'
    );
    expect(() => base32Decode('INVALID!')).toThrow();

    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
  });

  it('matches the RFC 6238 SHA-1 test vector for six digits', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890', 'utf8'));
    // RFC 6238 uses 8 digits (94287082); the 6-digit companion code is 287082.
    expect(generateTotpCode(secret, 59_000)).toBe('287082');
    expect(generateTotpCode(secret, 1_111_111_109_000)).toBe('081804');
  });

  it('verifies TOTP codes within one time step and rejects older codes', () => {
    const secret = generateTotpSecret();
    const now = 59_000;
    const step = Math.floor(now / 30_000);
    const currentCode = generateTotpCode(secret, now);

    expect(verifyTotpCode(secret, currentCode, now)).toBe(step);
    expect(verifyTotpCode(secret, generateTotpCode(secret, now + 30_000), now)).toBe(step + 1);
    expect(verifyTotpCode(secret, generateTotpCode(secret, now - 30_000), now)).toBe(step - 1);
    expect(verifyTotpCode(secret, generateTotpCode(secret, now + 90_000), now)).toBeNull();
    expect(verifyTotpCode(secret, '12345', now)).toBeNull();
    expect(verifyTotpCode(secret, 'abcdef', now)).toBeNull();
  });

  it('builds an otpauth URI with the expected parameters', () => {
    const uri = buildOtpAuthUri('ayesha@example.test', 'JBSWY3DPEHPK3PXP');
    expect(uri).toMatch(/^otpauth:\/\/totp\/AICMS%3Aayesha%40example\.test\?/);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get('secret')).toBe('JBSWY3DPEHPK3PXP');
    expect(parsed.searchParams.get('issuer')).toBe('AICMS');
    expect(parsed.searchParams.get('algorithm')).toBe('SHA1');
    expect(parsed.searchParams.get('digits')).toBe('6');
    expect(parsed.searchParams.get('period')).toBe('30');
  });

  it('generates grouped, unique recovery codes', () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/);
      expect(normalizeRecoveryCode(code.toLowerCase())).toBe(code.replace(/-/g, ''));
    }
  });

  it('sanitizes untrusted user-agent strings for storage', () => {
    expect(sanitizeUserAgent(undefined)).toBeNull();
    expect(sanitizeUserAgent('   ')).toBeNull();
    expect(sanitizeUserAgent('Agent\u0000Bad\nValue')).toBe('Agent Bad Value');
    expect(sanitizeUserAgent('x'.repeat(600))).toHaveLength(512);
  });
});
