import type { ErrorCode } from '../types/index.ts';
import { MailPeekError } from './errors.ts';

/** Rejects with a MailPeekError(code) if `promise` has not settled after `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, code: ErrorCode): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MailPeekError(code, `Timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
