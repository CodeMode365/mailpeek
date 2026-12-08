import { createServer, type AddressInfo, type Socket } from 'node:net';
import type { DnsResolver, MxRecord } from '../src/index.ts';

/** A value, a c-ares error code to throw, or HANG to never answer. */
type Answer<T> = T | 'ENODATA' | 'ESERVFAIL' | 'EREFUSED' | 'ETIMEOUT' | 'HANG';

export interface ZoneEntry {
  mx?: Answer<MxRecord[]>;
  a?: Answer<string[]>;
  aaaa?: Answer<string[]>;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const dnsError = (code: string, name: string) => Object.assign(new Error(`${code} ${name}`), { code });

/** In-memory resolver. Names missing from the zone are NXDOMAIN; missing types are NODATA. */
export function mockResolver(zone: Record<string, ZoneEntry>, opts: { delay?: number } = {}) {
  const queries: string[] = [];
  let active = 0;
  let maxActive = 0;
  const answer = async <T>(name: string, type: keyof ZoneEntry): Promise<T> => {
    queries.push(`${type}:${name}`);
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      if (opts.delay) await sleep(opts.delay);
      const entry = zone[name];
      if (!entry) throw dnsError('ENOTFOUND', name);
      const v = entry[type];
      if (v === undefined) throw dnsError('ENODATA', name);
      if (v === 'HANG') return await new Promise<never>(() => {});
      if (typeof v === 'string') throw dnsError(v, name);
      return v as T;
    } finally {
      active--;
    }
  };
  const resolver: DnsResolver = {
    resolveMx: (n) => answer(n, 'mx'),
    resolve4: (n) => answer(n, 'a'),
    resolve6: (n) => answer(n, 'aaaa'),
  };
  return { resolver, queries, maxActive: () => maxActive };
}

export interface SmtpScript {
  banner?: string;
  ehlo?: string;
  mail?: string;
  rcpt?: (address: string) => string;
  /** Accept connections but never reply. */
  silent?: boolean;
}

/** Scripted SMTP server on 127.0.0.1. Multi-line replies use '\n'. */
export async function smtpServer(script: SmtpScript = {}) {
  const commands: string[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => {});
    if (script.silent) return;
    const reply = (s: string) => sock.write(`${s.replace(/\n/g, '\r\n')}\r\n`);
    reply(script.banner ?? '220 mx.example.test ESMTP');
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\r\n')) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        commands.push(line);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === 'EHLO') reply(script.ehlo ?? '250-mx.example.test\n250 SIZE 10240000');
        else if (verb === 'HELO') reply('250 mx.example.test');
        else if (verb === 'MAIL') reply(script.mail ?? '250 2.1.0 Ok');
        else if (verb === 'RCPT') reply(script.rcpt?.(/<(.*)>/.exec(line)?.[1] ?? '') ?? '250 2.1.5 Ok');
        else if (verb === 'QUIT') {
          reply('221 2.0.0 Bye');
          sock.end();
        } else reply('502 5.5.2 Command not recognized');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    commands,
    close: () => {
      for (const s of sockets) s.destroy();
      return new Promise<void>((r) => server.close(() => r()));
    },
  };
}

/** A port on 127.0.0.1 with nothing listening. */
export async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((r) => server.close(() => r()));
  return port;
}

/** Zone with one domain whose single MX host is 127.0.0.1. */
export const localZone = (extra: Record<string, ZoneEntry> = {}): Record<string, ZoneEntry> => ({
  'example.test': { mx: [{ exchange: 'mx.example.test', priority: 10 }], a: ['192.0.2.1'] },
  'mx.example.test': { a: ['127.0.0.1'] },
  ...extra,
});

/** fetch that fails the test if called. */
export const forbiddenFetch: typeof fetch = async (input) => {
  throw new Error(`unexpected fetch: ${String(input)}`);
};
