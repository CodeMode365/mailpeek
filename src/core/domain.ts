import type { CheckError, Config, DomainResult } from '../types/index.ts';
import { lookupMx, query, type Outcome } from './mx.ts';

const kind = (o: Outcome<unknown>): string => (o.ok ? 'ok' : o.kind);

/** Looks up MX, A and AAAA records in parallel and decides whether the domain can receive mail. */
export async function checkDomain(domain: string, cfg: Config): Promise<DomainResult> {
  const [mx, a, aaaa] = await Promise.all([
    lookupMx(domain, cfg),
    query(() => cfg.resolver.resolve4(domain), cfg.dnsTimeout),
    query(() => cfg.resolver.resolve6(domain), cfg.dnsTimeout),
  ]);
  const v4 = a.ok ? a.value : [];
  const v6 = aaaa.ok ? aaaa.value : [];
  const kinds = [kind(a), kind(aaaa)];

  // NODATA means the name exists without records of that type.
  const exists =
    mx.exists === true || kinds.includes('ok') || kinds.includes('nodata')
      ? true
      : mx.exists === false || kinds.includes('nxdomain')
        ? false
        : null;

  let hasMailServer: boolean | null = null;
  let implicitMx = false;
  let error: CheckError | undefined = mx.error;
  if (mx.nullMx || exists === false) {
    hasMailServer = false;
  } else if (mx.records.length) {
    hasMailServer = true;
  } else if (mx.exists === true) {
    // No MX records: RFC 5321 falls back to the domain's own address.
    if (v4.length || v6.length) {
      hasMailServer = true;
      implicitMx = true;
    } else {
      const failed = [a, aaaa].find((o) => !o.ok && o.kind === 'error');
      error = failed && !failed.ok && failed.kind === 'error' ? failed.error : undefined;
      hasMailServer = error ? null : false;
    }
  }

  return {
    domain,
    exists,
    mxRecords: mx.records.map((m) => m.exchange),
    hasMailServer,
    nullMx: mx.nullMx,
    implicitMx,
    a: v4,
    aaaa: v6,
    ...(error && hasMailServer === null && { error }),
  };
}
