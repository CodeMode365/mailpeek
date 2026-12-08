import { randomBytes } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import type { CheckError, Config, Confidence, MailboxReason, MailboxResult, SmtpReply, Status } from '../types/index.ts';
import { MailPeekError, NET_CODES, toCheckError } from '../utils/errors.ts';
import { resolveHost } from './mx.ts';

const MAX_HOSTS = 2;
const MAX_BUFFER = 16 * 1024;
const MAX_LINES = 100;

// Enhanced status codes that describe the recipient address itself (RFC 3463).
const NOT_FOUND_CODES = new Set(['5.1.0', '5.1.1', '5.1.2', '5.1.3', '5.1.6', '5.1.10', '5.2.1']);
const GREYLISTED = /gr[ae]y-?list/i;
// Rejections about the client, not the recipient: these say nothing about the mailbox.
const BLOCKED =
  /spam|block|blacklist|denylist|reputation|policy|abuse|\brbl\b|spamhaus|banned|not allowed|access denied|relay|authenticat|\btls\b|\b(?:ehlo|helo)\b|\bptr\b|reverse dns|client host|your ip|sender/i;
const NOT_FOUND =
  /no such (?:user|mailbox|recipient|address)|user(?:name)? (?:unknown|not found)|unknown (?:user|recipient|mailbox|address)|invalid (?:recipient|mailbox|address|user)|(?:mailbox|recipient|address|user|account)\b[^.]{0,30}(?:does not exist|doesn't exist|not exist|not found|unavailable|disabled)|no mailbox/i;

interface Classified {
  reason: MailboxReason;
  confidence: Confidence;
}

function result(status: Status, confidence: Confidence, reason: MailboxReason, extra?: Partial<MailboxResult>): MailboxResult {
  return { status, confidence, reason, catchAll: null, host: null, reply: null, ...extra };
}

/** Sorts a RCPT TO reply into a mailbox verdict. Anything unclear is unknown. */
export function classifyRcpt({ code, enhancedCode: e, message }: SmtpReply): Classified {
  if (code === 250 || code === 251) return { reason: 'accepted', confidence: 'medium' };
  if (code === 552 || e === '5.2.2' || e === '4.2.2') return { reason: 'mailbox_full', confidence: 'low' };
  if (code >= 400 && code < 500) {
    return { reason: GREYLISTED.test(message) ? 'greylisted' : 'temporary_failure', confidence: 'none' };
  }
  if (code >= 500 && code < 600) {
    if (e && NOT_FOUND_CODES.has(e)) return { reason: 'mailbox_not_found', confidence: 'high' };
    if (e?.startsWith('5.7.') || BLOCKED.test(message)) return { reason: 'blocked', confidence: 'none' };
    if (NOT_FOUND.test(message)) return { reason: 'mailbox_not_found', confidence: 'medium' };
  }
  return { reason: 'smtp_error', confidence: 'none' };
}

const STATUS: Partial<Record<MailboxReason, Status>> = {
  accepted: 'valid',
  mailbox_full: 'risky',
  mailbox_not_found: 'invalid',
};

/** Reply to a step before RCPT (banner, EHLO, MAIL FROM) that refused the session. */
function refused(reply: SmtpReply, host: string): MailboxResult {
  const reason: MailboxReason =
    reply.code >= 400 && reply.code < 500
      ? GREYLISTED.test(reply.message)
        ? 'greylisted'
        : 'temporary_failure'
      : reply.code >= 500 && reply.code < 600
        ? 'blocked'
        : 'smtp_error';
  return result('unknown', 'none', reason, { host, reply });
}

interface Conn {
  read(): Promise<SmtpReply>;
  send(line: string): Promise<SmtpReply>;
  quit(): void;
}

function open(host: string, port: number, ms: number): Promise<Conn> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new MailPeekError('CONNECTION_TIMEOUT', `Connecting to ${host}:${port} timed out after ${ms}ms`));
    }, ms);
    socket.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(wrap(socket, ms));
    });
  });
}

