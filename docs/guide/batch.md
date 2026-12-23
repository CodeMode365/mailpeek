---
title: Batch checks
description: Check many addresses with a shared DNS cache, bounded concurrency, input-order results, progress reporting and cancellation.
---

# Batch checks

`checkMany()` checks many addresses with one `MailPeek`, so every check shares the same DNS cache. `verifyBatch()` does the same with a fresh instance. Paste a list and watch the cache work:

<DemoBatch />

## Usage

```ts
import { MailPeek } from 'mailpeek';

const mailpeek = new MailPeek();
const emails = ['jane@example.org', 'john@example.com' /* … */];

const results = await mailpeek.checkMany(emails, {
  concurrency: 10,                                    // default: maxConcurrency (5)
  onProgress: (completed, total) => console.log(`${completed}/${total}`),
  signal: AbortSignal.timeout(60_000),
});
```

Or, without managing an instance:

```ts
import { verifyBatch } from 'mailpeek';

const results = await verifyBatch(emails, { concurrency: 10 });
```

`verifyBatch()` takes the [configuration options](/reference/configuration) plus `concurrency`, `onProgress` and `signal`. Each call creates a new instance, so nothing is cached between calls.

## Behavior

- **Order.** Results come back in input order, whatever finishes first. `results[i]` is the result for the `i`-th input.
- **Isolation.** Each address is checked on its own. A failure, even an internal one, becomes that address's result (`mailbox.reason: 'internal_error'`) and never affects the others. Invalid entries, including non-strings, simply give `undeliverable` results.
- **Shared work.** All checks share one DNS cache, and concurrent lookups of the same domain share one query. 5,000 addresses at 50 domains need 250 DNS queries instead of 25,000 (see [benchmarks](/benchmarks)).
- **Concurrency.** At most `concurrency` addresses are checked at once. The default is the instance's `maxConcurrency` (5). SMTP sessions are additionally limited per mail host by `maxSmtpConnectionsPerHost`.
- **Progress.** `onProgress(completed, total)` is called after each address completes.
- **Input.** Any iterable is accepted: an array, a `Set`, a generator.

## Cancellation

Pass an `AbortSignal`. Aborting:

- rejects `checkMany()` at once with the signal's reason (for `AbortSignal.timeout()`, a `TimeoutError`);
- schedules nothing new;
- closes open SMTP connections.

Results already computed are not returned when the batch is aborted. For very long runs, process the input in chunks and keep each chunk's results.

```ts
try {
  const results = await mailpeek.checkMany(emails, { signal: AbortSignal.timeout(60_000) });
} catch (e) {
  if (e instanceof DOMException && e.name === 'TimeoutError') {
    // the whole batch took longer than a minute
  } else throw e;
}
```

## Limits

- **Batch size.** Input larger than `maxBatchSize` (default 10,000) is rejected before any work starts, with a `MailPeekError` whose code is `BATCH_TOO_LARGE`. Raise it in the constructor, or split the input.
- **Concurrency value.** A `concurrency` that is not an integer of at least 1 rejects with a `TypeError`.

```ts
import { MailPeek, MailPeekError } from 'mailpeek';

const mailpeek = new MailPeek({ maxBatchSize: 50_000 });
try {
  await mailpeek.checkMany(emails);
} catch (e) {
  if (e instanceof MailPeekError && e.code === 'BATCH_TOO_LARGE') {
    // split the input
  } else throw e;
}
```

See the [list-cleaning recipe](/guide/recipes#cleaning-a-list) for a complete script that reads a file and writes a CSV.
