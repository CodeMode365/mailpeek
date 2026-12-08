import { randomBytes } from 'node:crypto';
import { mailboxResult as result } from '../core/result.ts';
import { TtlCache } from '../dns/cache.ts';
import { resolveHost } from '../dns/mx.ts';
import type { CheckError, Config, MailboxReason, MailboxResult, SmtpReply, Status } from '../types/index.ts';
import { KeyedLimiter } from '../utils/concurrency.ts';
import { NET_CODES, toCheckError } from '../utils/errors.ts';
import { connect, type Connection } from './connection.ts';
import { capabilities, classifyRcpt, refusalReason } from './parser.ts';

/** Most MX hosts contacted per check: the next host is tried only when a connection fails. */
const MAX_ATTEMPTS = 2;
/** How long a domain's catch-all status is reused, so it is probed at most once per period. */
const CATCH_ALL_TTL = 30 * 60_000;
/** How long an inconclusive probe (deferred, policy reply) holds off the next probe of that domain. */
const CATCH_ALL_RETRY_TTL = 5 * 60_000;
/** How long a host that refused a session (421, blocked banner, rejected sender) is left alone. */
const BACKOFF_TTL = 10 * 60_000;

const STATUS: Partial<Record<MailboxReason, Status>> = {
  accepted: 'valid',
  mailbox_full: 'risky',
  mailbox_not_found: 'invalid',
};

/** Per-instance politeness state. Keyed by domain or host, never by address. */
export interface SmtpState {
  /** true: catch-all, false: rejects unknown recipients, null: probe was inconclusive. */
  catchAll: TtlCache<boolean | null>;
  backoff: TtlCache<MailboxResult>;
  limiter: KeyedLimiter;
  clear(): void;
}

export function createSmtpState(cfg: Config): SmtpState {
  const catchAll = new TtlCache<boolean | null>(cfg.cacheSize);
  const backoff = new TtlCache<MailboxResult>(cfg.cacheSize);
  return {
    catchAll,
    backoff,
    limiter: new KeyedLimiter(cfg.maxSmtpConnectionsPerHost),
    clear() {
      catchAll.clear();
      backoff.clear();
    },
  };
}

async function session(
  conn: Connection,
  host: string,
  email: string,
  domain: string,
  cfg: Config,
  state: SmtpState,
  signal?: AbortSignal,
): Promise<MailboxResult> {
  let closed = false;
  // The server refused the session itself, not the recipient: leave the host alone for a while.
  // On 421 the server is closing the channel, so disconnect without QUIT (RFC 5321 §3.8).
  const refuse = (reply: SmtpReply): MailboxResult => {
    const refusal = result('unknown', 'none', refusalReason(reply), { host, reply });
    state.backoff.set(host, refusal, BACKOFF_TTL);
    if (reply.code === 421) {
      closed = true;
      conn.destroy();
    }
    return refusal;
  };
  const hello = async (): Promise<SmtpReply> => {
    const reply = await conn.send(`EHLO ${cfg.heloName}`);
    return reply.code >= 500 ? conn.send(`HELO ${cfg.heloName}`) : reply;
  };

  try {
    let reply = await conn.read();
    if (reply.code !== 220) return refuse(reply);
    reply = await hello();
    if (reply.code !== 250) return refuse(reply);
    if (cfg.starttls && capabilities(reply).has('STARTTLS')) {
      const tls = await conn.send('STARTTLS');
      if (tls.code === 421) return refuse(tls);
      if (tls.code === 220) {
        await conn.startTls(host);
        reply = await hello(); // RFC 3207: forget everything learned before TLS
        if (reply.code !== 250) return refuse(reply);
      }
      // Any other reply (e.g. 454 TLS not available): carry on in plain text, as RFC 3207 allows.
    }
    reply = await conn.send(`MAIL FROM:<${cfg.mailFrom}>`);
    if (reply.code !== 250) return refuse(reply);

    const rcpt = await conn.send(`RCPT TO:<${email}>`);
    if (rcpt.code === 421) return refuse(rcpt);
    const verdict = classifyRcpt(rcpt);
    if (verdict.reason === 'blocked') return refuse(rcpt);
    if (verdict.reason !== 'accepted') {
      return result(STATUS[verdict.reason] ?? 'unknown', verdict.confidence, verdict.reason, { host, reply: rcpt });
    }

    // Accepted. Only a server that rejects unknown recipients makes that acceptance meaningful.
    if (!cfg.detectCatchAll) return result('risky', 'low', 'catch_all_unknown', { host, reply: rcpt });
    let catchAll = state.catchAll.get(domain);
    if (catchAll === undefined) {
      const probe = await conn.send(`RCPT TO:<${randomBytes(8).toString('hex')}@${domain}>`);
      if (probe.code === 421) refuse(probe);
      const p = classifyRcpt(probe).reason;
      catchAll = p === 'accepted' ? true : p === 'mailbox_not_found' ? false : null;
      state.catchAll.set(domain, catchAll, catchAll === null ? CATCH_ALL_RETRY_TTL : CATCH_ALL_TTL);
    }
    if (catchAll === false) return result('valid', 'medium', 'accepted', { host, reply: rcpt, catchAll: false });
    if (catchAll) return result('risky', 'low', 'catch_all', { host, reply: rcpt, catchAll: true });
    return result('risky', 'low', 'catch_all_unknown', { host, reply: rcpt });
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    const error = toCheckError(e, 'SMTP_ERROR');
    return result('unknown', 'none', error.code === 'SMTP_TIMEOUT' ? 'timeout' : 'smtp_error', { host, error });
  } finally {
    // The per-host slot is held until the connection is closed, so the limit counts real sockets.
    if (signal?.aborted) conn.destroy();
    else if (!closed) await conn.quit();
  }
}

