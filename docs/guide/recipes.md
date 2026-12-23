---
title: Recipes
description: Complete examples — validating a sign-up form without blocking good addresses, cleaning a list into a CSV, and testing your code offline with a fake DNS resolver.
---

# Recipes

## Sign-up form

The goal of checking an address at sign-up is to catch mistakes, not to judge people. Three rules follow from what mailpeek [can verify](/guide/concepts):

- **Reject only `undeliverable`.** Bad syntax, a domain that does not exist, a domain that accepts no mail.
- **Ask to confirm on `risky`.** A suspected typo, a disposable domain, weak SMTP evidence. Show the suggestion and let the user decide.
- **Accept `unknown` and `likely_deliverable`.** Without SMTP, every healthy domain is `unknown`. Blocking it would block most real addresses.

```ts
// signup-email.ts
import { MailPeek, suggestDomainCorrection, validateEmail, type CheckResult } from 'mailpeek';

// One instance for the whole process: DNS answers are cached between sign-ups.
const mailpeek = new MailPeek({ dnsTimeout: 2000 });

/** Inline hint while the user types. Offline and synchronous, so it can run on every keystroke. */
export function typoHint(input: string): string | null {
  if (!validateEmail(input).valid) return null; // don't comment on half-typed addresses
  const best = suggestDomainCorrection(input).suggestions[0];
  return best?.email ? `Did you mean ${best.email}?` : null;
}

export type EmailDecision =
  | { action: 'accept'; email: string }
  | { action: 'confirm'; email: string; message: string; suggestion: string | null }
  | { action: 'reject'; message: string; suggestion: string | null };

/** Decision on submit. Rejects only definite failures; inconclusive evidence never blocks a sign-up. */
export async function decideEmail(input: unknown): Promise<EmailDecision> {
  const syntax = validateEmail(input);
  if (!syntax.valid) return { action: 'reject', message: 'Enter a valid email address.', suggestion: null };
  const email = syntax.normalized;

  let result: CheckResult;
  try {
    result = await mailpeek.check(email, { signal: AbortSignal.timeout(4000) });
  } catch {
    // check() only rejects when the signal fires: out of time, no evidence either way.
    return { action: 'accept', email };
  }

  const suggestion = result.analysis.suggestions[0]?.email ?? null;
  switch (result.verdict) {
    case 'undeliverable':
      return {
        action: 'reject',
        message: suggestion ? `This address cannot receive mail. Did you mean ${suggestion}?` : 'This address cannot receive mail.',
        suggestion,
      };
    case 'risky':
      // Disposable domains, suspected typos and weak SMTP evidence end up here.
      // Reject disposable addresses instead if your policy requires a permanent one.
      return {
        action: 'confirm',
        email,
        message: suggestion
          ? `Did you mean ${suggestion}?`
          : result.analysis.disposable
            ? 'This looks like a temporary address. Use it anyway?'
            : 'We could not confirm this address. Use it anyway?',
        suggestion,
      };
    case 'unknown':
    case 'likely_deliverable':
      return { action: 'accept', email };
  }
}
```

Wire it into a route handler. This one uses the standard `Request`/`Response` API, as in Next.js route handlers, Hono or Remix; the same logic fits Express or Fastify:

```ts
// app/api/signup/route.ts
import { decideEmail } from './signup-email';

const field = (body: unknown, name: string): unknown =>
  typeof body === 'object' && body !== null && name in body ? (body as Record<string, unknown>)[name] : undefined;

export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  const decision = await decideEmail(field(body, 'email'));

  if (decision.action === 'reject') return Response.json(decision, { status: 422 });
  // Ask once; the form re-submits with `confirmed: true` after the user agrees.
  if (decision.action === 'confirm' && field(body, 'confirmed') !== true) return Response.json(decision);

  // Create the account with decision.email here.
  return Response.json({ ok: true, email: decision.email }, { status: 201 });
}
```

Notes:

- `typoHint()` can run in the browser too, if you bundle the offline helpers. Never trust it on its own: decide on the server.
- The 4-second signal bounds the whole check. On timeout the address is accepted, because no evidence is not negative evidence.
- Confirm the address the usual way afterwards, with a link sent to it. Verification reduces bounces; it does not prove ownership.

## Cleaning a list

Read one address per line, check them all with a shared cache, and write `email,verdict,score` to a CSV:

