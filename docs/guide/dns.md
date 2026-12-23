---
title: DNS
description: How mailpeek queries, caches and classifies DNS answers, and how it decides whether a domain can receive mail.
---

# DNS

DNS is the only network access a default check makes. mailpeek looks up the domain's MX, A and AAAA records in parallel, then the A and AAAA records of its mail hosts. Look up a domain:

<DemoDomain />

## Resolver

Each `MailPeek` has its own resolver: a `node:dns/promises` `Resolver` with one try per query and a timeout of `dnsTimeout` (default 3000 ms).

**Servers.** By default the system's DNS servers are used. To use others:

```ts
import { MailPeek } from 'mailpeek';

new MailPeek({ dnsServers: ['1.1.1.1', '[2606:4700:4700::1111]:53'] });
```

An invalid server list makes the constructor throw a `TypeError`.

**Your own resolver.** Pass any object with `resolveMx`, `resolve4` and `resolve6`, shaped like `node:dns/promises`, as `resolver`. Use it for DNS-over-HTTPS, for logging, or for tests (see the [testing recipe](/guide/recipes#testing-without-the-network)). `resolver` and `dnsServers` cannot be combined.

```ts
import type { DnsResolver } from 'mailpeek';
```

A custom resolver reports NXDOMAIN by throwing an error with `code: 'ENOTFOUND'` and NODATA with `code: 'ENODATA'`, as `node:dns` does. `ETIMEOUT`, `ESERVFAIL` and `EREFUSED` map to `DNS_TIMEOUT`, `DNS_SERVFAIL` and `DNS_REFUSED`; anything else is `DNS_ERROR`. `resolve4` and `resolve6` are called with `{ ttl: true }` and may return either plain addresses or `{ address, ttl }` records.

## Caching

Answers are cached in an LRU of `cache.maxEntries` entries (default 1000):

| Answer | Kept for |
| --- | --- |
| A and AAAA | the record TTL, capped at `cache.ttl` (default 300000 ms, 5 minutes) |
| MX | `cache.ttl`: Node's resolver returns no TTL for MX records |
| NXDOMAIN and NODATA | `cache.negativeTtl` (default 60000 ms, 1 minute) |
| Failures (timeout, SERVFAIL, REFUSED…) | never cached |

```ts
new MailPeek({ cache: { maxEntries: 5000, ttl: 600_000, negativeTtl: 30_000 } });
new MailPeek({ cache: false }); // no caching
```

## Deduplication

Identical queries in flight share one network request, even with `cache: false`. Two checks of addresses at the same domain started together send one MX query, not two.

## Invalidation and statistics

`clearCache()` empties the DNS cache and resets the counters. It also clears the SMTP catch-all and backoff state.

`getCacheStats()` reports:

| Field | Meaning |
| --- | --- |
| `entries` | cached answers |
| `maxEntries` | the cache size (0 with `cache: false`) |
| `hits` | answers served from the cache |
| `misses` | queries sent to the resolver |
| `deduplicated` | lookups that joined an identical query already in flight |
| `evictions` | answers dropped to make room |

```ts
const mailpeek = new MailPeek();
await mailpeek.checkMany(['jane@acme.example', 'john@acme.example', 'sales@acme.example']);
const { hits, misses, deduplicated } = mailpeek.getCacheStats();
// The three addresses share one domain, so most lookups are hits or deduplicated.
```

## Outcome classification

DNS outcomes are classified, and only a definite answer counts as negative:

| DNS outcome | Result |
| --- | --- |
| NXDOMAIN | `exists: false`: the domain does not exist |
| NODATA (the name exists, no records of the type) | `exists: true` |
| SERVFAIL | inconclusive, `DNS_SERVFAIL` |
| REFUSED | inconclusive, `DNS_REFUSED` |
| Timeout | inconclusive, `DNS_TIMEOUT` |
| Anything else | inconclusive, `DNS_ERROR` |

An inconclusive lookup leaves `domain.exists` or `domain.hasMailServer` as `null`, the check statuses as `unknown`, and puts the error on `domain.error`. It is never read as "does not exist".

## Can the domain receive mail?

`domain.hasMailServer` is decided like this:

1. **Null MX.** A single `0 .` MX record (RFC 7505) means the domain accepts no mail: `nullMx: true`, `hasMailServer: false`.
2. **NXDOMAIN.** `hasMailServer: false`.
3. **MX records.** `hasMailServer: true`. Records are sorted by priority, lowest first.
4. **Implicit MX.** Only when the MX query returned NODATA, the domain's own A/AAAA records are used (RFC 5321 §5.1): `implicitMx: true`, `hasMailServer: true`. A failed MX query is never read as "no MX".
5. **No mail records.** MX NODATA and no A or AAAA records: `hasMailServer: false`. If an A or AAAA lookup failed, the answer is `null` instead.

MX names that are not valid host names, such as IP literals or `localhost`, are ignored, and at most 10 mail hosts are considered per domain. The mail hosts are then resolved in order until one resolves; that host and address appear in `server.host` and `server.address`.

## Domain-level helpers

For a domain rather than an address:

```ts
import { getProviderInfo, verifyDomain } from 'mailpeek';

await verifyDomain('acme.example');    // acceptsMail, dns, server, disposable, free, suggestions
await getProviderInfo('acme.example'); // free provider, MX provider, MX records, null/implicit MX
```

Both accept a bare domain or an address. See [API](/reference/api).

## Limits

- **No DNSSEC validation.** Node's resolver does not expose DNSSEC status. Use a validating resolver if you need that guarantee.
- **Slow resolvers.** If your DNS server is slow to answer for names that do not exist, raise `dnsTimeout` or set `dnsServers`. A timeout is reported as inconclusive.
