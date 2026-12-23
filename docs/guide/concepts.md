---
title: What can be verified
description: The difference between domain verification and mailbox verification, why the best verdict is likely_deliverable, and what a check without SMTP tells you.
---

# What can be verified

Email verification answers two different questions, and mailpeek keeps them apart.

## Can the domain receive mail?

This is **domain verification**. Syntax and DNS answer it reliably:

- the address is well formed;
- the domain exists (it is not NXDOMAIN);
- it publishes MX records, or an A/AAAA record that serves as an implicit MX (RFC 5321 §5.1);
- its mail hosts resolve to IP addresses.

A null MX (RFC 7505), a missing domain or a domain without any mail records means mail cannot be delivered, and the verdict is `undeliverable`. This is the default check and needs only DNS. See [DNS](/guide/dns) for exactly how DNS answers are read.

## Does this mailbox exist?

This is **mailbox verification**. Only the domain's mail server knows, and it does not have to tell you.

The optional [SMTP probe](/guide/smtp) asks the server whether it would accept the recipient, without sending a message. Acceptance is good evidence but not proof:

- many servers accept every address (catch-all) and bounce later;
- others hide the answer behind greylisting;
- others block senders they do not know, or whose reverse DNS does not match.

mailpeek therefore asks a second question when a recipient is accepted: does the server also accept a random address on the same domain? Only a server that rejects the random address makes the acceptance meaningful.

## Why the best verdict is `likely_deliverable`

An accepted `RCPT TO` is not proof of delivery. A server can accept the recipient during the SMTP conversation and still bounce the message later, for reasons the probe cannot see. So the best mailbox status is `valid` with `medium` confidence, and the best overall verdict is `likely_deliverable`, never "deliverable".

## What you get without SMTP

Without the SMTP probe, which is the default, a healthy domain gets the verdict `unknown`: DNS cannot tell whether `jane@` exists. That is the honest answer, not a failure.

| Situation | Verdict without SMTP |
| --- | --- |
| Bad syntax, NXDOMAIN, null MX, no mail records | `undeliverable` |
| Disposable domain or suspected typo | `risky` |
| Healthy domain | `unknown` |

A DNS-only check of a healthy domain scores 50 out of a possible 90. The remaining 40 points can only come from mailbox evidence. See [scoring](/guide/scoring).

::: tip Treat `unknown` as "no objection"
For sign-up forms, block only `undeliverable`, ask the user to confirm on `risky`, and accept `unknown` and `likely_deliverable`. Blocking `unknown` would block most valid addresses. The [sign-up recipe](/guide/recipes#sign-up-form) shows this.
:::

## Domain-only checks

If you only care about the domain, use `verifyDomain()`. It accepts a domain or an address, never contacts a mailbox, and returns whether the domain `acceptsMail`, its DNS records, mail hosts, provider, disposable and free-provider status, and typo suggestions:

```ts
import { verifyDomain } from 'mailpeek';

const d = await verifyDomain('acme.example');
d.acceptsMail; // true, false, or null when DNS was inconclusive
```

See [API](/reference/api#verifydomain).
