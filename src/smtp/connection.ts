import { isIP, connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';
import type { SmtpReply } from '../types/index.ts';
import { MailPeekError } from '../utils/errors.ts';
import { parseLine, toReply } from './parser.ts';

const MAX_BUFFER = 16 * 1024;
const MAX_LINES = 100;
/** How long QUIT waits for the server's 221, and then for the connection to close. */
const QUIT_TIMEOUT = 2000;

export interface Connection {
  read(): Promise<SmtpReply>;
  send(line: string): Promise<SmtpReply>;
  /** Upgrades to TLS (RFC 3207). Certificates are not verified: the goal is privacy from passive observers. */
  startTls(servername: string): Promise<void>;
  /** Sends QUIT, waits briefly for the reply, then closes. Resolves once the socket is closed; never rejects. */
  quit(): Promise<void>;
  /** Closes at once, without QUIT. */
  destroy(): void;
}

/** Connects to an already validated IP address. Rejects on timeout, error or abort. */
export function connect(address: string, port: number, ms: number, signal?: AbortSignal): Promise<Connection> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const socket = netConnect({ host: address, port });
    const fail = (e: unknown): void => {
      cleanup();
      socket.destroy();
      reject(e);
    };
    const onAbort = (): void => fail(signal?.reason);
    const timer = setTimeout(
      () => fail(new MailPeekError('CONNECTION_TIMEOUT', `Connecting to ${address}:${port} timed out after ${ms}ms`)),
      ms,
    );
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      socket.removeListener('error', fail);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    socket.once('error', fail);
    socket.once('connect', () => {
      cleanup();
      resolve(wrap(socket, ms, signal));
    });
  });
}

function wrap(raw: Socket, ms: number, signal?: AbortSignal): Connection {
  let socket: Socket | TLSSocket = raw;
  const lines: string[] = [];
  let buffer = '';
  let failure: unknown = null;
  let wake: (() => void) | null = null;

  const notify = (): void => {
    const w = wake;
    wake = null;
    w?.();
  };
  const fail = (e: unknown): void => {
    failure ??= e;
    notify();
  };
  const onData = (chunk: string): void => {
    buffer += chunk;
    let i: number;
    while ((i = buffer.indexOf('\n')) !== -1) {
      lines.push(buffer.slice(0, i).replace(/\r$/, ''));
      buffer = buffer.slice(i + 1);
    }
    if (buffer.length > MAX_BUFFER || lines.length > MAX_LINES) {
      fail(new MailPeekError('SMTP_ERROR', 'Server reply too long'));
      socket.destroy();
    } else notify();
  };
  const onError = (e: Error): void => fail(e);
  const onClose = (): void => fail(new MailPeekError('SMTP_ERROR', 'Connection closed by server'));
  const onAbort = (): void => {
    fail(signal?.reason);
    socket.destroy();
  };
  const attach = (s: Socket): void => {
    s.setEncoding('utf8');
    s.on('data', onData).on('error', onError).on('close', onClose);
  };
  attach(raw);
  signal?.addEventListener('abort', onAbort, { once: true });
  raw.once('close', () => signal?.removeEventListener('abort', onAbort));

  const nextLine = async (timeout: number): Promise<string> => {
    while (!lines.length) {
      if (failure) throw failure;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          wake = null;
          reject(new MailPeekError('SMTP_TIMEOUT', `No SMTP reply within ${timeout}ms`));
        }, timeout);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    return lines.shift() as string;
  };

  const read = async (timeout = ms): Promise<SmtpReply> => {
    const texts: string[] = [];
    for (;;) {
      const line = await nextLine(timeout);
      const parsed = parseLine(line);
      if (!parsed) throw new MailPeekError('SMTP_ERROR', `Malformed SMTP reply: ${line.slice(0, 80)}`);
      texts.push(parsed.text);
      if (!parsed.more) return toReply(parsed.code, texts);
    }
  };

  const send = (line: string, timeout = ms): Promise<SmtpReply> => {
    socket.write(`${line}\r\n`);
    return read(timeout);
  };

  return {
    read: () => read(),
    send: (line) => send(line),
    async startTls(servername) {
      // Anything received before the handshake is discarded (RFC 3207 §4.2): it could be injected.
      lines.length = 0;
      buffer = '';
      // The raw socket keeps its error/close listeners; only its (now encrypted) data is ignored.
      raw.removeListener('data', onData);
      const secure = tlsConnect({ socket: raw, servername: isIP(servername) ? undefined : servername, rejectUnauthorized: false });
      socket = secure;
      await new Promise<void>((resolve, reject) => {
        const done = (err?: unknown): void => {
          clearTimeout(timer);
          secure.removeListener('secureConnect', ok).removeListener('error', done).removeListener('close', closed);
          if (!err) {
            attach(secure); // before resolving, so no error event goes unhandled
            return resolve();
          }
          secure.destroy();
          if (signal?.aborted) return reject(signal.reason);
          reject(err instanceof MailPeekError ? err : new MailPeekError('TLS_ERROR', `TLS handshake failed: ${(err as Error).message}`));
        };
        const ok = (): void => done();
        const closed = (): void => done(new MailPeekError('TLS_ERROR', 'Connection closed during the TLS handshake'));
        const timer = setTimeout(() => done(new MailPeekError('TLS_ERROR', `TLS handshake timed out after ${ms}ms`)), ms);
        secure.once('secureConnect', ok).once('error', done).once('close', closed);
      });
    },
    async quit() {
      const wait = Math.min(ms, QUIT_TIMEOUT);
      if (!socket.destroyed) {
        try {
          await send('QUIT', wait); // RFC 5321 §4.1.1.10: the server answers 221, then closes
        } catch {
          // No reply or already gone: close anyway.
        }
      }
      if (socket.closed) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          socket.destroy();
          resolve();
        }, wait);
        timer.unref();
        socket.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
        if (!socket.destroyed) socket.end();
      });
    },
    destroy() {
      socket.destroy();
    },
  };
}
