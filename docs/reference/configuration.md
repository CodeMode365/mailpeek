---
title: Configuration
description: Every MailPeekOptions option with its default, grouped by purpose, and the validation the constructor applies.
---

# Configuration

Options are passed to the `MailPeek` constructor, or to the one-off helpers (`verifyEmail`, `verifyDomain`, `verifyBatch`, `getProviderInfo`). They are fixed for the life of the instance.

```ts
import { MailPeek } from 'mailpeek';

const mailpeek = new MailPeek({
  dnsTimeout: 2000,
  cache: { maxEntries: 5000 },
  rolePrefixes: ['dispatch'],
});
```

The type is `MailPeekOptions`; see [types](/reference/types).

## All options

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

## Timeouts

- `timeout` (default 5000 ms) applies to each TCP connect, SMTP reply, TLS handshake and intelligence provider call separately, not to the whole check.
- `dnsTimeout` (default 3000 ms) applies to each DNS query.
- To bound a whole check or batch, pass an `AbortSignal`, for example `{ signal: AbortSignal.timeout(10_000) }`.

## DNS

- `dnsServers`: server addresses, with an optional port, e.g. `['1.1.1.1', '[2606:4700:4700::1111]:53']`. Default: the system's.
- `resolver`: your own [`DnsResolver`](/reference/types), for DNS-over-HTTPS, logging or tests. It must report NXDOMAIN and NODATA with the `node:dns` error codes `ENOTFOUND` and `ENODATA`. See [DNS](/guide/dns#resolver).

Pass one or the other, not both.

## Cache

```ts
cache: { maxEntries?: number; ttl?: number; negativeTtl?: number } | false
```

| Field | Default | Meaning |
| --- | --- | --- |
| `maxEntries` | `1000` | most cached DNS answers (LRU) |
| `ttl` | `300000` | longest time in ms to keep a positive answer; shorter record TTLs win |
| `negativeTtl` | `60000` | time in ms to keep NXDOMAIN and NODATA answers |

Failures are never cached. `cache: false` disables caching; identical in-flight queries are still shared. `maxEntries` also sizes the SMTP catch-all and backoff caches.

## Opt-in network checks

| Option | What it enables |
| --- | --- |
| `enableTCP` | a TCP connection to port 25 of the mail host in `check()`, `checkServer()` and `verifyDomain()`; result in `server.reachable` |
| `enableSMTP` | the [SMTP mailbox probe](/guide/smtp) in `check()` and `checkMany()` |
| `enableIntelligence` | [public intelligence](/guide/intelligence) in `check()` and `checkMany()` |

`checkMailbox()` and `getPublicInfo()` run when called directly, whatever these flags say. When `enableSMTP` is on, `check()` skips the separate TCP probe.

## Address signals

- `disposable`: `{ bundled?: boolean; domains?: Iterable<string>; allow?: Iterable<string> }`, or `false` to disable the check (then `analysis.disposable` is `null`). `bundled` defaults to `true`. See [disposable domains](/guide/address-signals#disposable-domains).
- `rolePrefixes`: extra local parts treated as role-based, e.g. `['dispatch', 'desk']`. Case-insensitive; added to the built-in list.

## Scoring

- `scoring: false` omits the score: `score` is `null` and `reasons` is empty. `verdict`, `checks` and every evidence field are still computed.

## Batch

- `maxConcurrency` (default 5): the default `concurrency` of `checkMany()`.
- `maxBatchSize` (default 10000): larger inputs are rejected with `MailPeekError` `BATCH_TOO_LARGE` before any work starts.

## SMTP

- `heloName`: the name sent in `EHLO`/`HELO`. Use a fully qualified domain name whose reverse DNS matches the sending IP. Default `os.hostname()`, or `localhost` if the machine name is not a valid host name.
- `mailFrom`: the reverse-path for `MAIL FROM`. Default `''`, the null sender `MAIL FROM:<>`.
- `starttls` (default `true`): upgrade with STARTTLS when offered. Certificates are not verified.
- `detectCatchAll` (default `true`): after an accepted recipient, probe one random address per domain to detect catch-all servers.
- `maxSmtpConnectionsPerHost` (default 2): simultaneous sessions per mail host.
- `smtpPort` (default 25): change only for testing against a local server.

## Network policy

- `allowPrivateNetworks` (default `false`): lift the default blocks on private, loopback, link-local and reserved ranges. Meant for tests against local servers.
- `blockedNetworks`: extra CIDR ranges or single addresses never connected to, e.g. `['203.0.113.0/24', '2001:db8::1']`.

See [network policy](/guide/privacy-security#network-policy).

## Providers

- `providers`: the intelligence providers. Default `[gravatar()]`, loaded on first use. Passing a list replaces the default.
- `fetch`: the `fetch` given to providers in their context. Default: the global `fetch`.

## Validation

The constructor throws a `TypeError` with a message starting `mailpeek:` when:

| Option | Rule |
| --- | --- |
| `timeout`, `dnsTimeout`, `maxConcurrency`, `maxBatchSize`, `maxSmtpConnectionsPerHost`, `smtpPort` | must be a finite number of at least 1 |
| `cache.maxEntries`, `cache.ttl` | must be a finite number of at least 1 |
| `cache.negativeTtl` | must be a finite number of at least 0 |
| `heloName` | must contain only letters, digits, dots and hyphens |
| `mailFrom` | must be a valid email address, or `''` |
| `resolver` and `dnsServers` | cannot both be set |
| `dnsServers` | must be a list the resolver accepts |
| `blockedNetworks` | every entry must be an IP address or a CIDR range with a valid prefix length |

`maxConcurrency`, `maxBatchSize`, `maxSmtpConnectionsPerHost` and `cache.maxEntries` are rounded down to whole numbers.

```ts
new MailPeek({ timeout: 0 });
// TypeError: mailpeek: "timeout" must be a number >= 1
```

`checkMany()` and `verifyBatch()` also reject with a `TypeError` when `concurrency` is not an integer of at least 1.
