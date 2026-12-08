// Loads the built package the way consumers do: require() (CommonJS) and import() (ESM),
// including the lazy chunks. No network: DNS goes to an in-memory resolver.
'use strict';
const assert = require('node:assert/strict');

const cjs = require('mailpeek');
assert.equal(typeof cjs.MailPeek, 'function');
assert.equal(cjs.validate('a@example.com').valid, true);
assert.equal(cjs.validateEmail('nope').valid, false);
assert.deepEqual(cjs.checkRoleBased('support@example.com'), { roleBased: true, role: 'support' });
assert.equal(cjs.suggestDomainCorrection('a@gmial.com').suggestions[0].domain, 'gmail.com');
for (const name of ['verifyEmail', 'verifyDomain', 'verifyBatch', 'checkDisposable', 'getProviderInfo']) {
  assert.equal(typeof cjs[name], 'function', name);
}

const notFound = (name) => Promise.reject(Object.assign(new Error(`ENOTFOUND ${name}`), { code: 'ENOTFOUND' }));
const resolver = { resolveMx: notFound, resolve4: notFound, resolve6: notFound };

(async () => {
  const esm = await import('mailpeek');
  assert.equal(esm.MailPeek, cjs.MailPeek);
  const r = await esm.verifyEmail('jane@missing.example', { resolver });
  assert.equal(r.verdict, 'undeliverable');
  const [b] = await esm.verifyBatch(['x@missing.example'], { resolver });
  assert.equal(b.domain.exists, false);
  assert.equal((await esm.checkDisposable('a@mailinator.com')).disposable, true, 'lazy dataset chunk loads');

  const disposable = await import('mailpeek/disposable');
  assert.equal(disposable.isDisposableDomain('mailinator.com'), true);
  assert.equal(disposable.DISPOSABLE_SOURCE.license, 'CC0-1.0');
  assert.equal(require('mailpeek/disposable').isDisposableDomain('example.com'), false);

  const { gravatar } = await import('mailpeek/gravatar');
  assert.equal(gravatar().name, 'gravatar');
  assert.equal(typeof require('mailpeek/gravatar').gravatar, 'function');
  console.log('smoke ok: require() and import() load dist/ and its lazy chunks');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