function wrap(socket: Socket, ms: number): Conn {
  const lines: string[] = [];
  let buffer = '';
  let failure: Error | null = null;
  let wake: (() => void) | null = null;
  const notify = (): void => {
    const w = wake;
    wake = null;
    w?.();
  };

  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    let i: number;
    while ((i = buffer.indexOf('\n')) !== -1) {
      lines.push(buffer.slice(0, i).replace(/\r$/, ''));
      buffer = buffer.slice(i + 1);
    }
    if (buffer.length > MAX_BUFFER || lines.length > MAX_LINES) {
      failure = new MailPeekError('SMTP_ERROR', 'Server reply too long');
      socket.destroy();
    }
    notify();
  });
  socket.on('error', (e) => {
    failure ??= e;
    notify();
  });
  socket.on('close', () => {
    failure ??= new MailPeekError('SMTP_ERROR', 'Connection closed by server');
    notify();
  });

  const nextLine = async (): Promise<string> => {
    while (!lines.length) {
      if (failure) throw failure;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          wake = null;
          reject(new MailPeekError('SMTP_TIMEOUT', `No SMTP reply within ${ms}ms`));
        }, ms);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    return lines.shift() as string;
  };

  const read = async (): Promise<SmtpReply> => {
    const text: string[] = [];
    for (;;) {
      const line = await nextLine();
      const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!m) throw new MailPeekError('SMTP_ERROR', `Malformed SMTP reply: ${line.slice(0, 80)}`);
      text.push(m[3] as string);
      if (m[2] === '-') continue;
      const enhanced = /^([245]\.\d{1,3}\.\d{1,3})(?:\s|$)/.exec(text[0] as string);
      return { code: Number(m[1]), enhancedCode: enhanced?.[1] ?? null, message: text.join('\n').trim() };
    }
  };

  return {
    read,
    send(line) {
      socket.write(`${line}\r\n`);
      return read();
    },
    quit() {
      if (socket.destroyed) return;
      socket.end('QUIT\r\n');
      setTimeout(() => socket.destroy(), 1000).unref();
    },
  };
}

async function session(conn: Conn, host: string, email: string, domain: string, cfg: Config): Promise<MailboxResult> {
  try {
    let reply = await conn.read();
    if (reply.code !== 220) return refused(reply, host);
    reply = await conn.send(`EHLO ${cfg.heloName}`);
    if (reply.code !== 250) reply = await conn.send(`HELO ${cfg.heloName}`);
    if (reply.code !== 250) return refused(reply, host);
    reply = await conn.send(`MAIL FROM:<${cfg.mailFrom}>`);
    if (reply.code !== 250) return refused(reply, host);

    const rcpt = await conn.send(`RCPT TO:<${email}>`);
    const verdict = classifyRcpt(rcpt);
    const status = STATUS[verdict.reason] ?? 'unknown';
    if (verdict.reason !== 'accepted') return result(status, verdict.confidence, verdict.reason, { host, reply: rcpt });

    // Accepted. Probe a random address on the same domain to detect catch-all servers.
    const probe = classifyRcpt(await conn.send(`RCPT TO:<${randomBytes(8).toString('hex')}@${domain}>`));
    if (probe.reason === 'mailbox_not_found') {
      return result('valid', 'medium', 'accepted', { host, reply: rcpt, catchAll: false });
    }
    const catchAll = probe.reason === 'accepted';
    return result('risky', 'low', catchAll ? 'catch_all' : 'catch_all_unknown', {
      host,
      reply: rcpt,
      catchAll: catchAll || null,
    });
  } catch (e) {
    const error = toCheckError(e, 'SMTP_ERROR');
    return result('unknown', 'none', error.code === 'SMTP_TIMEOUT' ? 'timeout' : 'smtp_error', { host, error });
  } finally {
    conn.quit();
  }
}

/**
 * Asks the domain's mail servers whether they accept `email` as a recipient.
 * Stops at RCPT TO: never sends DATA, so no message is ever delivered.
 * Moves to the next MX host only when a connection fails.
 */
export async function verifyMailbox(email: string, domain: string, hosts: string[], cfg: Config): Promise<MailboxResult> {
  let last: MailboxResult | null = null;
  let dnsError: CheckError | undefined;
  let attempts = 0;
  for (const host of hosts) {
    if (attempts === MAX_HOSTS) break;
    const { addresses, error } = await resolveHost(host, cfg);
    const address = addresses[0];
    if (!address) {
      dnsError ??= error;
      continue;
    }
    attempts++;
    let conn: Conn;
    try {
      conn = await open(address, cfg.smtpPort, cfg.timeout);
    } catch (e) {
      const err = toCheckError(e, 'CONNECTION_ERROR', NET_CODES);
      last = result('unknown', 'none', err.code === 'CONNECTION_TIMEOUT' ? 'timeout' : 'connection_failed', { error: err });
      continue;
    }
    return session(conn, host, email, domain, cfg);
  }
  if (last) return last;
  return dnsError
    ? result('unknown', 'none', 'dns_error', { error: dnsError })
    : result('invalid', 'medium', 'no_mail_server');
}
