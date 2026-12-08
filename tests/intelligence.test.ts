import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { MailPeek, MailPeekError, type IntelligenceProvider } from '../src/index.ts';
import { gravatar } from '../src/intelligence/gravatar.ts';
import { forbiddenFetch, mockResolver } from './helpers.ts';

const EMAIL = 'Jane.Doe@Example.com';
const HASH = createHash('sha256').update('jane.doe@example.com').digest('hex');
const PROFILE_URL = `https://api.gravatar.com/v3/profiles/${HASH}`;

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mockFetch(route: Route) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> });
    return route(url, init);
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const profileBody = {
  hash: HASH,
  display_name: 'Jane Doe',
  profile_url: 'https://gravatar.com/janedoe',
  avatar_url: `https://0.gravatar.com/avatar/${HASH}`,
  avatar_alt_text: '',
  location: 'Lisbon',
  description: '',
  job_title: 'Engineer',
  company: 'Acme',
  verified_accounts: [
    { service_type: 'github', service_label: 'GitHub', url: 'https://github.com/janedoe', is_hidden: false },
    { service_type: 'twitter', service_label: 'X', url: 'https://x.com/janedoe', is_hidden: true },
    { service_type: 'evil', service_label: 'Evil', url: 'javascript:alert(1)', is_hidden: false },
  ],
  pronunciation: '',
  pronouns: '',
};

test('gravatar profile: fields, verified accounts, attribution and confidence', async () => {
  const { fetch, calls } = mockFetch((url) => (url === PROFILE_URL ? json(profileBody) : json({}, 500)));
  const info = await new MailPeek({ fetch }).getPublicInfo(EMAIL);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0]?.url.includes('@'), 'only the hash is sent');
  assert.deepEqual(info.gravatar, {
    hash: HASH,
    profileUrl: 'https://gravatar.com/janedoe',
    avatarUrl: `https://0.gravatar.com/avatar/${HASH}`,
    displayName: 'Jane Doe',
    location: 'Lisbon',
    jobTitle: 'Engineer',
    company: 'Acme',
    description: null,
  });
  assert.deepEqual(info.publicProfiles, [
    { source: 'gravatar', service: 'github', url: 'https://github.com/janedoe', label: 'GitHub', verified: true, confidence: 'high' },
  ]);
  assert.deepEqual(info.sources, [
    { provider: 'gravatar', status: 'found', confidence: 'high', url: 'https://gravatar.com/janedoe' },
  ]);
});

test('gravatar: API key is sent as a bearer token', async () => {
  const { fetch, calls } = mockFetch(() => json(profileBody));
  await new MailPeek({ fetch, providers: [gravatar({ apiKey: 'k123' })] }).getPublicInfo(EMAIL);
  assert.equal(calls[0]?.headers.authorization, 'Bearer k123');
});

test('gravatar: no profile but an avatar', async () => {
  const { fetch, calls } = mockFetch((url, init) =>
    url === PROFILE_URL ? json({ error: 'Profile not found' }, 404) : new Response(null, { status: init?.method === 'HEAD' ? 200 : 500 }),
  );
  const info = await new MailPeek({ fetch }).getPublicInfo(EMAIL);
  assert.equal(calls[1]?.url, `https://gravatar.com/avatar/${HASH}?d=404`);
  assert.equal(info.gravatar?.avatarUrl, `https://gravatar.com/avatar/${HASH}`);
  assert.equal(info.gravatar?.displayName, null);
  assert.equal(info.sources[0]?.status, 'found');
});

test('gravatar: nothing found', async () => {
  const { fetch } = mockFetch((url) => (url === PROFILE_URL ? json({ error: 'Profile not found' }, 404) : new Response(null, { status: 404 })));
  const info = await new MailPeek({ fetch }).getPublicInfo(EMAIL);
  assert.equal(info.gravatar, null);
  assert.deepEqual(info.publicProfiles, []);
  assert.deepEqual(info.sources, [{ provider: 'gravatar', status: 'not_found', confidence: 'none', url: PROFILE_URL }]);
});

test('provider failures are reported, never thrown', async () => {
  const cases: Array<[Route, string]> = [
    [() => json({ error: 'Rate limit exceeded' }, 429), 'RATE_LIMITED'],
    [() => json({}, 500), 'HTTP_ERROR'],
    [() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: new Error('ECONNRESET') })), 'PROVIDER_ERROR'],
    [() => new Response('not json', { status: 200 }), 'PROVIDER_ERROR'],
  ];
  for (const [route, code] of cases) {
    const info = await new MailPeek({ fetch: mockFetch(route).fetch }).getPublicInfo(EMAIL);
    assert.equal(info.gravatar, null);
    assert.equal(info.sources[0]?.status, 'error');
    assert.equal(info.sources[0]?.error?.code, code);
  }
});

test('slow provider times out', async () => {
  const hang: IntelligenceProvider = { name: 'hang', lookup: () => new Promise(() => {}) };
  const info = await new MailPeek({ providers: [hang], timeout: 50 }).getPublicInfo(EMAIL);
  assert.equal(info.sources[0]?.error?.code, 'TIMEOUT');
});

test('custom providers: results merge, one failure does not affect others', async () => {
  const ok: IntelligenceProvider = {
    name: 'directory',
    async lookup(email) {
      assert.equal(email, 'Jane.Doe@example.com');
      return {
        status: 'found',
        url: 'https://directory.example/jane',
        confidence: 'medium',
        profiles: [
          { source: 'directory', service: 'website', url: 'https://jane.example', organization: 'Acme', verified: false, confidence: 'medium' },
          { source: 'directory', service: 'website', url: 'https://jane.example', verified: false, confidence: 'low' },
        ],
      };
    },
  };
  const broken: IntelligenceProvider = {
    name: 'broken',
    lookup() {
      throw new MailPeekError('RATE_LIMITED', 'slow down');
    },
  };
  const silent: IntelligenceProvider = { name: 'silent', lookup: async () => ({ status: 'found' }) };
  const info = await new MailPeek({ providers: [ok, broken, silent], fetch: forbiddenFetch }).getPublicInfo(EMAIL);
  assert.equal(info.publicProfiles.length, 1, 'deduplicated by URL');
  assert.equal(info.publicProfiles[0]?.organization, 'Acme');
  assert.deepEqual(
    info.sources.map((s) => [s.provider, s.status, s.confidence, s.error?.code]),
    [
      ['directory', 'found', 'medium', undefined],
      ['broken', 'error', 'none', 'RATE_LIMITED'],
      ['silent', 'found', 'low', undefined],
    ],
  );
});

test('invalid address is never sent to providers', async () => {
  const info = await new MailPeek({ fetch: forbiddenFetch }).getPublicInfo('not-an-email');
  assert.deepEqual(info, { gravatar: null, publicProfiles: [], sources: [] });
});

test('check() contacts no third party unless enableIntelligence is set', async () => {
  const { resolver } = mockResolver({ 'example.com': { mx: [{ exchange: 'mx.example.com', priority: 1 }] } });
  const r = await new MailPeek({ resolver, fetch: forbiddenFetch }).check(EMAIL);
  assert.deepEqual(r.intelligence, { gravatar: null, publicProfiles: [], sources: [] });

  const { fetch, calls } = mockFetch(() => json(profileBody));
  const enabled = await new MailPeek({ resolver, fetch, enableIntelligence: true }).check(EMAIL);
  assert.equal(calls.length, 1);
  assert.equal(enabled.intelligence.gravatar?.displayName, 'Jane Doe');
  assert.equal(enabled.overall.status, 'unknown', 'intelligence never changes the verdict');
});