```ts
// clean-list.ts — node clean-list.ts emails.txt results.csv
import { readFile, writeFile } from 'node:fs/promises';
import { MailPeek, type CheckResult } from 'mailpeek';

const [input = 'emails.txt', output = 'results.csv'] = process.argv.slice(2);

const emails = (await readFile(input, 'utf8'))
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '');

const mailpeek = new MailPeek({ maxBatchSize: 50_000 });
const results = await mailpeek.checkMany(emails, {
  concurrency: 10,
  onProgress: (done, total) => process.stderr.write(`\r${done}/${total}`),
  signal: AbortSignal.timeout(15 * 60_000), // the whole batch; rejects with a TimeoutError
});
process.stderr.write('\n');

// Quote fields for CSV, and stop spreadsheets from reading a value as a formula.
const csv = (value: string | number | null): string => {
  let s = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const row = (r: CheckResult): string => [r.email, r.verdict, r.score].map(csv).join(',');
await writeFile(output, ['email,verdict,score', ...results.map(row)].join('\n') + '\n');

const counts: Record<string, number> = {};
for (const r of results) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
console.log(counts, mailpeek.getCacheStats());
```

Notes:

- The guard against formulas matters: `=`, `+`, `-` and `@` are all legal at the start of a local part.
- `maxBatchSize` defaults to 10,000. For bigger files raise it as above, or split the input into chunks and append each chunk's rows, so a timeout or crash does not lose finished work.
- With `enableSMTP: true` the same script also gathers mailbox evidence. Expect it to be much slower, keep `concurrency` modest, and read [SMTP mailbox probe](/guide/smtp) first.
- Run it with Node 22.18 or later, which runs TypeScript files directly, or compile it first.

## Testing without the network

Pass your own `resolver` to make checks deterministic and offline. A resolver is any object with `resolveMx`, `resolve4` and `resolve6`. Report NXDOMAIN by throwing an error with `code: 'ENOTFOUND'`, and "the name exists but has no records of this type" (NODATA) with `code: 'ENODATA'`, exactly as `node:dns` does:

```ts
// fake-dns.test.ts — node --test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MailPeek, type DnsResolver, type MxRecord } from 'mailpeek';

interface Zone {
  [name: string]: { mx?: MxRecord[]; a?: string[]; aaaa?: string[] };
}

// The error codes node:dns uses: ENOTFOUND is NXDOMAIN, ENODATA is "name exists, no such records".
const dnsError = (code: string, name: string) => Object.assign(new Error(`${code} ${name}`), { code });

function fakeResolver(zone: Zone): DnsResolver {
  const answer = async <T>(name: string, type: 'mx' | 'a' | 'aaaa'): Promise<T[]> => {
    const entry = zone[name];
    if (!entry) throw dnsError('ENOTFOUND', name);
    const records = entry[type];
    if (!records) throw dnsError('ENODATA', name);
    return records as T[];
  };
  return {
    resolveMx: (name) => answer<MxRecord>(name, 'mx'),
    resolve4: (name) => answer<string>(name, 'a'),
    resolve6: (name) => answer<string>(name, 'aaaa'),
  };
}

const mailpeek = new MailPeek({
  resolver: fakeResolver({
    'acme.example': { mx: [{ exchange: 'mx.acme.example', priority: 10 }] },
    'mx.acme.example': { a: ['192.0.2.10'] },
    'nomail.example': { mx: [{ exchange: '', priority: 0 }] }, // null MX (RFC 7505)
  }),
});

test('a healthy domain is unknown without SMTP', async () => {
  const r = await mailpeek.check('jane@acme.example');
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.score, 50);
  assert.equal(r.checks.mx, 'passed');
});

test('a missing domain is undeliverable', async () => {
  const r = await mailpeek.check('jane@gone.example');
  assert.equal(r.verdict, 'undeliverable');
  assert.equal(r.mailbox.reason, 'domain_not_found');
});

test('a null MX accepts no mail', async () => {
  const r = await mailpeek.check('jane@nomail.example');
  assert.equal(r.verdict, 'undeliverable');
  assert.equal(r.domain.nullMx, true);
});
```

Other outcomes to simulate:

- **Inconclusive DNS.** Throw `code: 'ESERVFAIL'`, `'EREFUSED'` or `'ETIMEOUT'`; the result has `domain.hasMailServer: null` and the verdict `unknown`, or `risky` if the domain is disposable or looks like a typo.
- **A slow resolver.** Return a promise that never settles; the check gives up after `dnsTimeout` with `DNS_TIMEOUT`.
- **Implicit MX.** Give the domain `a` records and no `mx`.

The documentation address `192.0.2.10` is fine here: the network policy only applies to TCP and SMTP connections, which this test never makes. To test SMTP against a local server, use `allowPrivateNetworks: true` and `smtpPort`.
