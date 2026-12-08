import type { CheckError, ErrorCode } from '../types/index.ts';

/** Error with a stable `code`. Providers may throw it to report a structured failure. */
export class MailPeekError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'MailPeekError';
    this.code = code;
  }
}

/** Socket error codes. */
export const NET_CODES: Record<string, ErrorCode> = {
  ECONNREFUSED: 'CONNECTION_REFUSED',
  ETIMEDOUT: 'CONNECTION_TIMEOUT',
};

/** c-ares error codes. */
export const DNS_CODES: Record<string, ErrorCode> = {
  ETIMEOUT: 'DNS_TIMEOUT',
  ESERVFAIL: 'DNS_SERVFAIL',
  EREFUSED: 'DNS_REFUSED',
};

export function toCheckError(e: unknown, fallback: ErrorCode, codes?: Record<string, ErrorCode>): CheckError {
  const err = e as { code?: unknown; name?: unknown; message?: unknown } | null | undefined;
  const raw = typeof err?.code === 'string' ? err.code : '';
  const code: ErrorCode =
    e instanceof MailPeekError
      ? e.code
      : (codes?.[raw] ?? (err?.name === 'TimeoutError' ? 'TIMEOUT' : fallback));
  const message = typeof err?.message === 'string' && err.message ? err.message : String(e);
  return { code, message };
}
