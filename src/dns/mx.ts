import { connect } from 'node:net';
import { isValidHostname } from '../core/validate.ts';
import type { CheckError, Config, DomainResult, MxResult, ServerResult } from '../types/index.ts';
import { NET_CODES, toCheckError } from '../utils/errors.ts';

/** Most hosts a server check connects to. */
const MAX_ATTEMPTS = 3;
/** Most mail hosts considered per domain, however many MX records it publishes. */
const MAX_HOSTS = 10;

export async function lookupMx(domain: string, cfg: Config): Promise<MxResult> {
  const r = await cfg.dns.mx(domain);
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

/**
 * Hosts a sender would try: the MX hosts by priority, or the domain itself (implicit MX).
 * Names that are not valid hostnames (IP literals, `localhost`, junk) are skipped.
 */
export function mailHosts(d: Pick<DomainResult, 'domain' | 'mxRecords' | 'implicitMx'>): string[] {
  const hosts = d.implicitMx && d.domain ? [d.domain] : d.mxRecords;
  return [...new Set(hosts)].filter(isValidHostname).slice(0, MAX_HOSTS);
}

/** A and AAAA addresses of a host, IPv4 first. */
export async function resolveHost(host: string, cfg: Config): Promise<{ addresses: string[]; error?: CheckError }> {
  const answers = await Promise.all([cfg.dns.addresses(host, 4), cfg.dns.addresses(host, 6)]);
  const addresses = answers.flatMap((o) => (o.ok ? o.value : []));
  for (const o of answers) if (!o.ok && o.kind === 'error' && !addresses.length) return { addresses, error: o.error };
  return { addresses };
}

/** Opens and closes a TCP connection. Resolves to null on success, never rejects. */
export function tcpProbe(address: string, port: number, ms: number): Promise<CheckError | null> {
  return new Promise((resolve) => {
    const socket = connect({ host: address, port });
    const done = (err: CheckError | null): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(err);
    };
    const timer = setTimeout(
      () => done({ code: 'CONNECTION_TIMEOUT', message: `Connecting to ${address}:${port} timed out after ${ms}ms` }),
      ms,
    );
    socket.once('connect', () => done(null));
    socket.once('error', (e) => done(toCheckError(e, 'CONNECTION_ERROR', NET_CODES)));
  });
}

const notAllowed = (host: string): CheckError => ({
  code: 'ADDRESS_NOT_ALLOWED',
  message: `${host} resolves only to private, reserved or blocked addresses`,
});

/** Resolves the domain's mail hosts and, if `tcp`, connects to the first allowed address. */
export async function checkServer(d: DomainResult, cfg: Config, tcp: boolean): Promise<ServerResult> {
  const hosts = mailHosts(d);
  const out: ServerResult = { hosts, host: null, address: null, resolvable: null, reachable: null };
  if (d.hasMailServer === null) return d.error ? { ...out, error: d.error } : out;
  if (!d.hasMailServer) return { ...out, resolvable: false, reachable: false };

  let error: CheckError | undefined;
  let dnsFailed = false;
  let attempts = 0;
  for (const host of hosts) {
    if (attempts === MAX_ATTEMPTS) break;
    const r = await resolveHost(host, cfg);
    const allowed = r.addresses.find(cfg.isAllowed);
    const address = allowed ?? r.addresses[0];
    if (!address) {
      if (r.error) [dnsFailed, error] = [true, r.error];
      continue;
    }
    if (!out.resolvable) Object.assign(out, { resolvable: true, host, address });
    if (!tcp) return out;
    if (!allowed) {
      error = notAllowed(host);
      continue;
    }
    attempts++;
    const failure = await tcpProbe(allowed, cfg.smtpPort, cfg.timeout);
    if (!failure) return { ...out, host, address: allowed, reachable: true };
    out.reachable = false;
    error = failure;
  }
  if (!out.resolvable && !dnsFailed) Object.assign(out, { resolvable: false, reachable: false });
  return error ? { ...out, error } : out;
}
