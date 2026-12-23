# Changelog

All notable changes to mailpeek are documented here. The project follows [Semantic Versioning](https://semver.org/); before 1.0, minor versions may change behaviour.

## 0.1.2 (2026-12-23)

### Fixed

- Domains containing URL delimiters (`/ ? # \`), percent-escapes or control characters such as tab and newline are now rejected instead of silently rewritten. Previously `validateEmail('jane@evil.com/path')` returned `{ valid: true, normalized: 'jane@evil.com' }`, and `jane@gmail.com?x=1`, `jane@gmail.com#frag`, `jane@gmail.com\x` and `jane@%67mail.com` were likewise accepted as `jane@gmail.com`. They now fail with `invalid_domain`. The same applies to `checkDisposable`, `suggestDomainCorrection`, `verifyDomain`, `getProviderInfo` and `isDisposableDomain`, which now treat such input as invalid, and to entries in custom `disposable.domains` and `disposable.allow` lists, which are now dropped instead of being cut down to a different domain.

## 0.1.1 (2026-12-14)

### Added

- Repository, issue tracker and homepage links in `package.json`, so the npm page links to GitHub.
- `CONTRIBUTING.md` (setup, project layout, conventions, pull request checklist) and `SECURITY.md` (private vulnerability reporting).
- GitHub issue forms for bugs and feature requests, and a pull request template.
- README badges, a links line, a Contributing section, and absolute links to files that are not published to npm.

## 0.1.0 (2026-12-08)

Initial release: a privacy-first email verification engine for Node.js, with no runtime dependencies.

### Verification

- Syntax validation, including internationalized domains (converted to punycode).
- DNS checks: domain existence, MX records with priorities, null MX (RFC 7505), implicit MX (RFC 5321 §5.1), A and AAAA records.
- Mail-server check: host resolution and an optional TCP connect.
- Optional SMTP mailbox probe that never sends a message.
  - Uses STARTTLS when it is offered (RFC 3207).
  - Detects catch-all servers.
  - Classifies replies conservatively: anything ambiguous is `unknown`.
- Domain-level verification without contacting a mailbox (`verifyDomain()`).
- Opt-in public intelligence through Gravatar (`mailpeek/gravatar`) or custom providers.

### Address signals

- Disposable domains, from a bundled copy of the disposable-email-domains list (CC0-1.0, 10,829 domains, commit `dca9932`).
  - The list is loaded lazily, and parent domains match.
  - Supports custom lists, an allowlist, and disabling the bundled list or the whole check.
  - Also available synchronously from `mailpeek/disposable`.
  - Maintainers regenerate it with `npm run update:disposable`.
- Free-provider detection for 28 free mailbox services, based on the address's domain only.
- Mail-host provider identification: mailbox hosts, security gateways, forwarding services and transactional senders. Hosting is never used to decide whether an address is free.
- Role-based detection, with custom prefixes and `+tag` handling.
- Typo suggestions with distance, similarity and confidence. The address is never rewritten.

### Scoring

- `check()` results carry an explainable outcome:
  - `verdict`: `likely_deliverable`, `risky`, `undeliverable` or `unknown`.
  - `score`: 0–100, rule-based, not a probability.
  - `checks`: a status for each check.
  - `reasons`: every rule that applied, with its points.
- Domain health and mailbox evidence are scored separately. Unknown results never count as failures.
- Every rule is documented in the README. `scoring: false` turns scoring off.

### DNS engine

- Configurable DNS servers (`dnsServers`) or a custom resolver, with a timeout per query.
- Per-instance LRU cache:
  - A/AAAA answers expire with their record TTL.
  - NXDOMAIN and NODATA are cached for a shorter time.
  - Failures are never cached.
- In-flight deduplication of identical queries.
- `clearCache()` and `getCacheStats()`.
- NXDOMAIN, NODATA, SERVFAIL, REFUSED and timeouts are told apart. Only NXDOMAIN means a domain does not exist.

### Batch processing

- `checkMany()` and `verifyBatch()` check many addresses:
  - bounded concurrency
  - results in input order
  - per-address error isolation
  - one DNS lookup per domain
  - `onProgress(completed, total)`
  - `AbortSignal` cancellation
  - a `maxBatchSize` limit

### Safety and politeness

- No telemetry, no tracking and no network access beyond DNS by default. Addresses are never stored or logged.
- SMTP and TCP connections go only to validated mail hosts whose resolved addresses pass a network policy.
  - Private, loopback, link-local, CGNAT, documentation, multicast and reserved ranges are refused, including their IPv4-mapped IPv6 forms.
  - `blockedNetworks` adds ranges, and `allowPrivateNetworks` lifts the defaults for testing.
  - Connections go to the checked IP address, so DNS rebinding cannot redirect them.
- SMTP rate limits:
  - At most 2 sessions per host at a time (`maxSmtpConnectionsPerHost`).
  - Catch-all status is cached per domain.
  - Hosts that refuse a session are left alone for 10 minutes.
- SMTP session behaviour:
  - On a 421 reply, mailpeek disconnects without `QUIT`.
  - Otherwise `QUIT` waits for the server's reply.
- Timeouts on every network operation, and size limits on SMTP replies and input.

### API and packaging

- `MailPeek` class: `validate`, `check`, `checkMany`, `verifyDomain`, `checkDisposable`, `getProviderInfo`, `checkMX`, `checkDomain`, `checkServer`, `checkMailbox`, `getPublicInfo`, `clearCache` and `getCacheStats`.
- Functions: `validateEmail`, `verifyEmail`, `verifyDomain`, `verifyBatch`, `checkDisposable`, `checkRoleBased`, `suggestDomainCorrection` and `getProviderInfo`.
- ESM with TypeScript types. `require()` works through Node's `require(esm)` (Node.js 20.19+).
- Entry points: `mailpeek`, `mailpeek/disposable` and `mailpeek/gravatar`. The SMTP client, the dataset and Gravatar load lazily.
- Core size about 10.8 KB min+gz.
