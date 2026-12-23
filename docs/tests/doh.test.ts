import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { MailPeek } from '../../src/index.ts';
import { dohResolver } from '../.vitepress/demo/doh.ts';

type Zone = Record<string, { status?: number; answers?: Array<{ type: number; TTL: number; data: string }> }>;

const realFetch = globalThis.fetch;
let requests: string[] = [];

/** Fakes a DoH JSON endpoint from a zone keyed by `TYPE name`. */
function serve(zone: Zone): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const key = `${url.searchParams.get('type')} ${url.searchParams.get('name')}`;
    requests.push(key);
    const entry = zone[key];
    if (entry?.status === 500) return new Response('oops', { status: 500 });
    return Response.json({ Status: entry?.status ?? 3, Answer: entry?.answers });
  }) as typeof fetch;
}

beforeEach(() => {
  requests = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const codeOf = async (p: Promise<unknown>): Promise<unknown> => p.then(() => 'resolved', (e: { code?: unknown }) => e.code);

test('maps DoH answers to the error codes of node:dns', async () => {
  serve({
    'MX ok.example': { status: 0, answers: [{ type: 15, TTL: 300, data: '20 mx2.ok.example.' }, { type: 15, TTL: 300, data: '10 mx1.ok.example.' }] },
    'MX nodata.example': { status: 0, answers: [] },
    'MX alias.example': { status: 0, answers: [{ type: 5, TTL: 60, data: 'target.example.' }] },
    'MX fail.example': { status: 2 },
    'MX refused.example': { status: 5 },
    'MX http.example': { status: 500 },
  });
  const r = dohResolver();
  assert.deepEqual(await r.resolveMx('ok.example'), [
    { priority: 20, exchange: 'mx2.ok.example' },
    { priority: 10, exchange: 'mx1.ok.example' },
  ]);
  assert.equal(await codeOf(r.resolveMx('missing.example')), 'ENOTFOUND');
  assert.equal(await codeOf(r.resolveMx('nodata.example')), 'ENODATA');
  assert.equal(await codeOf(r.resolveMx('alias.example')), 'ENODATA', 'a CNAME alone is not an MX answer');
  assert.equal(await codeOf(r.resolveMx('fail.example')), 'ESERVFAIL');
  assert.equal(await codeOf(r.resolveMx('refused.example')), 'EREFUSED');
  assert.equal(await codeOf(r.resolveMx('http.example')), 'ESERVFAIL');
  assert.ok(requests[0]?.startsWith('MX ok.example'));
});

test('a full check over DoH classifies results like Node does', async () => {
  serve({
    'MX good.example': { status: 0, answers: [{ type: 15, TTL: 300, data: '10 mx.good.example.' }] },
    'A mx.good.example': { status: 0, answers: [{ type: 1, TTL: 120, data: '93.184.216.34' }] },
    'AAAA mx.good.example': { status: 0, answers: [] },
    'MX nullmx.example': { status: 0, answers: [{ type: 15, TTL: 300, data: '0 .' }] },
    'A nullmx.example': { status: 0, answers: [{ type: 1, TTL: 300, data: '93.184.216.34' }] },
    'AAAA nullmx.example': { status: 0, answers: [] },
  });
  const mailpeek = new MailPeek({ resolver: dohResolver() });

  const good = await mailpeek.check('jane@good.example');
  assert.equal(good.verdict, 'unknown'); // no SMTP: a healthy domain stays unknown
  assert.equal(good.checks.mx, 'passed');
  assert.equal(good.server.address, '93.184.216.34');
  assert.equal(good.score, 50);

  const nullMx = await mailpeek.check('jane@nullmx.example');
  assert.equal(nullMx.verdict, 'undeliverable');
  assert.equal(nullMx.domain.nullMx, true);

  const missing = await mailpeek.check('jane@missing.example');
  assert.equal(missing.verdict, 'undeliverable');
  assert.equal(missing.domain.exists, false);
});
