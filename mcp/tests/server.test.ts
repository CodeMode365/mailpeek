// JSON-RPC responses are untyped JSON: the tests read them loosely, hence `any`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { MailPeek } from 'mailpeek';
import type { DocsBundle } from '../src/docs.ts';
import { createMcpServer, SUPPORTED_PROTOCOL_VERSIONS } from '../src/mcp.ts';

const docs: DocsBundle = {
  version: '9.9.9',
  siteUrl: 'https://docs.example/',
  notes: '- DNS only by default.',
  index: '# mailpeek\n\n- [Scoring](https://docs.example/guide/scoring.md)\n',
  pages: [
    {
      route: '/guide/scoring',
      title: 'Scoring and verdicts',
      description: 'How the score is computed.',
      section: 'Results',
      htmlUrl: 'https://docs.example/guide/scoring',
      markdownUrl: 'https://docs.example/guide/scoring.md',
      markdown: '# Scoring and verdicts\n\nIntro.\n\n## Mailbox verdicts\n\nA catch-all server accepts every address.\n\n```ts\n## not a heading\n```\n',
    },
    {
      route: '/guide/dns',
      title: 'DNS',
      description: 'Resolvers and caching.',
      section: 'Checks',
      htmlUrl: 'https://docs.example/guide/dns',
      markdownUrl: 'https://docs.example/guide/dns.md',
      markdown: '# DNS\n\n## Null MX\n\nA null MX record means the domain accepts no mail.\n',
    },
  ],
};

const dnsError = (code: string) => Object.assign(new Error(code), { code });
// Offline resolver: good.example has mail, everything else is NXDOMAIN.
const mailpeek = new MailPeek({
  resolver: {
    resolveMx: async (name) => (name === 'good.example' ? [{ exchange: 'mx.good.example', priority: 10 }] : Promise.reject(dnsError('ENOTFOUND'))),
    resolve4: async (name) => (name === 'mx.good.example' ? ['93.184.216.34'] : Promise.reject(dnsError('ENOTFOUND'))),
    resolve6: async (name) => Promise.reject(dnsError(name.endsWith('good.example') ? 'ENODATA' : 'ENOTFOUND')),
  },
});

const server = createMcpServer({ docs, version: '1.2.3', mailpeek });
let nextId = 1;
async function call(method: string, params?: unknown): Promise<Record<string, any>> {
  const response = await server({ jsonrpc: '2.0', id: nextId++, method, ...(params !== undefined && { params }) });
  assert.ok(response && !Array.isArray(response));
  return response as Record<string, any>;
}
const tool = (name: string, args?: unknown) => call('tools/call', { name, arguments: args });

test('initialize negotiates the protocol version', async () => {
  const known = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(known.result.protocolVersion, '2025-06-18');
  assert.deepEqual(known.result.serverInfo, { name: 'mailpeek-mcp', title: 'mailpeek', version: '1.2.3' });
  assert.ok(known.result.capabilities.tools && known.result.capabilities.resources);
  assert.match(known.result.instructions, /DNS only by default/);
  const unknown = await call('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(unknown.result.protocolVersion, SUPPORTED_PROTOCOL_VERSIONS[0]);
});

test('notifications get no response; unknown methods and bad messages get JSON-RPC errors', async () => {
  assert.equal(await server({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(await server({ jsonrpc: '2.0', method: 'notifications/whatever' }), null);
  assert.equal(await server({ jsonrpc: '2.0', id: 5, result: {} }), null, 'stray responses are ignored');
  assert.equal(await server({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'x' } }), null, 'even error responses with id null');
  assert.equal((await call('prompts/list')).error.code, -32601);
  assert.equal(((await server({ jsonrpc: '1.0', id: 1, method: 'ping' })) as any).error.code, -32600);
  assert.equal(((await server('nope')) as any).error.code, -32600);
  assert.deepEqual((await call('ping')).result, {});
  const batch = await server([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]);
  assert.deepEqual(batch, [{ jsonrpc: '2.0', id: 'a', result: {} }]);
});

test('tools/list describes every tool without its implementation', async () => {
  const { tools } = (await call('tools/list')).result;
  assert.deepEqual(
    tools.map((t: { name: string }) => t.name),
    ['search_docs', 'read_doc', 'validate_email', 'analyze_address', 'verify_email', 'verify_domain'],
  );
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.run, undefined);
    assert.equal(t.annotations.readOnlyHint, true);
  }
  assert.ok(!tools.some((t: { name: string }) => /smtp|mailbox/i.test(t.name)), 'no SMTP tool');
});

test('search_docs ranks sections and links to their anchors', async () => {
  const { result } = await tool('search_docs', { query: 'null MX' });
  assert.equal(result.structuredContent.results[0].url, 'https://docs.example/guide/dns#null-mx');
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent, 'text block is the serialized structured result');
  assert.match(result.structuredContent.results[0].snippet, /accepts no mail/);
  const none = await tool('search_docs', { query: 'zzzz' });
  assert.match(none.result.content[0].text, /No matches/);
  const headingInCode = await tool('search_docs', { query: 'not a heading' });
  assert.ok(!headingInCode.result.structuredContent?.results.some((h: { heading: string }) => h.heading === 'not a heading'));
});

