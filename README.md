# mailpeek

[![npm version](https://img.shields.io/npm/v/mailpeek.svg)](https://www.npmjs.com/package/mailpeek)
[![license](https://img.shields.io/npm/l/mailpeek.svg)](https://github.com/CodeMode365/mailpeek/blob/HEAD/LICENSE)
[![node](https://img.shields.io/node/v/mailpeek.svg)](https://nodejs.org)

Privacy-first email verification for Node.js, with no runtime dependencies.

**[Documentation](https://codemode365.github.io/mailpeek/)** · **[Playground](https://codemode365.github.io/mailpeek/playground)** · **[GitHub](https://github.com/CodeMode365/mailpeek)** · **[Issues](https://github.com/CodeMode365/mailpeek/issues)** · **[Changelog](https://github.com/CodeMode365/mailpeek/blob/HEAD/CHANGELOG.md)** · **[Contributing](https://github.com/CodeMode365/mailpeek/blob/HEAD/CONTRIBUTING.md)** · **[Security](https://github.com/CodeMode365/mailpeek/blob/HEAD/SECURITY.md)**

- **Syntax**, including internationalized domains
- **DNS**: domain existence, MX records, null MX, implicit MX, and the company hosting the mail
- **Address signals**: disposable domains (bundled open dataset), free providers, role-based addresses, and typo suggestions
- **Explainable score**: a verdict, per-check statuses and every rule that contributed points
- **Batch checks**: shared DNS cache, bounded concurrency, progress and cancellation
- **Mailbox** (opt-in): a conservative SMTP probe with STARTTLS that never sends a message
- **Public info** (opt-in): a Gravatar lookup, or your own providers

By default mailpeek only makes DNS queries. It reports `unknown` whenever the evidence is inconclusive and never calls a mailbox valid without proof. It sends no telemetry and stores no addresses.

The [documentation site](https://codemode365.github.io/mailpeek/) has guides, the API reference and live demos that run mailpeek in your browser. For AI coding agents there is [`llms.txt`](https://codemode365.github.io/mailpeek/llms.txt) and an [MCP server](https://codemode365.github.io/mailpeek/ai), `mailpeek-mcp`.

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [What can be verified](#what-can-be-verified)
- [API](#api)
- [Results](#results)
- [Scoring](#scoring)
- [Address signals](#address-signals)
- [DNS](#dns)
- [Batch checks](#batch-checks)
- [SMTP mailbox probe](#smtp-mailbox-probe)
- [Public intelligence](#public-intelligence)
- [Privacy and security](#privacy-and-security)
- [Configuration](#configuration)
- [Errors](#errors)
- [Examples](#examples)
- [Benchmarks](#benchmarks)
- [Package size](#package-size)
- [Limitations](#limitations)
- [Contributing](#contributing)

## Install

```sh
npm install mailpeek
```

Requires Node.js 20.19 or later. The package is ESM; `require('mailpeek')` also works, through Node's native `require(esm)`.

## Quick start

```ts
import { verifyEmail } from 'mailpeek';

const result = await verifyEmail('jane@gmial.com');

result.verdict;                       // 'risky'
result.score;                         // 0 (rule-based, not a probability)
result.analysis.suggestions[0].email; // 'jane@gmail.com' (a suggestion; the address is never rewritten)
result.reasons;                       // every rule that applied, with its points
```

For more than a one-off check, create one `MailPeek` instance and reuse it, so DNS answers are cached between checks:

```ts
import { MailPeek } from 'mailpeek';

const mailpeek = new MailPeek();
const one = await mailpeek.check('jane@example.org');
const many = await mailpeek.checkMany(addresses, { onProgress: (done, total) => console.log(`${done}/${total}`) });
```

Offline helpers need no network at all:

```ts
import { validateEmail, suggestDomainCorrection, checkRoleBased, checkDisposable } from 'mailpeek';

validateEmail('a@b.co');                    // { valid: true, normalized, local, domain }
suggestDomainCorrection('jane@hotmial.com'); // { domain, suggestions: [{ domain: 'hotmail.com', confidence: 'high', ... }] }
checkRoleBased('support@acme.com');          // { roleBased: true, role: 'support' }
await checkDisposable('x@mailinator.com');   // { disposable: true, matched: 'mailinator.com', source: 'dataset' }
```

## What can be verified

Email verification answers two different questions, and mailpeek keeps them apart.

**Can the domain receive mail?** This is domain verification. Syntax and DNS answer it reliably: the domain exists, it publishes MX records (or an A/AAAA record as an implicit MX), and its mail hosts resolve. A null MX (RFC 7505), a missing domain (NXDOMAIN) or a domain without any mail records means mail cannot be delivered. This is the default check and needs only DNS.

**Does this mailbox exist?** This is mailbox verification. Only the domain's mail server knows, and it does not have to tell you. The optional SMTP probe asks the server whether it would accept the recipient, without sending a message. Acceptance is good evidence but not proof: many servers accept every address (catch-all) and bounce later, others hide the answer behind greylisting or block unknown senders. The best mailbox verdict is therefore `likely_deliverable`, never "deliverable".

Without the SMTP probe, a healthy domain gets the verdict `unknown`: DNS cannot tell whether `jane@` exists.

## API

### Functions

| Function | Network | Returns |
| --- | --- | --- |
| `validateEmail(email)` (alias of `validate`) | none, synchronous | `SyntaxResult` |
| `verifyEmail(email, options?)` | DNS, plus anything enabled in `options` | `CheckResult` |
| `verifyDomain(domainOrEmail, options?)` | DNS, plus TCP if `enableTCP` | `DomainVerification` |
| `verifyBatch(emails, options?)` | as `verifyEmail` | `CheckResult[]`, in input order |
| `checkDisposable(domainOrEmail, options?)` | none | `DisposableResult` |
| `checkRoleBased(email, options?)` | none, synchronous | `RoleResult` |
| `suggestDomainCorrection(domainOrEmail)` | none, synchronous | `SuggestionResult` |
| `getProviderInfo(domainOrEmail, options?)` | DNS | `ProviderInfo` |

`options` accepts the [configuration](#configuration) options; `verifyEmail` also takes `signal`, and `verifyBatch` takes `signal`, `concurrency` and `onProgress`. Each call creates a fresh `MailPeek`, so nothing is shared between calls.

### The `MailPeek` class

| Method | Network | Returns |
| --- | --- | --- |
| `validate(email)` | none, synchronous | `SyntaxResult` |
| `check(email, { signal }?)` | DNS, plus whatever is enabled | `CheckResult` |
| `checkMany(emails, { concurrency, onProgress, signal }?)` | as `check` | `CheckResult[]`, in input order |
| `verifyDomain(domainOrEmail)` | DNS, plus TCP if `enableTCP` | `DomainVerification` |
| `checkDisposable(domainOrEmail)` | none | `DisposableResult` |
| `getProviderInfo(domainOrEmail)` | DNS | `ProviderInfo` |
| `checkMX(email)` | DNS | `MxResult` |
| `checkDomain(email)` | DNS | `DomainResult` |
| `checkServer(email)` | DNS, plus TCP if `enableTCP` | `ServerResult` |
| `checkMailbox(email, { signal }?)` | DNS and SMTP | `MailboxResult` |
| `getPublicInfo(email)` | HTTPS to the providers | `IntelligenceResult` |
| `clearCache()` | none | empties the DNS cache and the SMTP catch-all and backoff state |
| `getCacheStats()` | none | `{ entries, maxEntries, hits, misses, deduplicated, evictions }` |

All methods accept `unknown` input. Except for the cases below, they never throw: failures are returned as `error: { code, message }` on the result.

- The constructor throws a `TypeError` for invalid options.
- `check()`, `checkMany()` and `checkMailbox()` reject with the signal's reason when their `AbortSignal` fires.
- `checkMany()` rejects with `MailPeekError` code `BATCH_TOO_LARGE` when the input exceeds `maxBatchSize`, and with a `TypeError` for an invalid `concurrency`.

Calling `checkMailbox()` or `getPublicInfo()` directly counts as opting in, so they run even when `enableSMTP` or `enableIntelligence` is off. Those flags only decide what `check()` and `checkMany()` include.

### Subpath imports

| Import | Contents |
| --- | --- |
| `mailpeek` | everything above |
| `mailpeek/disposable` | `isDisposableDomain(domain)`, `DISPOSABLE_SET`, `DISPOSABLE_SOURCE`: the bundled dataset, synchronous |
| `mailpeek/gravatar` | `gravatar(options?)`: the Gravatar provider factory |

The main entry loads the disposable dataset, the SMTP client and the Gravatar provider lazily, on first use, so a bundle that never uses them never contains them.

## Results

`check()` returns one object with the verdict first and the evidence after it. This is a real run against `example.com`, which publishes a null MX:

```js
{
  email: 'jane@example.com',
  verdict: 'undeliverable',      // likely_deliverable | risky | undeliverable | unknown
  score: 0,                      // 0–100, or null with scoring: false
  checks: {                      // passed | failed | warning | unknown | not_checked
    syntax: 'passed', domain: 'passed', mx: 'failed', disposable: 'passed',
    roleBased: 'passed', typo: 'passed', smtp: 'not_checked'
  },
  reasons: [
    { code: 'syntax_valid', points: 10, message: 'Valid email syntax' },
    { code: 'domain_exists', points: 10, message: 'Domain exists in DNS' },
    { code: 'null_mx', points: 0, message: 'Domain publishes a null MX record: it accepts no mail' },
    { code: 'not_disposable', points: 0, message: 'Domain is not in the disposable-domain lists' }
  ],
  syntax: { valid: true, normalized: 'jane@example.com', local: 'jane', domain: 'example.com' },
  domain: {
    domain: 'example.com', exists: true, mxRecords: [], mx: [], hasMailServer: false,
    nullMx: true, implicitMx: false, provider: null,
    a: ['104.20.23.154', '172.66.147.243'], aaaa: ['2606:4700:10::6814:179a', '2606:4700:10::ac42:93f3']
  },
  server: { hosts: [], host: null, address: null, resolvable: false, reachable: false },
  mailbox: { status: 'invalid', confidence: 'high', reason: 'no_mail_server', catchAll: null, host: null, reply: null },
  analysis: { disposable: false, free: false, freeProvider: null, roleBased: false, role: null, suggestions: [] },
  intelligence: { gravatar: null, publicProfiles: [], sources: [] },
  overall: { status: 'invalid', score: 0, reason: 'no_mail_server' }
}
```

- `domain.mx` lists `{ exchange, priority }` sorted by priority. `domain.provider` names the company running the mail hosts, such as `{ name: 'Microsoft', kind: 'mailbox' }`.
- `mailbox` is the evidence about the mailbox itself: `status` (`valid`, `invalid`, `risky`, `unknown`), `confidence` (`high`, `medium`, `low`, `none`) and a `reason` (see [mailbox verdicts](#mailbox-verdicts)).
- `overall` is a compact summary of the mailbox evidence. It copies the mailbox verdict and adds a fixed score: valid 90, risky 50, invalid 0, unknown `null`. Prefer `verdict` and `score`.

## Scoring

The score is a sum of points from fixed rules, clamped to 0–100. It is not a probability, and it is only as good as the evidence: a DNS-only check of a healthy domain scores 50. Domain health is worth at most 50 points and mailbox evidence at most 40, so the highest possible score is 90. Unknown results add nothing and take nothing away. Only definite failures force the score to 0. Set `scoring: false` to omit `score` and `reasons`; `verdict` and `checks` are always present.

| Code | Points | Check status | When |
| --- | --- | --- | --- |
| `syntax_valid` | +10 | syntax `passed` | the address is syntactically valid |
| `invalid_syntax` | score 0 | syntax `failed` | the address is not valid; nothing else is checked |
| `domain_exists` | +10 | domain `passed` | DNS returned records or NODATA for the domain |
| `domain_not_found` | score 0 | domain `failed` | NXDOMAIN |
| `domain_unknown` | 0 | domain `unknown` | DNS timed out or failed (SERVFAIL, REFUSED…) |
| `mx_found` | +20 | mx `passed` | the domain publishes MX records |
| `implicit_mx` | +10 | mx `warning` | no MX records; mail falls back to the domain's A/AAAA |
| `null_mx` | score 0 | mx `failed` | the domain publishes a null MX: it accepts no mail |
| `no_mail_server` | score 0 | mx `failed` | no MX, A or AAAA records |
| `mx_unknown` | 0 | mx `unknown` | the MX lookup was inconclusive |
| `mail_host_resolves` | +10 | | a mail host resolves to an IP address |
| `mail_host_unresolved` | 0 | mx `warning` | no mail host resolves |
| `not_disposable` | 0 | disposable `passed` | not in the disposable lists |
| `disposable` | −40 | disposable `failed` | the domain, or a parent domain, is disposable |
| `disposable_not_checked` | 0 | disposable `not_checked` | detection disabled |
| `role_based` | −10 | roleBased `warning` | `support@`, `sales@`… |
| `typo_suspected` | −20 (high), −10 (medium) | typo `warning` | the domain looks like a typo of a popular one |
| `free_provider` | 0 | | free mailbox provider: information only |
| `smtp_not_checked` | 0 | smtp `not_checked` | the probe did not run (listed only when nothing failed) |
| `smtp_accepted` | +40 | smtp `passed` | recipient accepted, random address rejected |
| `smtp_accepted_unverified` | +20 | smtp `warning` | recipient accepted, catch-all status unknown |
| `smtp_catch_all` | +10 | smtp `warning` | the server accepts any address |
| `smtp_mailbox_full` | +10 | smtp `warning` | the mailbox exists but is full |
| `smtp_rejected` | score 0 | smtp `failed` | the server rejected the recipient, or no mail host resolved |
| `smtp_inconclusive` | 0 | smtp `unknown` | greylisting, blocks, timeouts and other unclear outcomes |

The verdict is decided in this order:

1. **`undeliverable`**: something definitely failed: syntax, NXDOMAIN, null MX, no mail records, or the recipient was rejected.
2. **`risky`**: nothing failed, but the domain is disposable, a typo is suspected, or the SMTP evidence is weak (catch-all, unverified acceptance, full mailbox).
3. **`likely_deliverable`**: nothing failed or looked risky, and the server accepted the recipient while rejecting a random address.
4. **`unknown`**: everything else, including every check without SMTP.

Role-based and free-provider addresses never change the verdict on their own.

### Mailbox verdicts

| Situation | status | confidence | reason |
| --- | --- | --- | --- |
| Bad syntax | invalid | high | `invalid_syntax` |
| Domain does not exist (NXDOMAIN) | invalid | high | `domain_not_found` |
| Null MX, or neither MX nor A/AAAA records | invalid | high | `no_mail_server` |
| RCPT rejected with code 5.1.1, 5.1.2, 5.1.3, 5.1.6, 5.1.10 or 5.2.1 | invalid | high | `mailbox_not_found` |
| RCPT rejected, and the wording says there is no such user | invalid | medium | `mailbox_not_found` |
| RCPT accepted, random address rejected | valid | medium | `accepted` |
| RCPT accepted, random address also accepted | risky | low | `catch_all` |
| RCPT accepted, catch-all status unknown | risky | low | `catch_all_unknown` |
| Mailbox full (552, 5.2.2) | risky | low | `mailbox_full` |
| Greylisted (4xx) | unknown | none | `greylisted` |
| Other 4xx, or 421 | unknown | none | `temporary_failure` |
| Policy, blocklist or sender rejection (5.7.x, spam, relay, "Sender address rejected"…) | unknown | none | `blocked` |
| Unclear 5xx, protocol or TLS error | unknown | none | `smtp_error` |
| Connection refused or timed out | unknown | none | `connection_failed` / `timeout` |
| Mail hosts resolve only to private or blocked addresses | unknown | none | `address_not_allowed` |
| DNS timeout, SERVFAIL or REFUSED | unknown | none | `dns_error` |
| SMTP not enabled | unknown | none | `not_checked` |

## Address signals

### Disposable domains

mailpeek bundles the [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) blocklist:

| | |
| --- | --- |
| License | CC0-1.0 (public domain dedication) |
| Commit | `dca9932d56b7a38a6337efe296c8838bf0562a87` |
| Retrieved | 2026-12-08 |
| Domains | 10,829 (free mailbox providers are removed when the list is generated) |

The same information is available at runtime as `DISPOSABLE_SOURCE` from `mailpeek/disposable`. A domain matches if it, or any parent domain, is listed: `inbox.mailinator.com` matches `mailinator.com`. The dataset is a separate chunk that loads on the first disposable check (about 5 ms and 1 MB of heap). It is never downloaded at runtime.

```ts
new MailPeek({
  disposable: {
    domains: ['burner.example'],  // added to the dataset; result source: 'custom'
    allow: ['tolerated.example'], // never reported as disposable, even if the dataset lists it
    bundled: false,               // use only your own list
  },
});
new MailPeek({ disposable: false }); // disable the check: analysis.disposable is null
```

**Updating the list.** New releases ship a regenerated dataset. To use a newer list without waiting for a release, download it on your own schedule and pass it in as `disposable.domains`. Maintainers regenerate the bundled file with `npm run update:disposable`, which pins the list to a commit, keeps only valid ASCII hostnames, removes free providers and refuses to write a suspiciously short list.

### Free providers and mail hosting

`analysis.free` and `freeProvider` (for example `'Gmail'`) come from a bundled list of 28 free mailbox services and their domains. The decision uses only the address's domain. Mail hosting says nothing about the account type: a company on Google Workspace has Google MX records but is not a free address.

`getProviderInfo()` and `domain.provider` report who runs the mail hosts, matched by MX host name. Examples are Google, Microsoft, Proton, Zoho and Fastmail (`kind: 'mailbox'`), Mimecast, Proofpoint and Cisco (`gateway`), Cloudflare Email Routing and ImprovMX (`forwarding`), and Amazon SES, Mailgun and SendGrid (`transactional`). An unknown host gives `null`.

```ts
await getProviderInfo('acme.example');
// { domain, free: false, freeProvider: null, mxProvider: { name: 'Google', kind: 'mailbox' },
//   mx: [...], mxCount: 2, implicitMx: false, nullMx: false, hasMailServer: true }
```

### Role-based addresses

Close to 70 local parts that usually name a team rather than a person (`admin`, `info`, `hello`, `noreply`, `sales`, `support`…) are flagged. `+tags` are ignored and matching is case-insensitive. Add your own with `rolePrefixes: ['dispatch', 'desk']`. Role-based addresses can be perfectly deliverable; the signal is a warning, not a failure.

### Typo suggestions

The domain's first label is compared with 115 popular mail domains using an edit distance that counts adjacent swaps as one edit (`gmial` → `gmail`). Mistyped TLDs that do not exist (`.con`, `.cmo`, `.nte`…) are corrected on any domain. Real TLDs that are frequent slips (`.co`, `.cm`, `.om` for `.com`) are corrected only towards popular providers. Short names need a closer match, so unrelated short domains are left alone.

Each suggestion has a `distance`, a `similarity` (0–1) and a `confidence`: `high` for one edit away from a popular domain, `medium` otherwise. At most three suggestions are returned, best first. mailpeek never changes the address: `email` and `syntax.normalized` always keep what was given.

## DNS

Each `MailPeek` has its own resolver (`node:dns/promises`, one try per query, timeout `dnsTimeout`) and its own cache.

- **Servers**: `dnsServers: ['1.1.1.1', '[2606:4700:4700::1111]:53']` uses those servers instead of the system's. Alternatively, pass any object with `resolveMx`, `resolve4` and `resolve6` as `resolver` (not both).
- **Caching**: answers are cached in an LRU of `cache.maxEntries` (default 1000). A and AAAA answers live for their record TTL, capped at `cache.ttl` (default 5 minutes). MX answers carry no TTL in Node's resolver, so they live for `cache.ttl`. NXDOMAIN and NODATA live for `cache.negativeTtl` (default 1 minute). Failures are never cached. `cache: false` disables caching.
- **Deduplication**: identical queries in flight share one network request, even with `cache: false`.
- **Invalidation**: `clearCache()` empties the cache and resets the counters. `getCacheStats()` reports `entries`, `hits`, `misses`, `deduplicated` and `evictions`.

DNS outcomes are classified, and only a definite answer counts as negative:

| DNS outcome | Result |
| --- | --- |
| NXDOMAIN | `exists: false`: the domain does not exist |
| NODATA (the name exists, no records of the type) | `exists: true` |
| SERVFAIL | inconclusive, `DNS_SERVFAIL` |
| REFUSED | inconclusive, `DNS_REFUSED` |
| Timeout | inconclusive, `DNS_TIMEOUT` |
| Anything else | inconclusive, `DNS_ERROR` |

Implicit MX follows RFC 5321 §5.1: the domain's own A/AAAA records are used only when the MX query returned NODATA. A failed MX query is never read as "no MX". A null MX (a single `0 .` record, RFC 7505) means the domain accepts no mail. MX names that are not valid host names, such as IP literals or `localhost`, are ignored, and at most 10 mail hosts are considered per domain.

## Batch checks

```ts
const results = await mailpeek.checkMany(emails, {
  concurrency: 10,                                     // default: maxConcurrency (5)
  onProgress: (completed, total) => bar.update(completed / total),
  signal: AbortSignal.timeout(60_000),
});
```

- **Order**: results come back in input order, whatever finishes first.
- **Isolation**: each address is checked on its own. A failure, even an internal one, becomes that address's result and never affects the others.
- **Shared work**: all checks share one DNS cache, and concurrent lookups of the same domain share one query. 5,000 addresses at 50 domains need 250 DNS queries instead of 25,000 (see [benchmarks](#benchmarks)).
- **Cancellation**: aborting rejects at once with the signal's reason, schedules nothing new, and closes open SMTP connections.
- **Limits**: inputs larger than `maxBatchSize` (default 10,000) are rejected before any work starts. Any iterable is accepted.

## SMTP mailbox probe

Off by default. Enable it with `enableSMTP: true`, or call `checkMailbox()`.

1. mailpeek resolves the domain's mail hosts and checks every address against the [network policy](#privacy-and-security). It connects to the validated IP address, never to a name that could be resolved again, and tries the next host, up to 2 in total, only if the connection fails.
2. It sends `EHLO`, falling back to `HELO` only if `EHLO` is rejected with a 5xx code.
3. If the server offers STARTTLS, it upgrades the connection, discards anything received before the handshake and sends `EHLO` again (RFC 3207). If the server answers STARTTLS with an error such as 454, the session continues in plain text.
4. It sends `MAIL FROM:<>` (or your `mailFrom`) and `RCPT TO:<address>`.
5. If the recipient is accepted, it sends one `RCPT TO` for a random address at the same domain to detect a catch-all server. The answer is reused for that domain for 30 minutes, or 5 minutes if it was inconclusive.
6. It sends `QUIT`, waits up to 2 seconds for the reply and closes the connection.

It never sends `DATA`, `VRFY`, `EXPN` or `AUTH`, so no message is ever delivered.

**Politeness.**

- At most `maxSmtpConnectionsPerHost` sessions (default 2) are open to any one host at a time. A slot is freed only when the connection has closed.
- A host that refuses the session is left alone for 10 minutes: further checks return the stored result with error `SMTP_SKIPPED`. Refusals include a 421 reply, a banner other than 220, a rejected `EHLO` or `MAIL FROM`, and a policy block.
- On a 421 reply, mailpeek closes the connection without `QUIT`, as RFC 5321 requires.
- Greylisted and deferred replies are not retried.
- mailpeek does nothing to get around rate limits or blocks. Refusals are reported as `unknown`, never as `invalid`.

## Public intelligence

```ts
import { MailPeek } from 'mailpeek';
import { gravatar } from 'mailpeek/gravatar';

const mailpeek = new MailPeek({ providers: [gravatar({ apiKey: process.env.GRAVATAR_KEY })] });
const info = await mailpeek.getPublicInfo('jane@example.com');
// {
//   gravatar: { hash, profileUrl, avatarUrl, displayName, location, jobTitle, company, description },
//   publicProfiles: [{ source: 'gravatar', service: 'github', url, label, verified: true, confidence: 'high' }],
//   sources: [{ provider: 'gravatar', status: 'found', url, confidence: 'high' }]
// }
```

Gravatar receives only the SHA-256 hash of the lower-cased address. It matches the exact address, and Gravatar verifies that the owner controls it, so a match has `high` confidence. The name, company and other profile fields are self-reported. Verified accounts have `high` confidence. Links the owner added themselves have `medium` confidence and are only returned with an API key. Without a key, Gravatar allows about 100 requests per hour.

To add a source, write a provider:

```ts
const directory = {
  name: 'directory',
  async lookup(email, { fetch, signal }) {
    const res = await fetch(`https://directory.example/api?email=${encodeURIComponent(email)}`, { signal });
    if (res.status === 404) return { status: 'not_found' };
    const p = await res.json();
    return {
      status: 'found',
      url: p.url,
      confidence: 'medium',
      profiles: [{ source: 'directory', service: 'website', url: p.url, name: p.name, verified: false, confidence: 'medium' }],
    };
  },
};
new MailPeek({ providers: [gravatar(), directory] });
```

To report a structured failure, a provider throws `new MailPeekError('RATE_LIMITED', '...')`. Any other error is reported as `PROVIDER_ERROR`. Providers run independently, and a failing provider never affects the others.

## Privacy and security

**What leaves your machine.**

- **DNS**: by default, `check()` makes DNS queries only, for the address's domain and its mail hosts, to your configured resolver.
- **SMTP**: runs only with `enableSMTP: true` or `checkMailbox()`, and talks only to the domain's own validated mail hosts. The address is sent to that server in `RCPT TO`.
- **HTTPS**: the address reaches a third party only with `enableIntelligence: true` or `getPublicInfo()`.
- **Nothing else**: there is no telemetry and no tracking, and the disposable dataset is bundled, so nothing is downloaded at runtime.

**What is kept.** Caches are keyed by domain and mail-host names only: DNS answers, catch-all status per domain and backoff per host. No address is stored after a check returns, and nothing is written to disk. mailpeek does not log; it writes nothing to the console.

**Network policy.** SMTP and TCP connections go only to the IP addresses of validated mail hosts, and only if those addresses pass the policy.

- **Blocked by default**: private, loopback, link-local, shared (CGNAT), documentation, benchmarking, multicast and reserved ranges.
- **IPv4**: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` (including cloud metadata endpoints), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24` and `224.0.0.0/3`.
- **IPv6**: `::/96` (including `::1`), `64:ff9b::/96`, `64:ff9b:1::/48`, `100::/64`, `2001::/23`, `2001:db8::/32`, `2002::/16`, `fc00::/7`, `fe80::/10`, `fec0::/10` and `ff00::/8`.
- **IPv4-mapped IPv6**: addresses such as `::ffff:127.0.0.1` are checked against the IPv4 ranges.

The policy can be changed in two ways:

- `blockedNetworks: ['203.0.113.0/24', '2001:db8::1']` adds ranges or single addresses.
- `allowPrivateNetworks: true` lifts the default blocks. It is meant for tests against local servers.

Each address is checked after resolution, and the connection goes to that exact address. A host name is never re-resolved, so DNS rebinding cannot redirect a connection.

**Resource limits.**

- Every DNS query, TCP connect, SMTP reply, TLS handshake and HTTP request has a timeout.
- SMTP replies are limited to 16 KB and 100 lines.
- Input longer than 1024 characters is rejected before parsing.
- Batches are bounded by `maxBatchSize` and `concurrency`, and SMTP sessions by the per-host limit.

**Injection.** Addresses are validated before any network use, so CR/LF cannot reach an SMTP session. `heloName` and `mailFrom` are validated when the instance is created.

**Lawful use.** Checking addresses can be regulated (GDPR, CAN-SPAM, provider terms). Check only addresses you have a legitimate reason to check, and only at a rate the receiving servers accept. mailpeek checks only the addresses you give it; apart from the single catch-all probe, it never generates recipients.

## Configuration

| Option | Default | Meaning |
| --- | --- | --- |
| `timeout` | `5000` | ms for each TCP connect, SMTP reply, TLS handshake and HTTP request |
| `dnsTimeout` | `3000` | ms for each DNS query |
| `dnsServers` | system | DNS servers to query; cannot be combined with `resolver` |
| `resolver` | `node:dns/promises` | any object with `resolveMx`, `resolve4` and `resolve6` |
| `cache` | `{ maxEntries: 1000, ttl: 300000, negativeTtl: 60000 }` | DNS cache, or `false` |
| `enableTCP` | `false` | `check()`, `checkServer()` and `verifyDomain()` connect to port 25 |
| `enableSMTP` | `false` | `check()` runs the SMTP mailbox probe |
| `enableIntelligence` | `false` | `check()` queries the intelligence providers |
| `disposable` | bundled dataset | `{ bundled, domains, allow }`, or `false` |
| `rolePrefixes` | none | extra role-based local parts |
| `scoring` | `true` | compute `score` and `reasons` |
| `maxConcurrency` | `5` | addresses `checkMany()` checks at once |
| `maxBatchSize` | `10000` | largest batch `checkMany()` accepts |
| `heloName` | `os.hostname()` | EHLO name; use a FQDN with matching reverse DNS |
| `mailFrom` | `''` | MAIL FROM address; `''` sends the null sender `<>` |
| `starttls` | `true` | upgrade SMTP sessions with STARTTLS when offered |
| `detectCatchAll` | `true` | probe a random address once per domain |
| `maxSmtpConnectionsPerHost` | `2` | simultaneous SMTP sessions per mail host |
| `allowPrivateNetworks` | `false` | allow connections to private and reserved addresses |
| `blockedNetworks` | none | extra CIDR ranges or addresses never connected to |
| `smtpPort` | `25` | change only for testing |
| `providers` | `[gravatar()]` | intelligence providers; Gravatar is loaded on first use |
| `fetch` | global `fetch` | the fetch that providers use |

## Errors

Errors on results have the shape `{ code, message }`:

| Code | Meaning |
| --- | --- |
| `INVALID_INPUT` | the input is not a valid address or domain |
| `DNS_TIMEOUT`, `DNS_SERVFAIL`, `DNS_REFUSED`, `DNS_ERROR` | inconclusive DNS |
| `CONNECTION_REFUSED`, `CONNECTION_TIMEOUT`, `CONNECTION_ERROR` | the TCP connection failed |
| `ADDRESS_NOT_ALLOWED` | the mail hosts resolve only to blocked addresses |
| `SMTP_TIMEOUT`, `SMTP_ERROR`, `TLS_ERROR` | the SMTP session failed |
| `SMTP_SKIPPED` | the host refused a session recently and was not contacted |
| `HTTP_ERROR`, `RATE_LIMITED`, `TIMEOUT`, `PROVIDER_ERROR` | an intelligence provider failed |
| `BATCH_TOO_LARGE` | thrown by `checkMany()` as a `MailPeekError` |
| `INTERNAL_ERROR` | an unexpected error, contained to one result |

## Examples

The [`examples/`](https://github.com/CodeMode365/mailpeek/tree/HEAD/examples) folder in the repository has three scripts. Run `npm run build` first.

- `basic.mjs`: offline helpers and a DNS-only check
- `batch.mjs`: a batch with progress, a time limit and cache statistics
- `smtp.mjs`: the opt-in mailbox probe

## Benchmarks

`npm run bench` builds the package and runs [`benchmarks/run.mjs`](https://github.com/CodeMode365/mailpeek/blob/HEAD/benchmarks/run.mjs) offline. DNS answers come from an in-memory resolver with simulated latency. The results below are from Node 22.21.1 on Linux x64 (WSL2, a modest laptop):

| Operation | Result |
| --- | --- |
| `validate()`, mixed valid and invalid input | 770,000 ops/s |
| `suggestDomainCorrection()` | 157,000 ops/s |
| `isDisposableDomain()` | 777,000 ops/s |
| Disposable dataset, first load | 5 ms, 0.9 MB heap |
| `check()` with a warm DNS cache | 27,000 ops/s |
| 5,000 addresses at 50 domains, 2 ms per DNS query, concurrency 20, shared cache | 192 ms, 250 DNS queries |
| The same with `cache: false` | 1,352 ms, 25,000 DNS queries |

Figures vary by about 20% between runs. Real checks are bound by network latency, not CPU.

## Package size

Measured with `npm run size`: `dist/` bundled and minified with esbuild, then gzipped.

| Part | min | min+gz |
| --- | --- | --- |
| Core: syntax, DNS, scoring, signals, batch, `MailPeek` | 26.6 KB | 10.8 KB |
| SMTP client (lazy chunk) | 7.6 KB | 3.3 KB |
| Gravatar provider (lazy chunk) | 1.8 KB | 0.9 KB |
| Disposable dataset (lazy chunk) | 154.3 KB | 60.6 KB |
| npm tarball (58 files) | | 110.2 KB packed, 317.5 KB unpacked |

The dataset accounts for most of the tarball. There are no runtime dependencies: only `node:dns/promises`, `node:net`, `node:tls`, `node:crypto`, `node:url` and `node:os` are used.

## Limitations

- **Port 25 is often blocked.** Most home ISPs and cloud providers block outbound port 25. When it is blocked, SMTP and TCP checks time out and return `unknown`. Run them from a host that is allowed to send mail.
- **Large providers hide mailbox existence.** Yahoo, AOL and many corporate gateways accept every recipient (`catch_all`). Others greylist or block unknown senders. Gmail rejects unknown users, but may rate-limit you.
- **An accepted RCPT is not proof of delivery**, which is why the best mailbox verdict is `valid` with `medium` confidence.
- **Reverse DNS matters.** Servers may refuse a probe from an IP whose reverse DNS does not match `heloName`. The refusal is reported as `blocked` or `unknown`.
- **TLS is opportunistic.** STARTTLS protects the session from passive eavesdropping, but certificates are not verified, so an active attacker on the path could intercept it.
- **No DNSSEC validation.** Node's resolver does not expose DNSSEC status, so mailpeek cannot report it. Use a validating resolver if you need that guarantee.
- **MX TTLs are not available.** Node's resolver does not return TTLs for MX records, so MX answers are cached for `cache.ttl`.
- **Datasets age.** The disposable, free-provider, MX-provider and role lists are snapshots. New disposable services appear daily; pass your own list to stay current.
- **Syntax rules are practical.** Quoted local parts (`"a b"@x.com`), non-ASCII local parts (RFC 6531), IP-literal domains and single-label domains are rejected. Internationalized domains are accepted and converted to punycode.
- **Slow resolvers.** If your DNS server is slow to answer for names that do not exist, raise `dnsTimeout` or set `dnsServers`. A timeout is reported as inconclusive, never as "does not exist".

## Contributing

Contributions are welcome: bug reports, fixes, new provider or role entries, and documentation.

- Read the [contributing guide](https://github.com/CodeMode365/mailpeek/blob/HEAD/CONTRIBUTING.md) for setup, project layout, conventions and the pull request checklist.
- Report bugs and ask for features in [GitHub issues](https://github.com/CodeMode365/mailpeek/issues). Never post real email addresses.
- Report security problems privately, as described in the [security policy](https://github.com/CodeMode365/mailpeek/blob/HEAD/SECURITY.md).
- See what changed in each version in the [changelog](https://github.com/CodeMode365/mailpeek/blob/HEAD/CHANGELOG.md).

Quick start for contributors (Node.js 22.18 or later):

```sh
git clone https://github.com/CodeMode365/mailpeek.git
cd mailpeek
npm ci
npm test            # offline: mocked DNS, local DNS and SMTP servers, mocked fetch
npm run typecheck
npm run build && npm run test:dist
```

## License

[MIT](https://github.com/CodeMode365/mailpeek/blob/HEAD/LICENSE). The bundled disposable-domain list is CC0-1.0.
