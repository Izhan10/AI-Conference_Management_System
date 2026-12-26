import { randomInt } from 'node:crypto';
import { hmacHex } from './crypto.js';

export const EMAIL_OTP_TTL_MINUTES = 10;
export const EMAIL_OTP_RESEND_COOLDOWN_SECONDS = 60;
export const EMAIL_OTP_MAX_ATTEMPTS = 5;
export const EMAIL_OTP_PATTERN = /^\d{6}$/;

/**
 * Generates a cryptographically random six-digit code, including leading
 * zeroes. Math.random must never be used for verification codes.
 */
export const generateEmailOtp = (): string =>
  randomInt(0, 1_000_000).toString().padStart(6, '0');

/**
 * Keyed hash for a verification code. Using AUTH_SECRET as the HMAC key means
 * a database leak alone cannot brute-force the small six-digit code space.
 */
export const hashEmailOtp = (authSecret: string, userId: string, code: string): string =>
  hmacHex(authSecret, `aicms-email-otp-v1:${userId}:${code}`);
