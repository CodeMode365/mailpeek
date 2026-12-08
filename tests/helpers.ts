import { createSocket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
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

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
export const TLS_FIXTURE = { key: fixture('test-key.pem'), cert: fixture('test-cert.pem') };

export interface SmtpScript {
  banner?: string;
  ehlo?: string;
  mail?: string;
  rcpt?: (address: string) => string;
  /** Advertise STARTTLS and upgrade with the test certificate. */
  tls?: boolean;
  /** Reply to STARTTLS. Default `220 2.0.0 Ready to start TLS`. */
  starttls?: string;
  /** Drop the connection as soon as this command arrives (e.g. 'MAIL'). */
  closeOn?: string;
  /** Wait this long before every reply. */
  delay?: number;
  /** Accept connections but never reply. */
  silent?: boolean;
}

/** Scripted SMTP server on 127.0.0.1. Multi-line replies use '\n'. */
export async function smtpServer(script: SmtpScript = {}) {
  const commands: string[] = [];
  const secureCommands: string[] = [];
  const sockets = new Set<Socket>();
  let connections = 0;
  let active = 0;
  let maxActive = 0;

  // A session counts as active from accept until QUIT arrives or the socket closes.
  const sessionEnded = new WeakSet<Socket>();
  const endSession = (sock: Socket) => {
    if (sessionEnded.has(sock)) return;
    sessionEnded.add(sock);
    active--;
  };

  const serve = (sock: Socket, secure: boolean, raw: Socket) => {
    let buf = '';
    let queue = Promise.resolve();
    const reply = (s: string) =>
      (queue = queue.then(async () => {
        if (script.delay) await sleep(script.delay);
        if (!sock.destroyed) sock.write(`${s.replace(/\n/g, '\r\n')}\r\n`);
      }));
    const onData = (d: Buffer) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf('\r\n')) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        commands.push(line);
        if (secure) secureCommands.push(line);
        const verb = line.split(' ')[0]?.toUpperCase() ?? '';
        if (script.closeOn && verb === script.closeOn) {
          sock.destroy();
          return;
        }
        if (verb === 'EHLO') {
          const ehlo = script.ehlo ?? `250-mx.example.test\n${script.tls && !secure ? '250-STARTTLS\n' : ''}250 SIZE 10240000`;
          reply(ehlo);
        } else if (verb === 'HELO') reply('250 mx.example.test');
        else if (verb === 'STARTTLS' && script.tls && !secure) {
          sock.removeListener('data', onData);
          const answer = script.starttls ?? '220 2.0.0 Ready to start TLS';
          queue = queue.then(
            () =>
              new Promise<void>((resolve) =>
                sock.write(`${answer.replace(/\n/g, '\r\n')}\r\n`, () => {
                  if (answer.startsWith('220')) {
                    const tls = new TLSSocket(sock, { isServer: true, ...TLS_FIXTURE });
                    tls.on('error', () => {});
                    serve(tls, true, raw);
                  } else serve(sock, false, raw);
                  resolve();
                }),
              ),
          );
          return;
        } else if (verb === 'MAIL') reply(script.mail ?? '250 2.1.0 Ok');
        else if (verb === 'RCPT') reply(script.rcpt?.(/<(.*)>/.exec(line)?.[1] ?? '') ?? '250 2.1.5 Ok');
        else if (verb === 'QUIT') {
          endSession(raw);
          reply('221 2.0.0 Bye');
          queue = queue.then(() => void sock.end());
        } else reply('502 5.5.2 Command not recognized');
      }
    };
    sock.on('data', onData);
  };

  const server = createServer((sock) => {
    connections++;
    maxActive = Math.max(maxActive, ++active);
    sockets.add(sock);
    sock.on('close', () => {
      endSession(sock);
      sockets.delete(sock);
    });
    sock.on('error', () => {});
    if (script.silent) return;
    sock.write(`${(script.banner ?? '220 mx.example.test ESMTP').replace(/\n/g, '\r\n')}\r\n`);
    serve(sock, false, sock);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    commands,
    secureCommands,
    connections: () => connections,
    /** Sessions open now (accepted, no QUIT yet, not closed). */
    active: () => active,
    maxActive: () => maxActive,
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

// --- A real DNS server on UDP 127.0.0.1, so tests exercise Node's resolver (c-ares) end to end.

const RCODES = { NXDOMAIN: 3, SERVFAIL: 2, REFUSED: 5 } as const;
export type DnsRecord = { type: 'A'; ttl: number; address: string } | { type: 'MX'; ttl: number; priority: number; exchange: string };
/** Records to answer with, an error rcode, or DROP to never answer. Missing names are NXDOMAIN. */
export type DnsAnswer = DnsRecord[] | keyof typeof RCODES | 'DROP';

function encodeName(name: string): Buffer {
  const parts = name.split('.').filter(Boolean).map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)]));
  return Buffer.concat([...parts, Buffer.from([0])]);
}

export async function dnsServer(zone: Record<string, Partial<Record<'A' | 'AAAA' | 'MX', DnsAnswer>>>) {
  const queries: string[] = [];
  const socket = createSocket('udp4');
  socket.on('message', (msg, rinfo) => {
    let off = 12;
    const labels: string[] = [];
    while (msg[off]) {
      const len = msg[off] as number;
      labels.push(msg.subarray(off + 1, off + 1 + len).toString());
      off += len + 1;
    }
    off += 1;
    const qtype = msg.readUInt16BE(off);
    const name = labels.join('.').toLowerCase();
    const type = qtype === 1 ? 'A' : qtype === 28 ? 'AAAA' : qtype === 15 ? 'MX' : 'OTHER';
    queries.push(`${type}:${name}`);
    const question = msg.subarray(12, off + 4);
    const entry = zone[name];
    const answer: DnsAnswer = entry ? (type === 'OTHER' ? [] : (entry[type] ?? [])) : 'NXDOMAIN';
    if (answer === 'DROP') return;
    const records = Array.isArray(answer) ? answer : [];
    const rcode = Array.isArray(answer) ? 0 : RCODES[answer];
    const header = Buffer.alloc(12);
    header.writeUInt16BE(msg.readUInt16BE(0), 0);
    header.writeUInt16BE(0x8000 | (msg.readUInt16BE(2) & 0x0100) | 0x0080 | rcode, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(records.length, 6);
    const rrs = records.map((r) => {
      const rdata =
        r.type === 'A'
          ? Buffer.from(r.address.split('.').map(Number))
          : Buffer.concat([Buffer.from([r.priority >> 8, r.priority & 255]), encodeName(r.exchange)]);
      const fixed = Buffer.alloc(12);
      fixed.writeUInt16BE(0xc00c, 0);
      fixed.writeUInt16BE(r.type === 'A' ? 1 : 15, 2);
      fixed.writeUInt16BE(1, 4);
      fixed.writeUInt32BE(r.ttl, 6);
      fixed.writeUInt16BE(rdata.length, 10);
      return Buffer.concat([fixed, rdata]);
    });
    socket.send(Buffer.concat([header, question, ...rrs]), rinfo.port, rinfo.address);
  });
  await new Promise<void>((r) => socket.bind(0, '127.0.0.1', r));
  const { port } = socket.address();
  return { server: `127.0.0.1:${port}`, queries, close: () => new Promise<void>((r) => socket.close(() => r())) };
}
