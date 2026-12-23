---
title: Results
description: The shape of a CheckResult, with the verdict first and the evidence after it, and what every field means.
---

# Results

`check()`, `verifyEmail()` and every entry of `checkMany()` return one `CheckResult`: the verdict first, then the evidence behind it. Run a check and inspect the result:

<DemoCheck />

## Example

This is a real run against `example.com`, which publishes a null MX:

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

The full type definitions are in [types](/reference/types).

## Summary fields

### `email`

The input exactly as given, when it was a string; `''` otherwise. It is never rewritten, not even when a typo is suspected.

### `verdict`

The combined verdict: `likely_deliverable`, `risky`, `undeliverable` or `unknown`. It is decided in a fixed order, described in [scoring](/guide/scoring#verdict). Without the SMTP probe the best verdict for a healthy domain is `unknown`.

### `score`

A number from 0 to 100, the sum of the points of every rule that applied, clamped to that range. It is not a probability. The highest score a check can reach is 90. `null` when the instance was created with `scoring: false`.

### `checks`

One status per check: `syntax`, `domain`, `mx`, `disposable`, `roleBased`, `typo` and `smtp`. Each is one of:

| Status | Meaning |
| --- | --- |
| `passed` | the check ran and found nothing wrong |
| `failed` | the check ran and found a definite problem |
| `warning` | the check found something worth a look (role-based address, implicit MX, catch-all…) |
| `unknown` | the check ran but the evidence was inconclusive |
| `not_checked` | the check did not run |

Neither `unknown` nor `not_checked` counts as a failure. `checks` is always present, even with `scoring: false`.

### `reasons`

Every scoring rule that applied, in order, as `{ code, points, message }`. The codes are listed in the [rule table](/guide/scoring#rules). Empty with `scoring: false`.

## Evidence fields

### `syntax`

The result of [`validateEmail()`](/reference/api#validateemail). When valid: `normalized` (trimmed, with the domain lower-cased and converted to punycode), `local` and `domain` (ASCII). When invalid: `valid: false` and a `reason`: `not_a_string`, `empty`, `too_long`, `missing_at`, `local_part_too_long`, `invalid_local_part` or `invalid_domain`. When the syntax is invalid nothing else is checked.

### `domain`

DNS facts about the address's domain:

| Field | Meaning |
| --- | --- |
| `exists` | `true`, `false` for NXDOMAIN, `null` when DNS failed |
| `mx` | `{ exchange, priority }` records, lowest priority first |
| `mxRecords` | the MX host names in the same order |
| `hasMailServer` | the domain can receive mail; `null` when DNS was inconclusive |
| `nullMx` | the domain publishes a null MX (RFC 7505): it accepts no mail |
| `implicitMx` | no MX records, so mail goes to the domain's own A/AAAA address |
| `provider` | the company running the mail hosts, such as `{ name: 'Microsoft', kind: 'mailbox' }`, or `null` |
| `a`, `aaaa` | the domain's own addresses |
| `error` | present when DNS made the answer inconclusive |

See [DNS](/guide/dns) for how these are decided.

### `server`

The mail hosts a sender would try:

| Field | Meaning |
| --- | --- |
| `hosts` | valid mail host names in the order a sender would try them |
| `host`, `address` | the first host that resolved (and, with TCP checks, accepted a connection) and its IP address |
| `resolvable` | at least one mail host resolves to an IP address |
| `reachable` | a TCP connection to port 25 succeeded; `null` when not tested. Never proof that a mailbox exists |

### `mailbox`

Evidence about the mailbox itself:

| Field | Meaning |
| --- | --- |
| `status` | `valid`, `invalid`, `risky` or `unknown` |
| `confidence` | `high`, `medium`, `low` or `none` |
| `reason` | why; see [mailbox verdicts](/guide/scoring#mailbox-verdicts) |
| `catchAll` | `true` if the server also accepted a random address on the domain, `false` if it rejected it, `null` if unknown |
| `host` | the mail host that answered the SMTP session |
| `reply` | the SMTP reply the verdict is based on: `{ code, enhancedCode, message }` |

Without SMTP, a healthy domain gives `{ status: 'unknown', confidence: 'none', reason: 'not_checked' }`. Syntax and DNS failures are decided before SMTP: `invalid_syntax`, `domain_not_found` and `no_mail_server` with `high` confidence, or `dns_error` when DNS was inconclusive.

### `analysis`

Offline signals about the address (see [address signals](/guide/address-signals)):

| Field | Meaning |
| --- | --- |
| `disposable` | the domain or a parent domain is disposable; `null` when the check is disabled |
| `free`, `freeProvider` | the domain belongs to a free mailbox provider, such as `'Gmail'` |
| `roleBased`, `role` | the local part names a function, such as `support` |
| `suggestions` | possible corrections for a mistyped domain, best first |

### `intelligence`

Public information, filled only with `enableIntelligence: true`: `gravatar`, `publicProfiles` and `sources`. See [public intelligence](/guide/intelligence).

### `overall`

A compact summary of the mailbox evidence. It copies `mailbox.status` and `mailbox.reason` and adds a fixed score per status: valid 90, risky 50, invalid 0, unknown `null`. Prefer `verdict`, `score` and `checks`.

## Errors on results

Checks do not throw. A failure is attached to the part of the result it affects, as `error: { code, message }`, for example `domain.error` for an inconclusive DNS lookup or `mailbox.error` for a connection failure. An unexpected internal error is contained to that one result as `mailbox.reason: 'internal_error'` with code `INTERNAL_ERROR`. See [errors](/reference/errors).
