import { setTimeout } from 'node:timers/promises';
import { MAX_ATTEMPTS, type AnalysisJob, type AnalysisQueue } from '@failscope/queue';

export interface AnalysisStore {
  start(job: AnalysisJob): Promise<boolean>;
  complete(job: AnalysisJob): Promise<void>;
  fail(job: AnalysisJob): Promise<void>;
}

export type PrepareAnalysis = (job: AnalysisJob, signal?: AbortSignal) => Promise<void>;

export async function workOnce(
  queue: AnalysisQueue,
  store: AnalysisStore,
  signal?: AbortSignal,
  prepare?: PrepareAnalysis,
): Promise<boolean> {
  const delivery = await queue.receive(signal);
  if (!delivery) return false;

  const { job, receipt, attempt } = delivery;
  try {
    if (!job) throw new Error('Invalid analysis job.');
    if (await store.start(job)) {
      await prepare?.(job, signal);
      await store.complete(job);
    }
  } catch {
    if (attempt >= MAX_ATTEMPTS) {
      if (job) await store.fail(job);
      // The source queue moves the message to its DLQ on the next receive.
      await queue.release(receipt, 0);
    } else {
      await queue.release(receipt, 2 ** attempt);
    }
    return true;
  }

  // A failed acknowledgement must allow redelivery of the already completed job.
  await queue.acknowledge(receipt);
  return true;
}

export async function runWorker(
  queue: AnalysisQueue,
  store: AnalysisStore,
  signal: AbortSignal,
  reportFailure: () => void,
  prepare?: PrepareAnalysis,
): Promise<void> {
  for (;;) {
    try {
      signal.throwIfAborted();
      if (await workOnce(queue, store, signal, prepare)) continue;
    } catch {
      if (signal.aborted) return;
      reportFailure();
    }
    await setTimeout(1000, undefined, { signal }).catch(() => undefined);
  }
}
