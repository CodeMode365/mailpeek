---
title: Introduction
description: What mailpeek is, what it checks, what it deliberately does not do, and the principles behind its verdicts.
---

# Introduction

mailpeek is an email verification library for Node.js. It tells you whether an address is well formed, whether its domain can receive mail, whether the address looks disposable, role-based or mistyped, and, if you opt in, what the domain's mail server says about the mailbox. Every answer comes with the evidence behind it.

It has no runtime dependencies and needs Node.js 20.19 or later.

## What it checks

| Check | Network | On by default |
| --- | --- | --- |
| Syntax, including internationalized domains | none | yes |
| Domain existence, MX records, null MX, implicit MX, mail hosting company | DNS | yes |
| Disposable domain (bundled open dataset) | none | yes |
| Free mailbox provider, role-based address, typo suggestions | none | yes |
| Explainable score, verdict and per-check statuses | none | yes |
| Batch checks with a shared DNS cache, bounded concurrency, progress and cancellation | as above | yes |
| TCP reachability of the mail server (port 25) | TCP | no, `enableTCP` |
| Mailbox: a conservative SMTP probe that never sends a message | SMTP | no, `enableSMTP` |
| Public information: Gravatar, or your own providers | HTTPS | no, `enableIntelligence` |

## What it does not do

- **It does not send email.** The SMTP probe stops at `RCPT TO`. It never sends `DATA`, `VRFY`, `EXPN` or `AUTH`.
- **It does not guarantee delivery.** The best possible verdict is `likely_deliverable`. Servers can accept a recipient and bounce the message later. See [what can be verified](/guide/concepts).
- **It does not rewrite addresses.** Typo suggestions are returned for you to show; the address you passed is never changed.
- **It does not phone home.** There is no telemetry, nothing is downloaded at runtime, nothing is written to disk and nothing is logged.
- **It does not work around blocks.** Rate limits, greylisting and policy rejections are reported as `unknown`, never retried aggressively and never reported as `invalid`.

## Design principles

**Privacy first.** By default a check makes DNS queries only, for the address's domain and its mail hosts. The address itself reaches a mail server only when you enable the SMTP probe, and a third party only when you enable public intelligence. Caches are keyed by domain and host name, never by address. Details are in [privacy and security](/guide/privacy-security).

**Unknown instead of guessing.** A DNS timeout, a SERVFAIL, a greylisted reply or a blocked probe proves nothing, so the result says `unknown`. Only definite evidence (bad syntax, NXDOMAIN, a null MX, no mail records, a recipient rejected by the server) makes an address `undeliverable`.

**Never "valid" without proof.** A mailbox is only `valid` when the server accepted it and rejected a random address on the same domain. Without the SMTP probe, a healthy domain gives the verdict `unknown`, because DNS cannot tell whether `jane@` exists.

**Explainable.** The score is a sum of fixed, documented rules. Every rule that applied is returned in `reasons` with its points and a message, and every check has its own status. See [scoring](/guide/scoring).

**Checks never throw.** All methods accept `unknown` input. Failures come back as `error: { code, message }` on the result; the exceptions are listed in [errors](/reference/errors).

**Zero runtime dependencies.** Only Node.js built-ins are used: `node:dns/promises`, `node:net`, `node:tls`, `node:crypto`, `node:url` and `node:os`. The disposable dataset, SMTP client and Gravatar provider load lazily, on first use.

## Next steps

- [Getting started](/guide/getting-started): install and run a first check.
- [What can be verified](/guide/concepts): domain verification versus mailbox verification.
- [Playground](/playground): try it in your browser.
