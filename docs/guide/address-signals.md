---
title: Address signals
description: Offline signals about an address — disposable domains, free providers, the company hosting the mail, role-based local parts and typo suggestions.
---

# Address signals

Address signals come from the address itself and from bundled datasets. They need no network and appear in `result.analysis`. Type an address to see them:

<DemoSignals />

## Disposable domains

mailpeek bundles the [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) blocklist:

| | |
| --- | --- |
| License | CC0-1.0 (public domain dedication) |
| Commit | `dca9932d56b7a38a6337efe296c8838bf0562a87` |
| Retrieved | 2026-12-08 |
| Domains | 10,829 (free mailbox providers are removed when the list is generated) |

The same information is available at runtime as `DISPOSABLE_SOURCE` from `mailpeek/disposable`:

```ts
import { DISPOSABLE_SOURCE, isDisposableDomain } from 'mailpeek/disposable';

DISPOSABLE_SOURCE.count;                 // 10829
isDisposableDomain('inbox.mailinator.com'); // true
```

**Parent domains match.** A domain matches if it, or any parent domain, is listed: `inbox.mailinator.com` matches `mailinator.com`. The result says which entry matched:

```ts
await checkDisposable('x@inbox.mailinator.com');
// { domain: 'inbox.mailinator.com', disposable: true, matched: 'mailinator.com', source: 'dataset' }
```

**Loading.** The dataset is a separate chunk that loads on the first disposable check (about 5 ms and 1 MB of heap). It is never downloaded at runtime. Importing `mailpeek/disposable` loads it at import time.

**Your own lists.**

```ts
import { MailPeek } from 'mailpeek';

new MailPeek({
  disposable: {
    domains: ['burner.example'],  // added to the dataset; result source: 'custom'
    allow: ['tolerated.example'], // never reported as disposable, even if the dataset lists it
    bundled: false,               // use only your own list
  },
});

new MailPeek({ disposable: false }); // disable the check: analysis.disposable is null
```

Entries are trimmed, lower-cased and converted to punycode; entries that are not valid domain names are dropped. The check walks from the domain up through its parents and stops at the first allowed name, so with `allow: ['mailinator.com']`, `inbox.mailinator.com` is no longer reported either. `isDisposableDomain()` from `mailpeek/disposable` uses the bundled dataset only and ignores these options.

With the check disabled, `checks.disposable` is `not_checked`, the rule `disposable_not_checked` applies, and `MailPeek#checkDisposable()` always reports `disposable: false`.

**Updating the list.** New releases ship a regenerated dataset. To use a newer list without waiting for a release, download it on your own schedule and pass it in as `disposable.domains`. Maintainers regenerate the bundled file with `npm run update:disposable`, which pins the list to a commit, keeps only valid ASCII hostnames, removes free providers and refuses to write a suspiciously short list.

A disposable domain costs 40 points and makes the verdict `risky`. It does not make the address `undeliverable`: disposable mailboxes do receive mail, for a while.

## Free providers

`analysis.free` and `analysis.freeProvider` (for example `'Gmail'`) come from a bundled list of 28 free mailbox services and their domains, such as Gmail, Outlook, Yahoo, iCloud, Proton Mail, GMX and Yandex.

The decision uses only the address's domain. A free provider is information only: it adds no points and never changes the verdict.

## Mail hosting

`getProviderInfo()` and `result.domain.provider` report who runs the mail hosts, matched by MX host name:

| `kind` | Meaning | Examples |
| --- | --- | --- |
| `mailbox` | hosts the mailboxes | Google, Microsoft, Proton, Zoho, Fastmail |
| `gateway` | a filtering service in front of the real mailbox host; such hosts often accept any recipient | Mimecast, Proofpoint, Cisco Secure Email |
| `forwarding` | forwards mail elsewhere | Cloudflare Email Routing, ImprovMX |
| `transactional` | a sending/receiving service for applications | Amazon SES, Mailgun, SendGrid |

An unknown host gives `null`.

Mail hosting says nothing about the account type. A company on Google Workspace has Google MX records but is not a free address:

```ts
import { getProviderInfo } from 'mailpeek';

await getProviderInfo('acme.example');
// { domain, free: false, freeProvider: null, mxProvider: { name: 'Google', kind: 'mailbox' },
//   mx: [...], mxCount: 2, implicitMx: false, nullMx: false, hasMailServer: true }
```

## Role-based addresses

68 local parts that usually name a team rather than a person are flagged, such as `admin`, `info`, `hello`, `noreply`, `postmaster`, `sales` and `support`. `+tags` are ignored (`support+eu@` is `support`) and matching is case-insensitive.

Add your own:

```ts
import { MailPeek, checkRoleBased } from 'mailpeek';

new MailPeek({ rolePrefixes: ['dispatch', 'desk'] });
checkRoleBased('dispatch@acme.example', { rolePrefixes: ['dispatch'] }); // { roleBased: true, role: 'dispatch' }
```

Role-based addresses can be perfectly deliverable. The signal is a warning (`checks.roleBased: 'warning'`, −10 points), never a failure, and it never changes the verdict on its own.

## Typo suggestions

The domain's first label is compared with 115 popular mail domains, using an edit distance that counts adjacent swaps as one edit (`gmial` → `gmail`).

- **Mistyped TLDs that do not exist** (`.con`, `.cmo`, `.nte`…) are corrected on any domain: `company.con` → `company.com`.
- **Real TLDs that are frequent slips** (`.co`, `.cm`, `.om` for `.com`) are corrected only towards popular providers: `gmail.co` → `gmail.com`, but `startup.co` is left alone.
- **Short names need a closer match**, so unrelated short domains are left alone. A one-edit difference needs a name of at least 4 characters, a two-edit difference at least 7.

Each suggestion has:

| Field | Meaning |
| --- | --- |
| `domain` | the suggested ASCII domain |
| `email` | the address with the suggested domain; `null` when a bare domain was checked |
| `distance` | edit distance between the checked and the suggested domain |
| `similarity` | 0–1, from the edit distance relative to the domain length |
| `confidence` | `high` for one edit away from a popular domain, `medium` otherwise |

At most three suggestions are returned, best first. A domain that is itself on the popular list gets no suggestions.

```ts
import { suggestDomainCorrection } from 'mailpeek';

suggestDomainCorrection('jane@hotmial.com');
// { domain: 'hotmial.com',
//   suggestions: [{ domain: 'hotmail.com', email: 'jane@hotmail.com', distance: 1, similarity: 0.91, confidence: 'high' }] }
```

mailpeek never changes the address: `email` keeps what was given and `syntax.normalized` keeps the domain as typed (only lower-cased and converted to punycode). Show the suggestion and let the user decide. A suspected typo costs 20 points (`high`) or 10 (`medium`) and makes the verdict `risky`.
