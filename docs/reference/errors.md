---
title: Errors
description: The error codes mailpeek attaches to results, where they appear, and the few cases that throw or reject instead.
---

# Errors

Checks do not throw. A failure becomes part of the result, as `error: { code, message }` on the section it affects, and the result says what it could and could not establish.

```ts
interface CheckError {
  code: ErrorCode;
  message: string;
}
```

## Codes

| Code | Meaning |
| --- | --- |
| `INVALID_INPUT` | the input is not a valid address or domain |
| `DNS_TIMEOUT`, `DNS_SERVFAIL`, `DNS_REFUSED`, `DNS_ERROR` | inconclusive DNS |
| `CONNECTION_REFUSED`, `CONNECTION_TIMEOUT`, `CONNECTION_ERROR` | the TCP connection failed |
| `ADDRESS_NOT_ALLOWED` | the mail hosts resolve only to blocked addresses |
| `SMTP_TIMEOUT`, `SMTP_ERROR`, `TLS_ERROR` | the SMTP session failed |
| `SMTP_SKIPPED` | the host refused a session recently and was not contacted |
| `HTTP_ERROR`, `RATE_LIMITED`, `TIMEOUT`, `PROVIDER_ERROR` | an intelligence provider failed |
| `BATCH_TOO_LARGE` | thrown by `checkMany()` as a `MailPeekError` |
| `INTERNAL_ERROR` | an unexpected error, contained to one result |

`message` is meant for logs and developers. Branch on `code`.

## Where errors appear

| Location | Typical codes |
| --- | --- |
| `domain.error` | `DNS_*`, when DNS made the answer inconclusive |
| `server.error` | `DNS_*`, `CONNECTION_*`, `ADDRESS_NOT_ALLOWED` |
| `mailbox.error` | `DNS_*`, `CONNECTION_*`, `SMTP_*`, `TLS_ERROR`, `ADDRESS_NOT_ALLOWED`, `INTERNAL_ERROR` |
| `intelligence.sources[].error` | `HTTP_ERROR`, `RATE_LIMITED`, `TIMEOUT`, `PROVIDER_ERROR` |
| `MxResult.error`, `ProviderInfo.error` | `INVALID_INPUT`, `DNS_*` |
| `DomainVerification.error` | `INVALID_INPUT` (DNS errors are in `dns.error`) |

An error on a result never means the address is bad. An inconclusive DNS lookup gives `hasMailServer: null` (and `exists: null` when no query for the domain answered), and the verdict `unknown` unless a disposable or typo signal makes it `risky`; a failed SMTP connection gives mailbox reason `connection_failed` or `timeout` and status `unknown`. Only definite answers make an address `undeliverable`; see [scoring](/guide/scoring).

An invalid address passed to `check()` is not an error: it is the result `{ verdict: 'undeliverable', syntax: { valid: false, reason } }`.

## What throws or rejects

| Where | When | What |
| --- | --- | --- |
| `new MailPeek()` | invalid options | throws `TypeError` (see [validation](/reference/configuration#validation)) |
| `verifyEmail()`, `verifyDomain()`, `verifyBatch()`, `getProviderInfo()` | invalid options | rejects with `TypeError` |
| `check()`, `checkMany()`, `checkMailbox()`, `verifyEmail()`, `verifyBatch()` | the `AbortSignal` fires | rejects with the signal's reason, e.g. a `TimeoutError` `DOMException` for `AbortSignal.timeout()` |
| `checkMany()`, `verifyBatch()` | input larger than `maxBatchSize` | rejects with `MailPeekError` `BATCH_TOO_LARGE`, before any work starts |
| `checkMany()`, `verifyBatch()` | `concurrency` not an integer ≥ 1 | rejects with `TypeError` |

Everything else resolves.

```ts
import { MailPeek, MailPeekError } from 'mailpeek';

const mailpeek = new MailPeek();

try {
  const results = await mailpeek.checkMany(addresses, { signal: AbortSignal.timeout(60_000) });
  for (const r of results) {
    if (r.domain.error) console.warn(r.email, r.domain.error.code); // inconclusive, not invalid
  }
} catch (e) {
  if (e instanceof MailPeekError && e.code === 'BATCH_TOO_LARGE') {
    // split the input
  } else if (e instanceof DOMException && e.name === 'TimeoutError') {
    // the batch ran out of time
  } else {
    throw e;
  }
}
```

## MailPeekError

```ts
class MailPeekError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string);
}
```

`name` is `'MailPeekError'`. Besides `BATCH_TOO_LARGE`, you meet it when writing an [intelligence provider](/guide/intelligence#errors-in-providers): throw it to report a structured failure such as `RATE_LIMITED`. Any other error thrown by a provider is reported as `PROVIDER_ERROR`, or `TIMEOUT` when it timed out.

## Internal errors

An unexpected exception inside a check is caught and contained to that one result: `mailbox.status` is `unknown`, `mailbox.reason` is `internal_error` and `mailbox.error.code` is `INTERNAL_ERROR`. In a batch, the other addresses are unaffected. If you see `INTERNAL_ERROR`, please [open an issue](https://github.com/CodeMode365/mailpeek/issues) without real addresses in it.
