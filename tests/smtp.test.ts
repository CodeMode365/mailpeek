import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MailPeek, type MailPeekOptions } from '../src/index.ts';
import { closedPort, localZone, mockResolver, smtpServer, type SmtpScript } from './helpers.ts';

const TARGET = 'alice@example.test';

async function probe(script: SmtpScript, opts: MailPeekOptions = {}) {
  const smtp = await smtpServer(script);
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, timeout: 500, heloName: 'probe.example.org', ...opts });
    return { result: await peek.checkMailbox(TARGET), commands: smtp.commands };
  } finally {
    await smtp.close();
  }
}

test('accepted mailbox on a non-catch-all server is valid (medium confidence)', async () => {
  const { result, commands } = await probe({
    rcpt: (to) => (to === TARGET ? '250 2.1.5 Ok' : '550 5.1.1 <x>: Recipient address rejected: User unknown'),
  });
  assert.equal(result.status, 'valid');
  assert.equal(result.confidence, 'medium');
  assert.equal(result.reason, 'accepted');
  assert.equal(result.catchAll, false);
  assert.equal(result.host, 'mx.example.test');
  assert.equal(result.reply?.code, 250);
  assert.equal(commands[0], 'EHLO probe.example.org');
  assert.equal(commands[1], 'MAIL FROM:<>');
  assert.equal(commands[2], `RCPT TO:<${TARGET}>`);
  assert.match(commands[3] as string, /^RCPT TO:<[0-9a-f]{16}@example\.test>$/);
  assert.ok(!commands.some((c) => /^(DATA|VRFY|EXPN|AUTH)/i.test(c)), 'never sends DATA, VRFY, EXPN or AUTH');
});

test('catch-all domain is risky, not valid', async () => {
  const { result } = await probe({});
  assert.equal(result.status, 'risky');
  assert.equal(result.reason, 'catch_all');
  assert.equal(result.catchAll, true);
  assert.equal(result.confidence, 'low');
});

test('catch-all probe deferred: risky with unknown catch-all', async () => {
  const { result } = await probe({ rcpt: (to) => (to === TARGET ? '250 Ok' : '451 4.3.0 Try later') });
  assert.equal(result.status, 'risky');
  assert.equal(result.reason, 'catch_all_unknown');
  assert.equal(result.catchAll, null);
});

test('5.1.1 rejection is invalid (high confidence)', async () => {
  const { result, commands } = await probe({ rcpt: () => '550 5.1.1 The email account that you tried to reach does not exist.' });
  assert.equal(result.status, 'invalid');
  assert.equal(result.confidence, 'high');
  assert.equal(result.reason, 'mailbox_not_found');
  assert.equal(result.reply?.enhancedCode, '5.1.1');
  assert.equal(commands.filter((c) => c.startsWith('RCPT')).length, 1, 'no catch-all probe after a rejection');
});

test('rejection without enhanced code: wording decides, conservatively', async () => {
  const notFound = await probe({ rcpt: () => '550 No such user here' });
  assert.equal(notFound.result.status, 'invalid');
  assert.equal(notFound.result.confidence, 'medium');
  const unclear = await probe({ rcpt: () => '550 Requested action not taken' });
  assert.equal(unclear.result.status, 'unknown');
  assert.equal(unclear.result.reason, 'smtp_error');
});

test('policy rejections say nothing about the mailbox', async () => {
  for (const reply of [
    '550 5.7.1 Service unavailable; client host blocked using Spamhaus',
    '554 Recipient address rejected: Relay access denied',
    '550 Your IP has a poor reputation',
  ]) {
    const { result } = await probe({ rcpt: () => reply });
    assert.equal(result.status, 'unknown', reply);
    assert.equal(result.reason, 'blocked', reply);
    assert.equal(result.confidence, 'none');
  }
});

test('greylisting is unknown', async () => {
  const { result } = await probe({ rcpt: () => '450 4.2.0 <alice@example.test>: Recipient address rejected: Greylisted, see http://postgrey' });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'greylisted');
});

test('temporary failure is unknown', async () => {
  const { result } = await probe({ rcpt: () => '451 4.3.0 Temporary lookup failure' });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'temporary_failure');
});