test('read_doc finds pages by route, path or title', async () => {
  for (const page of ['guide/scoring', '/guide/scoring', 'guide/scoring.md', 'Scoring and verdicts']) {
    const { result } = await tool('read_doc', { page });
    assert.match(result.content[0].text, /# Scoring and verdicts/, page);
  }
  const missing = await tool('read_doc', { page: 'nope' });
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /guide\/scoring, guide\/dns/);
});

test('argument errors are tool errors the model can read', async () => {
  for (const args of [{}, { email: 42 }, { email: '' }, { email: 'a@b.co', extra: 1 }, { email: 'x'.repeat(1025) }, 'nope']) {
    const { result } = await tool('validate_email', args);
    assert.equal(result.isError, true, JSON.stringify(args));
    assert.match(result.content[0].text, /^Invalid arguments for validate_email/);
  }
  assert.equal((await tool('search_docs', { query: 'x', limit: 0 })).result.isError, true);
  assert.equal((await tool('nope', {})).error.code, -32602);
});

test('offline tools return mailpeek results as text and structured content', async () => {
  const valid = await tool('validate_email', { email: 'Jane@Example.ORG' });
  assert.deepEqual(valid.result.structuredContent, { valid: true, normalized: 'Jane@example.org', local: 'Jane', domain: 'example.org' });
  assert.deepEqual(JSON.parse(valid.result.content[0].text), valid.result.structuredContent);

  const signals = (await tool('analyze_address', { email: 'support@gmial.com' })).result.structuredContent;
  assert.equal(signals.role.roleBased, true);
  assert.equal(signals.typo.suggestions[0].domain, 'gmail.com');
  const clean = (await tool('analyze_address', { email: 'jane@example.org' })).result.structuredContent;
  assert.equal(clean.disposable.disposable, false);
  const burner = (await tool('analyze_address', { email: 'x@mailinator.com' })).result.structuredContent;
  assert.equal(burner.disposable.disposable, true);
});

test('DNS tools run the default, DNS-only check', async () => {
  const good = (await tool('verify_email', { email: 'jane@good.example' })).result.structuredContent;
  assert.equal(good.verdict, 'unknown');
  assert.equal(good.checks.smtp, 'not_checked');
  const missing = (await tool('verify_email', { email: 'jane@missing.example' })).result.structuredContent;
  assert.equal(missing.verdict, 'undeliverable');
  const domain = (await tool('verify_domain', { domain: 'good.example' })).result.structuredContent;
  assert.equal(domain.acceptsMail, true);
});

test('resources list and read the docs', async () => {
  const { resources } = (await call('resources/list')).result;
  assert.deepEqual(
    resources.map((r: { uri: string }) => r.uri),
    ['mailpeek://docs/index', 'mailpeek://docs/guide/scoring', 'mailpeek://docs/guide/dns'],
  );
  const read = await call('resources/read', { uri: 'mailpeek://docs/guide/dns' });
  assert.match(read.result.contents[0].text, /null MX record/);
  assert.equal(read.result.contents[0].mimeType, 'text/markdown');
  assert.equal((await call('resources/read', { uri: 'mailpeek://docs/nope' })).error.code, -32002);
});

test('the built server speaks MCP over stdio', async () => {
  const child = spawn(process.execPath, [new URL('../dist/server.js', import.meta.url).pathname], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const responses = new Map<number | null, any>();
  const waiting = new Map<number | null, (v: any) => void>();
  lines.on('line', (line) => {
    const message = JSON.parse(line);
    const resolve = waiting.get(message.id);
    if (resolve) resolve(message);
    else responses.set(message.id, message);
  });
  const request = (message: { id: number | null; [key: string]: unknown }): Promise<any> =>
    new Promise((resolve) => {
      if (responses.has(message.id)) return resolve(responses.get(message.id));
      waiting.set(message.id, resolve);
      child.stdin.write(`${JSON.stringify(message)}\n`);
    });

  const init = await request({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const parseError = new Promise((resolve) => waiting.set(null, resolve));
  child.stdin.write('this is not json\n');
  assert.equal(((await parseError) as any).error.code, -32700);
  const list = await request({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(list.result.tools.length >= 6);
  const page = await request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_doc', arguments: { page: 'guide/scoring' } } });
  assert.match(page.result.content[0].text, /^<!-- https?:\/\/\S+\/guide\/scoring -->/);
  const search = await request({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'search_docs', arguments: { query: 'catch-all' } } });
  assert.ok(search.result.structuredContent.results.length > 0);

  child.stdin.end();
  const [code] = await once(child, 'exit');
  assert.equal(code, 0, 'exits when stdin closes');
});
