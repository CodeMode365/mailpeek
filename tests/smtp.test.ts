import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { test } from 'node:test';
import { MailPeek, type MailPeekOptions } from '../src/index.ts';
import { addressPolicy } from '../src/utils/network.ts';
import { closedPort, localZone, mockResolver, sleep, smtpServer, type SmtpScript } from './helpers.ts';

const TARGET = 'alice@example.test';

async function probe(script: SmtpScript, opts: MailPeekOptions = {}) {
  const smtp = await smtpServer(script);
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, timeout: 500, heloName: 'probe.example.org', allowPrivateNetworks: true, ...opts });
    return { result: await peek.checkMailbox(TARGET), commands: smtp.commands, secureCommands: smtp.secureCommands };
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

test('sender rejections at RCPT time say nothing about the recipient', async () => {
  for (const reply of [
    '553 5.1.0 <>: Sender address rejected: not owned by user',
    '550 5.1.1 <verify@probe.example.org>: Sender address rejected: undeliverable address',
    '550 5.1.8 <>: Sender address rejected: Domain not found',
  ]) {
    const { result } = await probe({ rcpt: () => reply });
    assert.equal(result.status, 'unknown', reply);
    assert.equal(result.reason, 'blocked', reply);
  }
  const { result } = await probe({ rcpt: () => '550 5.1.0 Address rejected' });
  assert.equal(result.status, 'unknown', '5.1.0 alone is ambiguous');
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
  const peek = new MailPeek({ resolver, smtpPort: await closedPort(), timeout: 500, enableSMTP: true, allowPrivateNetworks: true });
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
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, timeout: 500, enableSMTP: true, enableTCP: true, allowPrivateNetworks: true });
    const r = await peek.check(TARGET);
    assert.equal(r.server.reachable, true);
    assert.equal(r.mailbox.status, 'valid');
    assert.deepEqual(r.overall, { status: 'valid', score: 90, reason: 'accepted' });
    assert.equal(smtp.commands.filter((c) => c.startsWith('EHLO')).length, 1, 'one connection: no separate TCP probe');
  } finally {
    await smtp.close();
  }
});

// --- STARTTLS

const acceptTarget = (to: string) => (to === TARGET ? '250 2.1.5 Ok' : '550 5.1.1 User unknown');

test('STARTTLS is used when offered, and EHLO is sent again inside TLS', async () => {
  const { result, commands, secureCommands } = await probe({ tls: true, rcpt: acceptTarget });
  assert.equal(result.status, 'valid');
  assert.deepEqual(commands.slice(0, 2), ['EHLO probe.example.org', 'STARTTLS']);
  assert.equal(secureCommands[0], 'EHLO probe.example.org');
  assert.ok(secureCommands.includes('MAIL FROM:<>'));
  assert.ok(secureCommands.includes(`RCPT TO:<${TARGET}>`));
  assert.equal(commands.length, 2 + secureCommands.length, 'nothing but EHLO and STARTTLS in plain text');
});

test('STARTTLS: replies injected before the handshake are discarded', async () => {
  const { result, commands } = await probe({ tls: true, starttls: '220 2.0.0 Ready\n554 5.7.0 injected', rcpt: acceptTarget });
  assert.equal(result.status, 'valid');
  assert.ok(!commands.some((c) => c.startsWith('HELO')), 'the injected 554 was not read as the EHLO reply');
});

test('STARTTLS refused (454): carries on in plain text', async () => {
  const { result, commands, secureCommands } = await probe({ tls: true, starttls: '454 4.7.0 TLS not available', rcpt: acceptTarget });
  assert.equal(result.status, 'valid');
  assert.deepEqual(secureCommands, []);
  assert.ok(commands.includes('MAIL FROM:<>'));
});

