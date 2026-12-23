// A mailpeek `resolver` backed by DNS-over-HTTPS (JSON API), so the demos can run real DNS
// lookups from the browser. Answers are mapped to the error codes Node's resolver uses, so
// mailpeek classifies them exactly as it does in Node: ENOTFOUND = NXDOMAIN, ENODATA = NODATA,
// ESERVFAIL / EREFUSED / ETIMEOUT = inconclusive.

import type { DnsResolver, MxRecord } from '../../../src/types/index.ts';

export type DohProvider = 'cloudflare' | 'google';

export const DOH_PROVIDERS: Record<DohProvider, { label: string; url: string; privacy: string }> = {
  cloudflare: {
    label: 'Cloudflare (1.1.1.1)',
    url: 'https://cloudflare-dns.com/dns-query',
    privacy: 'https://developers.cloudflare.com/1.1.1.1/privacy/public-dns-resolver/',
  },
  google: {
    label: 'Google Public DNS',
    url: 'https://dns.google/resolve',
    privacy: 'https://developers.google.com/speed/public-dns/privacy',
  },
};

const TYPE = { A: 1, CNAME: 5, MX: 15, AAAA: 28 } as const;

/** DNS RCODEs that DoH JSON reports in `Status`. */
const RCODE_ERRORS: Record<number, string> = { 2: 'ESERVFAIL', 3: 'ENOTFOUND', 5: 'EREFUSED' };

interface DohAnswer {
  type: number;
  TTL: number;
  data: string;
}

/** Validates the untrusted JSON body: only what the resolver reads, with the expected types. */
function parseBody(body: unknown): { status: number; answers: DohAnswer[] } {
  if (typeof body !== 'object' || body === null) throw dnsError('EBADRESP', 'DoH response is not an object');
  const { Status, Answer } = body as { Status?: unknown; Answer?: unknown };
  if (typeof Status !== 'number') throw dnsError('EBADRESP', 'DoH response has no Status');
  const answers: DohAnswer[] = [];
  if (Array.isArray(Answer)) {
    for (const a of Answer as unknown[]) {
      const { type, TTL, data } = (a ?? {}) as Record<string, unknown>;
      if (typeof type === 'number' && typeof TTL === 'number' && typeof data === 'string') answers.push({ type, TTL, data });
    }
  }
  return { status: Status, answers };
}

function dnsError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

export interface DohResolverOptions {
  provider?: DohProvider;
  /** Per-request timeout in ms. mailpeek's own `dnsTimeout` also applies. */
  timeout?: number;
  /** Called once per HTTP request, for the demos' query counters. */
  onQuery?: (name: string, type: keyof typeof TYPE) => void;
}

export function dohResolver(options: DohResolverOptions = {}): DnsResolver {
  const endpoint = DOH_PROVIDERS[options.provider ?? 'cloudflare'].url;
  const timeout = options.timeout ?? 5000;

  async function query(name: string, type: 'A' | 'AAAA' | 'MX'): Promise<DohAnswer[]> {
    options.onQuery?.(name, type);
    const url = `${endpoint}?name=${encodeURIComponent(name)}&type=${type}`;
    let response: Response;
    try {
      response = await fetch(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
      throw dnsError(timedOut ? 'ETIMEOUT' : 'ECONNREFUSED', `DoH request for ${name} failed: ${(e as Error).message}`);
    }
    if (!response.ok) throw dnsError('ESERVFAIL', `DoH server answered HTTP ${response.status}`);
    const { status, answers } = parseBody(await response.json());
    const rcodeError = RCODE_ERRORS[status];
    if (rcodeError) throw dnsError(rcodeError, `${type} ${name}: ${rcodeError}`);
    if (status !== 0) throw dnsError('EBADRESP', `${type} ${name}: DNS status ${status}`);
    // CNAMEs are followed by the server; keep only records of the requested type.
    const records = answers.filter((a) => a.type === TYPE[type]);
    if (!records.length) throw dnsError('ENODATA', `${type} ${name}: no records`);
    return records;
  }

  const addresses = async (name: string, type: 'A' | 'AAAA') =>
    (await query(name, type)).map((a) => ({ address: a.data, ttl: a.TTL }));

  return {
    async resolveMx(name): Promise<MxRecord[]> {
      return (await query(name, 'MX')).map((a) => {
        const [priority = '', exchange = ''] = a.data.trim().split(/\s+/);
        return { priority: Number(priority), exchange: exchange.replace(/\.$/, '') };
      });
    },
    resolve4: (name) => addresses(name, 'A'),
    resolve6: (name) => addresses(name, 'AAAA'),
  };
}
