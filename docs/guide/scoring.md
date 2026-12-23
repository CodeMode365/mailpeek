---
title: Scoring
description: How mailpeek turns evidence into a 0–100 score and a verdict, with every rule, its points, and the mailbox verdict table.
---

# Scoring

The score is a sum of points from fixed rules, clamped to 0–100. It is not a probability, and it is only as good as the evidence:

- Domain health is worth at most 50 points: valid syntax (10), domain exists (10), MX records (20) and a resolving mail host (10).
- Mailbox evidence is worth at most 40 points, and only the SMTP probe can provide it.
- The highest possible score is therefore 90. A DNS-only check of a healthy domain scores 50.
- Risk signals subtract: a disposable domain, a role-based address, a suspected typo.
- Unknown results add nothing and take nothing away.
- Only definite failures force the score to 0.

Set `scoring: false` to omit `score` and `reasons` (`score` becomes `null`, `reasons` an empty array). `verdict` and `checks` are always present.

## Rules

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

"score 0" means the rule is a definite failure: the final score is 0 whatever else applied. The typo penalty depends on the confidence of the best suggestion. The disposable status `passed`/`failed` is not a verdict on its own: a disposable domain makes the verdict `risky`, not `undeliverable`.

A worked example, from a DNS-only check at the time of writing: `jane@gmial.com` scores `10 + 10 + 10 + 10 − 40 − 20 = −30`, clamped to 0, with verdict `risky`. The domain exists with an implicit MX and a resolving host, but it is in the disposable list and one edit away from `gmail.com`.

## Verdict

The verdict is decided in this order:

1. **`undeliverable`**: something definitely failed: syntax, NXDOMAIN, null MX, no mail records, or the recipient was rejected.
2. **`risky`**: nothing failed, but the domain is disposable, a typo is suspected, or the SMTP evidence is weak (catch-all, unverified acceptance, full mailbox).
3. **`likely_deliverable`**: nothing failed or looked risky, and the server accepted the recipient while rejecting a random address.
4. **`unknown`**: everything else, including every check without SMTP.

Role-based and free-provider addresses never change the verdict on their own.

Try it, and compare the verdict with the rules that produced the score:

<DemoCheck />

## Mailbox verdicts

`mailbox` is the evidence about the mailbox itself. Its `status`, `confidence` and `reason` come from this table:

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

A rejection that mentions the sender is read as a block, never as a missing mailbox: servers that delay their restrictions reject the sender at `RCPT` time, often with a 5.1.x code that says nothing about the recipient. With `detectCatchAll: false`, an accepted recipient is always `catch_all_unknown`.

## `overall`

`overall` is a compact summary of the mailbox evidence with a fixed score per status: valid 90, risky 50, invalid 0, unknown `null`. It ignores the address signals. Prefer `verdict` and `score`.