test('starttls: false never upgrades', async () => {
  const { result, commands, secureCommands } = await probe({ tls: true, rcpt: acceptTarget }, { starttls: false });
  assert.equal(result.status, 'valid');
  assert.ok(!commands.includes('STARTTLS'));
  assert.deepEqual(secureCommands, []);
});

test('failed TLS handshake is an inconclusive TLS_ERROR', async () => {
  const sockets = new Set<Socket>();
  const server = createServer((sock) => {
    sockets.add(sock);
    sock.on('error', () => {});
    sock.write('220 mx.example.test ESMTP\r\n');
    sock.on('data', (d) => {
      const line = d.toString();
      if (line.startsWith('EHLO')) sock.write('250-mx.example.test\r\n250 STARTTLS\r\n');
      else if (line.startsWith('STARTTLS')) sock.write('220 Go ahead\r\nthis is not a TLS record\r\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { resolver } = mockResolver(localZone());
    const port = (server.address() as AddressInfo).port;
    const peek = new MailPeek({ resolver, smtpPort: port, timeout: 1000, allowPrivateNetworks: true });
    const result = await peek.checkMailbox(TARGET);
    assert.equal(result.status, 'unknown');
    assert.equal(result.reason, 'smtp_error');
    assert.equal(result.error?.code, 'TLS_ERROR');
  } finally {
    for (const sock of sockets) sock.destroy();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

// --- Politeness: termination, backoff, catch-all cache, per-host limit

async function session(script: SmtpScript, opts: MailPeekOptions = {}) {
  const smtp = await smtpServer(script);
  const mock = mockResolver(localZone());
  const peek = new MailPeek({ resolver: mock.resolver, smtpPort: smtp.port, timeout: 1000, allowPrivateNetworks: true, ...opts });
  return { smtp, peek, mock };
}

test('sessions end with QUIT and wait for the reply', async () => {
  const { smtp, peek } = await session({ rcpt: acceptTarget });
  try {
    await peek.checkMailbox(TARGET);
    assert.equal(smtp.commands.at(-1), 'QUIT');
    assert.equal(smtp.active(), 0, 'connection closed before the result was returned');
  } finally {
    await smtp.close();
  }
});

test('server disconnecting mid-session is inconclusive', async () => {
  const { result } = await probe({ closeOn: 'MAIL' });
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'smtp_error');
  assert.equal(result.error?.code, 'SMTP_ERROR');
});

test('421: disconnect without QUIT and leave the host alone until clearCache()', async () => {
  const { smtp, peek } = await session({ rcpt: () => '421 4.7.0 Too many connections, closing channel' });
  try {
    const first = await peek.checkMailbox(TARGET);
    assert.equal(first.status, 'unknown');
    assert.equal(first.reason, 'temporary_failure');
    assert.ok(!smtp.commands.includes('QUIT'), 'no QUIT after 421');

    const second = await peek.checkMailbox('bob@example.test');
    assert.equal(second.reason, 'temporary_failure');
    assert.equal(second.error?.code, 'SMTP_SKIPPED');
    assert.equal(smtp.connections(), 1, 'no new connection during the backoff');

    peek.clearCache();
    await peek.checkMailbox('bob@example.test');
    assert.equal(smtp.connections(), 2);
  } finally {
    await smtp.close();
  }
});

test('a blocked banner also backs off, after a polite QUIT', async () => {
  const { smtp, peek } = await session({ banner: '554 5.7.1 No thanks' });
  try {
    assert.equal((await peek.checkMailbox(TARGET)).reason, 'blocked');
    assert.deepEqual(smtp.commands, ['QUIT']);
    assert.equal((await peek.checkMailbox('bob@example.test')).error?.code, 'SMTP_SKIPPED');
    assert.equal(smtp.connections(), 1);
  } finally {
    await smtp.close();
  }
});

test('EHLO refused with 4xx: no HELO fallback', async () => {
  const { result, commands } = await probe({ ehlo: '421 4.3.2 Service shutting down' });
  assert.equal(result.reason, 'temporary_failure');
  assert.ok(!commands.some((c) => c.startsWith('HELO')));
});

test('catch-all status is probed once per domain and reused', async () => {
  const known = new Set([TARGET, 'bob@example.test']);
  const { smtp, peek } = await session({ rcpt: (to) => (known.has(to) ? '250 Ok' : '550 5.1.1 User unknown') });
  try {
    assert.equal((await peek.checkMailbox(TARGET)).reason, 'accepted');
    const bob = await peek.checkMailbox('bob@example.test');
    assert.equal(bob.reason, 'accepted');
    assert.equal(bob.catchAll, false);
    assert.equal(smtp.commands.filter((c) => c.startsWith('RCPT')).length, 3, 'one probe for two addresses');
  } finally {
    await smtp.close();
  }
});

test('an inconclusive catch-all probe is not repeated for a while', async (t) => {
  const { smtp, peek } = await session({ rcpt: (to) => (to.length > 20 ? '451 4.7.1 Greylisted, try later' : '250 Ok') });
  try {
    assert.equal((await peek.checkMailbox(TARGET)).reason, 'catch_all_unknown');
    assert.equal((await peek.checkMailbox('bob@example.test')).reason, 'catch_all_unknown');
    assert.equal(smtp.commands.filter((c) => c.startsWith('RCPT')).length, 3, 'one probe for two addresses');
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5 * 60_000 });
    await peek.checkMailbox('carol@example.test');
    assert.equal(smtp.commands.filter((c) => c.startsWith('RCPT')).length, 5, 'probed again after 5 minutes');
  } finally {
    await smtp.close();
  }
});

test('detectCatchAll: false sends no probe; acceptance stays unverified', async () => {
  const { result, commands } = await probe({}, { detectCatchAll: false });
  assert.equal(result.status, 'risky');
  assert.equal(result.reason, 'catch_all_unknown');
  assert.equal(commands.filter((c) => c.startsWith('RCPT')).length, 1);
});

test('at most maxSmtpConnectionsPerHost sessions per host at once', async () => {
  for (const limit of [1, 2]) {
    const { smtp, peek } = await session({ delay: 20 }, { maxSmtpConnectionsPerHost: limit });
    try {
      const emails = Array.from({ length: 5 }, (_, i) => `user${i}@example.test`);
      const results = await Promise.all(emails.map((e) => peek.checkMailbox(e)));
      assert.ok(results.every((r) => r.status === 'risky'));
      assert.equal(smtp.maxActive(), limit);
      assert.equal(smtp.connections(), 5);
    } finally {
      await smtp.close();
    }
  }
});

// --- Network restrictions

test('private and loopback mail hosts are refused by default', async () => {
  const smtp = await smtpServer({});
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, enableSMTP: true, enableTCP: true });
    const mailbox = await peek.checkMailbox(TARGET);
    assert.equal(mailbox.status, 'unknown');
    assert.equal(mailbox.reason, 'address_not_allowed');
    assert.equal(mailbox.error?.code, 'ADDRESS_NOT_ALLOWED');
    const server = await peek.checkServer(TARGET);
    assert.equal(server.resolvable, true);
    assert.equal(server.reachable, null);
    assert.equal(server.error?.code, 'ADDRESS_NOT_ALLOWED');
    const r = await peek.check(TARGET);
    assert.equal(r.verdict, 'unknown');
    assert.equal(r.checks.smtp, 'unknown');
    assert.equal(smtp.connections(), 0, 'nothing connected to 127.0.0.1');
  } finally {
    await smtp.close();
  }
});

test('blockedNetworks adds to the policy', async () => {
  const { result } = await probe({}, { blockedNetworks: ['127.0.0.0/8'] });
  assert.equal(result.reason, 'address_not_allowed');
});

test('only the validated address is dialled', async () => {
  const smtp = await smtpServer({ rcpt: acceptTarget });
  try {
    const { resolver } = mockResolver(localZone({ 'mx.example.test': { a: ['127.0.0.2', '127.0.0.1'] } }));
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, allowPrivateNetworks: true, blockedNetworks: ['127.0.0.2'] });
    const result = await peek.checkMailbox(TARGET);
    assert.equal(result.status, 'valid', 'connected to 127.0.0.1 (the server only listens there), not 127.0.0.2');
  } finally {
    await smtp.close();
  }
});

