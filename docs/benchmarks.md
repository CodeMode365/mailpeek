---
title: Benchmarks and package size
description: Throughput of the offline helpers and checks, the effect of the shared DNS cache on batches, and the size of each part of the package.
---

# Benchmarks and package size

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

The last two rows show why a batch should share one instance. Each address needs five DNS queries (MX, A and AAAA for the domain, A and AAAA for the mail host). With the shared cache and in-flight deduplication, 50 domains cost 250 queries; without the cache, every address pays for its own.

### Reproduce

```sh
git clone https://github.com/CodeMode365/mailpeek.git
cd mailpeek
npm ci
npm run bench
```

`npm run bench` runs Node with `--expose-gc` so the dataset's heap cost can be measured. It makes no network requests.

## Package size

Measured with `npm run size`: `dist/` bundled and minified with esbuild, then gzipped.

| Part | min | min+gz |
| --- | --- | --- |
| Core: syntax, DNS, scoring, signals, batch, `MailPeek` | 26.6 KB | 10.8 KB |
| SMTP client (lazy chunk) | 7.6 KB | 3.3 KB |
| Gravatar provider (lazy chunk) | 1.8 KB | 0.9 KB |
| Disposable dataset (lazy chunk) | 154.3 KB | 60.6 KB |
| npm tarball (58 files) | | 110.2 KB packed, 317.5 KB unpacked |

The dataset accounts for most of the tarball. The SMTP client, the Gravatar provider and the dataset are separate chunks loaded on first use, so a bundle that never uses them never contains them.

There are no runtime dependencies: only `node:dns/promises`, `node:net`, `node:tls`, `node:crypto`, `node:url` and `node:os` are used.
