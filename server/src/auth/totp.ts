import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

export const base32Encode = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
};

export const base32Decode = (input: string): Buffer => {
  const normalized = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error('Invalid base32 character');
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

const generateHotp = (secret: Buffer, counter: number): string => {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(counterBuffer).digest();
  const offset = (digest[digest.length - 1] as number) & 0x0f;
  const binary =
    ((digest[offset] as number) & 0x7f) << 24 |
    ((digest[offset + 1] as number) & 0xff) << 16 |
    ((digest[offset + 2] as number) & 0xff) << 8 |
    ((digest[offset + 3] as number) & 0xff);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
};

export const currentTotpStep = (nowMs = Date.now()): number =>
  Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);

export const generateTotpCode = (base32Secret: string, nowMs = Date.now()): string =>
  generateHotp(base32Decode(base32Secret), currentTotpStep(nowMs));

/**
 * Verifies a 6-digit TOTP code with +/- one 30-second step of clock drift.
 * Returns the matched time step so callers can reject replayed codes.
 */
export const verifyTotpCode = (
  base32Secret: string,
  code: string,
  nowMs = Date.now(),
  window = 1
): number | null => {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(base32Secret);
  const step = currentTotpStep(nowMs);
  const submitted = Buffer.from(code, 'utf8');

  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = generateHotp(secret, step + offset);
    const candidateBuffer = Buffer.from(candidate, 'utf8');
    if (candidateBuffer.length === submitted.length && timingSafeEqual(candidateBuffer, submitted)) {
      return step + offset;
    }
  }
  return null;
};

export const buildOtpAuthUri = (accountEmail: string, secret: string, issuer = 'AICMS'): string => {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
};

export const normalizeRecoveryCode = (code: string): string =>
  code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Generates high-entropy recovery codes (80 bits) grouped for readability.
 */
export const generateRecoveryCodes = (count = 10): string[] => {
  const codes: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const raw = base32Encode(randomBytes(10));
    codes.push(raw.match(/.{1,4}/g)?.join('-') ?? raw);
  }
  return codes;
};