test('MX names that are not hostnames are never resolved or dialled', async () => {
  const smtp = await smtpServer({});
  try {
    const mock = mockResolver({
      'weird.example': { mx: [{ exchange: 'localhost', priority: 10 }, { exchange: '127.0.0.1', priority: 20 }] },
      localhost: { a: ['127.0.0.1'] },
    });
    const peek = new MailPeek({ resolver: mock.resolver, smtpPort: smtp.port, allowPrivateNetworks: true });
    const result = await peek.checkMailbox('a@weird.example');
    assert.equal(result.reason, 'no_mail_server');
    assert.ok(!mock.queries.some((q) => q.endsWith(':localhost') || q.endsWith(':127.0.0.1')));
    assert.equal(smtp.connections(), 0);
  } finally {
    await smtp.close();
  }
});

test('network policy: reserved ranges, IPv4-mapped IPv6 and custom blocks', () => {
  const policy = addressPolicy(false);
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1']) {
    assert.equal(policy(a), false, a);
  }
  for (const a of ['::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2001:db8::1']) {
    assert.equal(policy(a), false, a);
  }
  for (const a of ['8.8.8.8', '93.184.216.34', '::ffff:8.8.8.8', '2606:4700::1111']) assert.equal(policy(a), true, a);
  assert.equal(policy('mx.example.com'), false, 'only IP addresses pass');
  assert.equal(addressPolicy(true)('127.0.0.1'), true);
  const custom = addressPolicy(false, ['8.8.8.0/24', '2606:4700::1111']);
  assert.equal(custom('8.8.8.8'), false);
  assert.equal(custom('8.8.4.4'), true);
  assert.equal(custom('2606:4700::1111'), false);
  for (const bad of ['nonsense', '10.0.0.0/33', '::/129', '10.0.0.0/x', '']) {
    assert.throws(() => addressPolicy(false, [bad]), /blockedNetworks/, bad);
  }
  assert.throws(() => new MailPeek({ blockedNetworks: ['nope'] }), TypeError);
});

