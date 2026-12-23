---
title: API
description: Every exported function, every MailPeek method, the subpath imports and MailPeekError, with signatures, network use, return types and examples.
---

# API

```ts
import {
  MailPeek,
  MailPeekError,
  validateEmail, // alias: validate
  verifyEmail,
  verifyDomain,
  verifyBatch,
  checkDisposable,
  checkRoleBased,
  suggestDomainCorrection,
  getProviderInfo,
} from 'mailpeek';
```

All result and option types are exported as types from `mailpeek`; see [types](/reference/types).

## Conventions

- **Any input.** Every function and method accepts `unknown` input. Invalid input gives a result that says so; it never throws.
- **Errors on results.** Failures are returned as `error: { code, message }` on the result. See [errors](/reference/errors) for the few cases that throw or reject.
- **Opt-in network.** By default only DNS is used. TCP, SMTP and HTTPS run only when enabled, or when you call `checkMailbox()` or `getPublicInfo()` directly.

## Functions

The one-off helpers below create a fresh `MailPeek` on each call, so nothing (DNS cache included) is shared between calls. For repeated checks, create one [`MailPeek`](#the-mailpeek-class) and reuse it.

| Function | Network | Returns |
| --- | --- | --- |
| [`validateEmail(email)`](#validateemail) | none, synchronous | `SyntaxResult` |
| [`verifyEmail(email, options?)`](#verifyemail) | DNS, plus anything enabled in `options` | `CheckResult` |
| [`verifyDomain(domainOrEmail, options?)`](#verifydomain) | DNS, plus TCP if `enableTCP` | `DomainVerification` |
| [`verifyBatch(emails, options?)`](#verifybatch) | as `verifyEmail` | `CheckResult[]`, in input order |
| [`checkDisposable(domainOrEmail, options?)`](#checkdisposable) | none | `DisposableResult` |
| [`checkRoleBased(email, options?)`](#checkrolebased) | none, synchronous | `RoleResult` |
| [`suggestDomainCorrection(domainOrEmail)`](#suggestdomaincorrection) | none, synchronous | `SuggestionResult` |
| [`getProviderInfo(domainOrEmail, options?)`](#getproviderinfo) | DNS | `ProviderInfo` |

### validateEmail

```ts
function validateEmail(email: unknown): SyntaxResult;
function validate(email: unknown): SyntaxResult; // same function
```

Checks syntax only. Pure, synchronous, no network. Trims the input, lower-cases the domain and converts it to punycode. Rejects input over 1024 characters, local parts over 64 characters, quoted and non-ASCII local parts, IP-literal and single-label domains.

```ts
validateEmail('Jane@Bücher.de');
// { valid: true, normalized: 'Jane@xn--bcher-kva.de', local: 'Jane', domain: 'xn--bcher-kva.de' }

validateEmail('jane@');
// { valid: false, normalized: null, local: null, domain: null, reason: 'invalid_domain' }
```

### verifyEmail

```ts
function verifyEmail(email: unknown, options?: MailPeekOptions & CheckOptions): Promise<CheckResult>;
```

Full check of one address: syntax, DNS, address signals, score and verdict, plus TCP, SMTP and public intelligence if enabled in `options`. Accepts every [configuration option](/reference/configuration) plus `signal`. Rejects only with the signal's reason when the signal aborts.

```ts
const result = await verifyEmail('jane@example.org', { signal: AbortSignal.timeout(5000) });
result.verdict; // 'likely_deliverable' | 'risky' | 'undeliverable' | 'unknown'
```

See [results](/guide/results).

### verifyDomain

```ts
function verifyDomain(domain: unknown, options?: MailPeekOptions): Promise<DomainVerification>;
```

Domain-level checks only: DNS, mail hosts, disposable and free-provider status, typo suggestions. Accepts a domain or an address. No mailbox is contacted; with `enableTCP: true` it also opens a TCP connection to the first allowed mail host.

```ts
const d = await verifyDomain('jane@acme.example');
d.valid;       // the input contains a valid domain
d.acceptsMail; // true, false, or null when DNS was inconclusive
d.dns.mx;      // [{ exchange, priority }]
```

### verifyBatch

```ts
function verifyBatch(emails: Iterable<unknown>, options?: MailPeekOptions & BatchOptions): Promise<CheckResult[]>;
```

Checks many addresses with a shared DNS cache and bounded concurrency. Results keep input order. Accepts the configuration options plus `concurrency`, `onProgress` and `signal`.

Rejects with a `MailPeekError` (`BATCH_TOO_LARGE`) when the input exceeds `maxBatchSize`, with a `TypeError` for an invalid `concurrency`, and with the signal's reason when aborted. See [batch checks](/guide/batch).

```ts
const results = await verifyBatch(['a@example.org', 'b@example.com'], {
  concurrency: 10,
  onProgress: (done, total) => console.log(`${done}/${total}`),
});
```

### checkDisposable

```ts
function checkDisposable(email: unknown, options?: { disposable?: DisposableOptions }): Promise<DisposableResult>;
```

Whether the domain of an address, or a bare domain, or one of its parent domains, is disposable. Offline; loads the bundled dataset on first use. `options.disposable` takes `{ bundled, domains, allow }` as in [address signals](/guide/address-signals#disposable-domains).

```ts
await checkDisposable('x@inbox.mailinator.com');
// { domain: 'inbox.mailinator.com', disposable: true, matched: 'mailinator.com', source: 'dataset' }

await checkDisposable('burner.example', { disposable: { domains: ['burner.example'] } });
// { domain: 'burner.example', disposable: true, matched: 'burner.example', source: 'custom' }
```

### checkRoleBased

```ts
function checkRoleBased(email: unknown, options?: { rolePrefixes?: Iterable<string> }): RoleResult;
```

Whether the local part names a function (`support@`, `sales@`…) rather than a person. Offline and synchronous. Says nothing about deliverability. Needs a full, valid address: anything else gives `{ roleBased: false, role: null }`.

```ts
checkRoleBased('Support+eu@acme.example');                       // { roleBased: true, role: 'support' }
checkRoleBased('desk@acme.example', { rolePrefixes: ['desk'] }); // { roleBased: true, role: 'desk' }
```

### suggestDomainCorrection

```ts
function suggestDomainCorrection(email: unknown): SuggestionResult;
```

Possible corrections for a mistyped domain, best first, at most three. Accepts an address or a bare domain. Offline and synchronous. Never rewrites the address. `suggestions[].email` is `null` when a bare domain (or an invalid local part) was given.

```ts
suggestDomainCorrection('jane@hotmial.com');
// { domain: 'hotmial.com',
//   suggestions: [{ domain: 'hotmail.com', email: 'jane@hotmail.com', distance: 1, similarity: 0.91, confidence: 'high' }] }
```

See [typo suggestions](/guide/address-signals#typo-suggestions).

### getProviderInfo

```ts
function getProviderInfo(domain: unknown, options?: MailPeekOptions): Promise<ProviderInfo>;
```

Free-provider details (from the domain itself) and MX-provider details (from the MX hosts) for a domain or an address.

```ts
await getProviderInfo('acme.example');
// { domain, free: false, freeProvider: null, mxProvider: { name: 'Google', kind: 'mailbox' },
//   mx: [...], mxCount: 2, implicitMx: false, nullMx: false, hasMailServer: true }
```

An invalid domain gives `domain: null` and `error.code: 'INVALID_INPUT'`. An inconclusive DNS lookup gives `hasMailServer: null` and the DNS error.

## The MailPeek class

```ts
class MailPeek {
  constructor(options?: MailPeekOptions);
}
```

Holds the configuration, the DNS cache and the SMTP politeness state. Create one and reuse it. The constructor throws a `TypeError` for invalid options; see [configuration](/reference/configuration#validation).

| Method | Network | Returns |
| --- | --- | --- |
| [`validate(email)`](#validate) | none, synchronous | `SyntaxResult` |
| [`check(email, { signal }?)`](#check) | DNS, plus whatever is enabled | `CheckResult` |
| [`checkMany(emails, { concurrency, onProgress, signal }?)`](#checkmany) | as `check` | `CheckResult[]`, in input order |
| [`verifyDomain(domainOrEmail)`](#mailpeek-verifydomain) | DNS, plus TCP if `enableTCP` | `DomainVerification` |
| [`checkDisposable(domainOrEmail)`](#mailpeek-checkdisposable) | none | `DisposableResult` |
| [`getProviderInfo(domainOrEmail)`](#mailpeek-getproviderinfo) | DNS | `ProviderInfo` |
| [`checkMX(email)`](#checkmx) | DNS | `MxResult` |
| [`checkDomain(email)`](#checkdomain) | DNS | `DomainResult` |
| [`checkServer(email)`](#checkserver) | DNS, plus TCP if `enableTCP` | `ServerResult` |
| [`checkMailbox(email, { signal }?)`](#checkmailbox) | DNS and SMTP | `MailboxResult` |
| [`getPublicInfo(email)`](#getpublicinfo) | HTTPS to the providers | `IntelligenceResult` |
| [`clearCache()`](#clearcache) | none | `void` |
| [`getCacheStats()`](#getcachestats) | none | `CacheStats` |

`checkMailbox()` and `getPublicInfo()` count as opting in when called directly, so they run even when `enableSMTP` or `enableIntelligence` is off. Those flags only decide what `check()` and `checkMany()` include.

### validate

```ts
validate(email: unknown): SyntaxResult;
```

Same as [`validateEmail()`](#validateemail).

### check

```ts
check(email: unknown, options?: CheckOptions): Promise<CheckResult>;
```

Runs every enabled check on one address and builds the score and verdict. Never throws; rejects only with the signal's reason when `options.signal` aborts, and then closes any open SMTP connection.

```ts
const mailpeek = new MailPeek();
const result = await mailpeek.check('jane@example.org');
for (const r of result.reasons) console.log(r.points, r.message);
```

### checkMany

```ts
checkMany(emails: Iterable<unknown>, options?: BatchOptions): Promise<CheckResult[]>;
```

`check()` for many addresses, with this instance's cache shared across them. `concurrency` defaults to `maxConcurrency`. Rejects with a `TypeError` if `concurrency` is not an integer of at least 1, with `MailPeekError` `BATCH_TOO_LARGE` when the input exceeds `maxBatchSize` (before any work starts), and with the signal's reason when aborted. See [batch checks](/guide/batch).

```ts
const results = await mailpeek.checkMany(addresses, { concurrency: 10, signal: AbortSignal.timeout(60_000) });
```

### MailPeek#verifyDomain {#mailpeek-verifydomain}

```ts
verifyDomain(domain: unknown): Promise<DomainVerification>;
```

As [`verifyDomain()`](#verifydomain), with this instance's options and cache.

### MailPeek#checkDisposable {#mailpeek-checkdisposable}

```ts
checkDisposable(domain: unknown): Promise<DisposableResult>;
```

As [`checkDisposable()`](#checkdisposable), with this instance's `disposable` options. With `disposable: false` it always reports `disposable: false`.

### MailPeek#getProviderInfo {#mailpeek-getproviderinfo}

```ts
getProviderInfo(domain: unknown): Promise<ProviderInfo>;
```

As [`getProviderInfo()`](#getproviderinfo), with this instance's options and cache.

### checkMX

```ts
checkMX(email: unknown): Promise<MxResult>;
```

MX records of the address's domain, sorted by priority, and whether they form a null MX. Takes an address, not a bare domain: for a domain use `verifyDomain()` or `getProviderInfo()`.

```ts
const mx = await mailpeek.checkMX('jane@example.org');
mx.exists;  // false for NXDOMAIN, null when the lookup failed
mx.records; // [{ exchange, priority }]
mx.nullMx;  // RFC 7505 null MX
```

### checkDomain

```ts
checkDomain(email: unknown): Promise<DomainResult>;
```

Domain existence, MX, A and AAAA records, null and implicit MX, and the MX provider for the address's domain. This is `result.domain` of a full check. Takes an address.

### checkServer

```ts
checkServer(email: unknown): Promise<ServerResult>;
```

Resolves the address's mail hosts. With `enableTCP: true`, also opens and closes a TCP connection to the first allowed address (`smtpPort`, default 25), trying up to 3 hosts. This is `result.server` of a full check. Takes an address.

### checkMailbox

```ts
checkMailbox(email: unknown, options?: CheckOptions): Promise<MailboxResult>;
```

Runs the [SMTP mailbox probe](/guide/smtp), whether or not `enableSMTP` is set. Syntax and DNS failures are decided first, without connecting. Never sends a message. Rejects only with the signal's reason when aborted.

```ts
const mailbox = await new MailPeek({ heloName: 'verify.acme.example' }).checkMailbox('jane@acme.example');
mailbox.status; // 'valid' | 'invalid' | 'risky' | 'unknown'
mailbox.reason; // 'accepted', 'catch_all', 'mailbox_not_found', 'greylisted', …
```

### getPublicInfo

```ts
getPublicInfo(email: unknown): Promise<IntelligenceResult>;
```

Queries the configured intelligence providers (default: Gravatar), whether or not `enableIntelligence` is set. Never throws: provider failures are reported in `sources`. An invalid address gives an empty result. See [public intelligence](/guide/intelligence).

### clearCache

```ts
clearCache(): void;
```

Empties the DNS cache and resets its counters, and clears the SMTP catch-all and backoff state.

### getCacheStats

```ts
getCacheStats(): CacheStats;
```

```ts
mailpeek.getCacheStats();
// { entries, maxEntries, hits, misses, deduplicated, evictions }
```

See [DNS caching](/guide/dns#invalidation-and-statistics).

## MailPeekError

```ts
class MailPeekError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string);
}
```

An `Error` with a stable `code` and `name: 'MailPeekError'`. `checkMany()` and `verifyBatch()` reject with it for `BATCH_TOO_LARGE`. Intelligence providers throw it to report a structured failure. See [errors](/reference/errors).

```ts
import { MailPeekError } from 'mailpeek';

try {
  await mailpeek.checkMany(hugeList);
} catch (e) {
  if (e instanceof MailPeekError && e.code === 'BATCH_TOO_LARGE') {
    // split the input
  } else throw e;
}
```

## Subpath imports

| Import | Contents |
| --- | --- |
| `mailpeek` | everything above |
| `mailpeek/disposable` | `isDisposableDomain(domain)`, `DISPOSABLE_SET`, `DISPOSABLE_SOURCE`: the bundled dataset, synchronous |
| `mailpeek/gravatar` | `gravatar(options?)`: the Gravatar provider factory |

The main entry loads the disposable dataset, the SMTP client and the Gravatar provider lazily, on first use, so a bundle that never uses them never contains them.

### mailpeek/disposable

```ts
import { DISPOSABLE_SET, DISPOSABLE_SOURCE, isDisposableDomain } from 'mailpeek/disposable';

function isDisposableDomain(domain: string): boolean;
const DISPOSABLE_SET: ReadonlySet<string>;
const DISPOSABLE_SOURCE: {
  name: 'disposable-email-domains',
  url: 'https://github.com/disposable-email-domains/disposable-email-domains',
  commit: 'dca9932d56b7a38a6337efe296c8838bf0562a87',
  license: 'CC0-1.0',
  retrieved: '2026-12-08',
  count: 10829,
}; // values of the current release, typed `as const`
```

Synchronous access to the bundled dataset; importing the module parses it. `isDisposableDomain()` takes a domain (not an address), converts it to ASCII, and returns `true` if it or a parent domain is listed. It ignores the `disposable` options of `MailPeek`.

```ts
isDisposableDomain('inbox.mailinator.com'); // true
isDisposableDomain('example.org');          // false
DISPOSABLE_SOURCE.commit;                   // 'dca9932d56b7a38a6337efe296c8838bf0562a87'
```

### mailpeek/gravatar

```ts
import { gravatar, type GravatarOptions } from 'mailpeek/gravatar';

function gravatar(options?: GravatarOptions): IntelligenceProvider;

interface GravatarOptions {
  /** Optional: without one, Gravatar applies lower rate limits and returns fewer fields. */
  apiKey?: string;
}
```

```ts
const mailpeek = new MailPeek({ providers: [gravatar({ apiKey: process.env.GRAVATAR_KEY })] });
```

See [public intelligence](/guide/intelligence).
