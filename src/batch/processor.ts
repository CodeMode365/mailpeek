import { MailPeekError } from '../utils/errors.ts';

export interface BatchRun {
  concurrency: number;
  maxBatchSize: number;
  onProgress?: ((completed: number, total: number) => void) | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * Runs `task` over `items` with at most `concurrency` in flight. Results keep input order.
 * Input beyond `maxBatchSize` is rejected before any work starts, so memory stays bounded.
 * Aborting rejects at once with the signal's reason and stops scheduling new items.
 */
export async function runBatch<T, R>(items: Iterable<T>, run: BatchRun, task: (item: T) => Promise<R>): Promise<R[]> {
  const { signal, onProgress } = run;
  signal?.throwIfAborted();
  const list: T[] = [];
  for (const item of items) {
    if (list.length === run.maxBatchSize) {
      throw new MailPeekError('BATCH_TOO_LARGE', `Batch exceeds maxBatchSize (${run.maxBatchSize})`);
    }
    list.push(item);
  }

  const out = new Array<R>(list.length);
  let next = 0;
  let completed = 0;
  const worker = async (): Promise<void> => {
    while (next < list.length && !signal?.aborted) {
      const i = next++;
      out[i] = await task(list[i] as T);
      onProgress?.(++completed, list.length);
    }
  };
  const workers = Promise.all(Array.from({ length: Math.min(run.concurrency, list.length) }, worker));
  if (!signal) {
    await workers;
    return out;
  }
  let onAbort = (): void => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    await Promise.race([workers, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  return out;
}
