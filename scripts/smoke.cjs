// Loads the built package the way consumers do: require() (CommonJS) and import() (ESM).
'use strict';
const assert = require('node:assert/strict');

const cjs = require('mailpeek');
assert.equal(typeof cjs.MailPeek, 'function');
assert.equal(cjs.validate('a@example.com').valid, true);
assert.equal(new cjs.MailPeek().validate('nope').valid, false);

(async () => {
  const esm = await import('mailpeek');
  assert.equal(esm.MailPeek, cjs.MailPeek);
  const { gravatar } = await import('mailpeek/gravatar');
  assert.equal(gravatar().name, 'gravatar');
  assert.equal(typeof require('mailpeek/gravatar').gravatar, 'function');
  console.log('smoke ok: require() and import() both load dist/');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