/**
 * Asks the domain's mail servers whether they accept `email` as a recipient.
 * Stops at RCPT TO: never sends DATA, so no message is ever delivered. Connects only to
 * validated host names whose resolved address passes the network policy, at most
 * `maxSmtpConnectionsPerHost` at a time per host, and skips hosts that recently refused us.
 */
export async function verifyMailbox(
  email: string,
  domain: string,
  hosts: readonly string[],
  cfg: Config,
  state: SmtpState,
  signal?: AbortSignal,
): Promise<MailboxResult> {
  let last: MailboxResult | null = null;
  let dnsError: CheckError | undefined;
  let attempts = 0;
  for (const host of hosts) {
    if (attempts === MAX_ATTEMPTS) break;
    const refused = state.backoff.get(host);
    if (refused) {
      return {
        ...refused,
        error: { code: 'SMTP_SKIPPED', message: `Not contacting ${host}: it refused a session in the last ${BACKOFF_TTL / 60_000} minutes` },
      };
    }
    const { addresses, error } = await resolveHost(host, cfg);
    if (!addresses.length) {
      dnsError ??= error;
      continue;
    }
    const address = addresses.find(cfg.isAllowed);
    if (!address) {
      last = result('unknown', 'none', 'address_not_allowed', {
        error: { code: 'ADDRESS_NOT_ALLOWED', message: `${host} resolves only to private, reserved or blocked addresses` },
      });
      continue;
    }
    attempts++;
    const outcome = await state.limiter.run(
      host,
      async () => {
        let conn: Connection;
        try {
          conn = await connect(address, cfg.smtpPort, cfg.timeout, signal);
        } catch (e) {
          if (signal?.aborted) throw signal.reason;
          const err = toCheckError(e, 'CONNECTION_ERROR', NET_CODES);
          const reason = err.code === 'CONNECTION_TIMEOUT' ? 'timeout' : 'connection_failed';
          return { done: false, result: result('unknown', 'none', reason, { error: err }) };
        }
        return { done: true, result: await session(conn, host, email, domain, cfg, state, signal) };
      },
      signal,
    );
    if (outcome.done) return outcome.result;
    last = outcome.result;
  }
  if (last) return last;
  return dnsError ? result('unknown', 'none', 'dns_error', { error: dnsError }) : result('invalid', 'medium', 'no_mail_server');
}