test('full mailbox is risky', async () => {
  const { result } = await probe({ rcpt: () => '552 5.2.2 Mailbox full' });
  assert.equal(result.status, 'risky');
  assert.equal(result.reason, 'mailbox_full');
});

test('connection rejected at banner is unknown', async () => {
  const { result, commands } = await probe({ banner: '554 5.7.1 Connection refused: your IP is listed' });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'blocked');
  assert.equal(result.reply?.code, 554);
  assert.ok(!commands.some((c) => /^(EHLO|HELO|MAIL|RCPT)/.test(c)), 'stops after the banner');
});

test('421 at banner is a temporary failure', async () => {
  const { result } = await probe({ banner: '421 4.7.0 Try again later' });
  assert.equal(result.reason, 'temporary_failure');
  assert.equal(result.status, 'unknown');
});

test('MAIL FROM rejected is unknown', async () => {
  const { result } = await probe({ mail: '530 5.7.0 Must issue a STARTTLS command first' });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'blocked');
});

test('falls back to HELO when EHLO is refused', async () => {
  const { result, commands } = await probe({
    ehlo: '502 5.5.2 Error: command not recognized',
    rcpt: (to) => (to === TARGET ? '250 Ok' : '550 5.1.1 unknown'),
  });
  assert.equal(commands[1], 'HELO probe.example.org');
  assert.equal(result.status, 'valid');
});

test('multi-line replies are parsed', async () => {
  const { result } = await probe({
    banner: '220-mx.example.test ESMTP\n220-Welcome\n220 Ready',
    rcpt: () => '550-5.1.1 The account does not exist.\n550-5.1.1 Please try\n550 5.1.1 double-checking.',
  });
  assert.equal(result.status, 'invalid');
  assert.equal(result.reply?.enhancedCode, '5.1.1');
  assert.match(result.reply?.message ?? '', /double-checking/);
});

test('custom mailFrom is used', async () => {
  const { commands } = await probe({}, { mailFrom: 'verify@probe.example.org' });
  assert.equal(commands[1], 'MAIL FROM:<verify@probe.example.org>');
});

test('silent server times out as unknown', async () => {
  const start = Date.now();
  const { result } = await probe({ silent: true }, { timeout: 100 });
  assert.ok(Date.now() - start < 2000);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'timeout');
  assert.equal(result.error?.code, 'SMTP_TIMEOUT');
});

test('connection failure is unknown, and check() marks the server unreachable', async () => {
  const { resolver } = mockResolver(localZone());
  const peek = new MailPeek({ resolver, smtpPort: await closedPort(), timeout: 500, enableSMTP: true });
  const result = await peek.checkMailbox(TARGET);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'connection_failed');
  assert.equal(result.error?.code, 'CONNECTION_REFUSED');
  const full = await peek.check(TARGET);
  assert.equal(full.server.reachable, false);
  assert.deepEqual(full.overall, { status: 'unknown', score: null, reason: 'connection_failed' });
});

test('checkMailbox resolves DNS verdicts without SMTP', async () => {
  const { resolver } = mockResolver({ 'nullmx.example': { mx: [{ exchange: '', priority: 0 }] } });
  const peek = new MailPeek({ resolver, smtpPort: await closedPort() });
  assert.equal((await peek.checkMailbox('a@nullmx.example')).reason, 'no_mail_server');
  assert.equal((await peek.checkMailbox('a@missing.example')).reason, 'domain_not_found');
  assert.equal((await peek.checkMailbox('nope')).reason, 'invalid_syntax');
});

test('check() with enableSMTP reports the mailbox verdict overall', async () => {
  const smtp = await smtpServer({ rcpt: (to) => (to === TARGET ? '250 Ok' : '550 5.1.1 unknown') });
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, timeout: 500, enableSMTP: true, enableTCP: true });
    const r = await peek.check(TARGET);
    assert.equal(r.server.reachable, true);
    assert.equal(r.mailbox.status, 'valid');
    assert.deepEqual(r.overall, { status: 'valid', score: 90, reason: 'accepted' });
    assert.equal(smtp.commands.filter((c) => c.startsWith('EHLO')).length, 1, 'one connection: no separate TCP probe');
  } finally {
    await smtp.close();
  }
});