// --- Cancellation

test('abort during a session closes the socket and rejects with the reason', async () => {
  const smtp = await smtpServer({ delay: 300 });
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, allowPrivateNetworks: true });
    const start = Date.now();
    await assert.rejects(peek.checkMailbox(TARGET, { signal: AbortSignal.timeout(50) }), { name: 'TimeoutError' });
    assert.ok(Date.now() - start < 250, 'did not wait for the server');
    await sleep(50);
    assert.equal(smtp.active(), 0, 'server saw the connection close');
    assert.ok(!smtp.commands.some((c) => c.startsWith('RCPT')));
  } finally {
    await smtp.close();
  }
});

test('abort while waiting for a per-host slot', async () => {
  const smtp = await smtpServer({ delay: 50 });
  try {
    const { resolver } = mockResolver(localZone());
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, allowPrivateNetworks: true, maxSmtpConnectionsPerHost: 1 });
    const first = peek.checkMailbox(TARGET);
    const controller = new AbortController();
    const second = peek.checkMailbox('bob@example.test', { signal: controller.signal });
    setTimeout(() => controller.abort(new Error('cancelled')), 20);
    await assert.rejects(second, /cancelled/);
    assert.equal((await first).status, 'risky');
    assert.equal(smtp.connections(), 1, 'the aborted check never connected');
  } finally {
    await smtp.close();
  }
});
