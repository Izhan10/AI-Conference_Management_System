export interface SafeErrorSummary {
  name: string;
  code?: string;
}

/**
 * Produces a log-safe summary of an error. Error messages and stack traces are
 * intentionally omitted because they can contain connection strings, query
 * values, tokens, or other untrusted input.
 */
export const summariseError = (error: unknown): SafeErrorSummary => {
  if (typeof error !== 'object' || error === null) {
    return { name: 'UnknownError' };
  }

  const candidate = error as { name?: unknown; code?: unknown };
  if (typeof candidate.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(candidate.name)) {
    return { name: 'UnknownError' };
  }
  const code =
    typeof candidate.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(candidate.code)
      ? candidate.code
      : undefined;
  return code ? { name: candidate.name, code } : { name: candidate.name };
};
