---
title: Getting started
description: Install mailpeek, run a first check, reuse one instance for many checks, and use the offline helpers.
---

# Getting started

## Install

::: code-group

```sh [npm]
npm install mailpeek
```

```sh [pnpm]
pnpm add mailpeek
```

```sh [yarn]
yarn add mailpeek
```

:::

## Requirements

- Node.js 20.19 or later.
- The package is ESM. `require('mailpeek')` also works, through Node's native `require(esm)`.
- TypeScript types are included. All result and option types are exported from `mailpeek` (see [types](/reference/types)).
- There are no runtime dependencies.

## Quick start

```ts
import { verifyEmail } from 'mailpeek';

const result = await verifyEmail('jane@gmial.com');

result.verdict;                       // 'risky'
result.score;                         // 0 (rule-based, not a probability)
result.analysis.suggestions[0]?.email; // 'jane@gmail.com' (a suggestion; the address is never rewritten)
result.reasons;                       // every rule that applied, with its points
```

By default this makes DNS queries only. The verdict is one of `likely_deliverable`, `risky`, `undeliverable` or `unknown`; [results](/guide/results) explains every field and [scoring](/guide/scoring) explains how the verdict and score are reached.

## Reuse one instance

`verifyEmail()` and the other one-off helpers create a fresh `MailPeek` on every call, so nothing is cached between calls. For more than a one-off check, create one `MailPeek` and reuse it, so DNS answers are cached and shared between checks:

```ts
import { MailPeek } from 'mailpeek';

const mailpeek = new MailPeek();
const addresses = ['jane@example.org', 'john@example.com'];

const one = await mailpeek.check('jane@example.org');
const many = await mailpeek.checkMany(addresses, {
  onProgress: (done, total) => console.log(`${done}/${total}`),
});
```

A `MailPeek` instance is safe to share across requests in a server. Its options are fixed when it is created; see [configuration](/reference/configuration).

## Opt-in checks

Network access beyond DNS is off until you enable it:

```ts
const mailpeek = new MailPeek({
  enableSMTP: true,         // ask the mail server about the mailbox (never sends a message)
  enableIntelligence: true, // look the address up on Gravatar
});
```

Read [SMTP mailbox probe](/guide/smtp) before enabling SMTP: most home ISPs and cloud providers block outbound port 25.

## Offline helpers

These need no network at all:

```ts
import { validateEmail, suggestDomainCorrection, checkRoleBased, checkDisposable } from 'mailpeek';

validateEmail('a@b.co');                     // { valid: true, normalized, local, domain }
suggestDomainCorrection('jane@hotmial.com'); // { domain, suggestions: [{ domain: 'hotmail.com', confidence: 'high', ... }] }
checkRoleBased('support@acme.com');          // { roleBased: true, role: 'support' }
await checkDisposable('x@mailinator.com');   // { disposable: true, matched: 'mailinator.com', source: 'dataset' }
```

`validateEmail`, `suggestDomainCorrection` and `checkRoleBased` are synchronous. `checkDisposable` is async only because it loads the bundled dataset on first use.

Try them in your browser:

<DemoSignals />

## Next steps

- [What can be verified](/guide/concepts)
- [API reference](/reference/api)
- [Recipes](/guide/recipes): a sign-up form, cleaning a list, testing with a fake resolver.
