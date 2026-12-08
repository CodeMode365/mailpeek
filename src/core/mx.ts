import { connect } from 'node:net';
import type { CheckError, Config, DomainResult, MxResult, ServerResult } from '../types/index.ts';
import { DNS_CODES, NET_CODES, toCheckError } from '../utils/errors.ts';
import { mailHosts } from '../utils/normalize.ts';
import { withTimeout } from '../utils/timeout.ts';

const MAX_HOSTS = 3;

export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'nxdomain' | 'nodata' }
  | { ok: false; kind: 'error'; error: CheckError };

/** Runs one DNS query and sorts the outcome into answer / NXDOMAIN / NODATA / failure. */
export async function query<T>(run: () => Promise<T>, ms: number): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await withTimeout(Promise.resolve().then(run), ms, 'DNS_TIMEOUT') };
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    if (code === 'ENOTFOUND') return { ok: false, kind: 'nxdomain' };
    if (code === 'ENODATA') return { ok: false, kind: 'nodata' };
    return { ok: false, kind: 'error', error: toCheckError(e, 'DNS_ERROR', DNS_CODES) };
  }
}

export async function lookupMx(domain: string, cfg: Config): Promise<MxResult> {
  const r = await query(() => cfg.resolver.resolveMx(domain), cfg.dnsTimeout);
  if (!r.ok) {
    const exists = r.kind === 'nxdomain' ? false : r.kind === 'nodata' ? true : null;
    return { domain, exists, records: [], nullMx: false, ...(r.kind === 'error' && { error: r.error }) };
  }
  const all = r.value
    .map((m) => ({ exchange: m.exchange.toLowerCase().replace(/\.$/, ''), priority: m.priority }))
    .sort((a, b) => a.priority - b.priority);
  const records = all.filter((m) => m.exchange);
  return { domain, exists: true, records, nullMx: all.length > 0 && records.length === 0 };
}

/** A and AAAA addresses of a host, IPv4 first. */
export async function resolveHost(host: string, cfg: Config): Promise<{ addresses: string[]; error?: CheckError }> {
  const answers = await Promise.all([
    query(() => cfg.resolver.resolve4(host), cfg.dnsTimeout),
    query(() => cfg.resolver.resolve6(host), cfg.dnsTimeout),
  ]);
  const addresses = answers.flatMap((o) => (o.ok ? o.value : []));
  const failed = answers.find((o) => !o.ok && o.kind === 'error');
  return failed && !failed.ok && failed.kind === 'error' && !addresses.length
    ? { addresses, error: failed.error }
    : { addresses };
}

/** Opens and closes a TCP connection. Resolves to null on success, never rejects. */
export function tcpProbe(host: string, port: number, ms: number): Promise<CheckError | null> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (err: CheckError | null): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(err);
    };
    const timer = setTimeout(
      () => done({ code: 'CONNECTION_TIMEOUT', message: `Connecting to ${host}:${port} timed out after ${ms}ms` }),
      ms,
    );
    socket.once('connect', () => done(null));
    socket.once('error', (e) => done(toCheckError(e, 'CONNECTION_ERROR', NET_CODES)));
  });
}

/** Resolves the domain's mail hosts and, if `tcp`, tries to connect to them. */
export async function checkServer(d: DomainResult, cfg: Config, tcp: boolean): Promise<ServerResult> {
  const hosts = mailHosts(d);
  const out: ServerResult = { hosts, host: null, address: null, resolvable: null, reachable: null };
  if (d.hasMailServer === null) return d.error ? { ...out, error: d.error } : out;
  if (!d.hasMailServer) return { ...out, resolvable: false, reachable: false };

  let error: CheckError | undefined;
  let dnsFailed = false;
  let attempts = 0;
  for (const host of hosts) {
    if (attempts === MAX_HOSTS) break;
    const r = await resolveHost(host, cfg);
    const address = r.addresses[0];
    if (!address) {
      if (r.error) [dnsFailed, error] = [true, r.error];
      continue;
    }
    if (!out.resolvable) Object.assign(out, { resolvable: true, host, address });
    if (!tcp) return out;
    attempts++;
    const failure = await tcpProbe(address, cfg.smtpPort, cfg.timeout);
    if (!failure) return { ...out, host, address, reachable: true };
    out.reachable = false;
    error = failure;
  }
  if (!out.resolvable && !dnsFailed) Object.assign(out, { resolvable: false, reachable: false });
  return error ? { ...out, error } : out;
}
