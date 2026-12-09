import { setTimeout } from 'node:timers/promises';
import { MAX_ATTEMPTS, type AnalysisJob, type AnalysisQueue } from '@failscope/queue';

import { InvalidAnalysisError, type Analysis } from './analysis/analyze.js';

export interface RunAnalysis extends Analysis {
  repositoryId: string;
  fingerprint: string;
}

export interface AnalysisStore {
  start(job: AnalysisJob): Promise<boolean>;
  complete(job: AnalysisJob, result: RunAnalysis): Promise<void>;
  fail(job: AnalysisJob, reason?: InvalidAnalysisError): Promise<void>;
}

export type PrepareAnalysis = (job: AnalysisJob, signal?: AbortSignal) => Promise<RunAnalysis>;

export async function workOnce(
  queue: AnalysisQueue,
  store: AnalysisStore,
  prepare: PrepareAnalysis,
  signal?: AbortSignal,
): Promise<boolean> {
  const delivery = await queue.receive(signal);
  if (!delivery) return false;

  const { job, receipt, attempt } = delivery;
  try {
    if (!job) throw new Error('Invalid analysis job.');
    if (await store.start(job)) {
      const result = await prepare(job, signal).catch((error: unknown) => {
        if (error instanceof InvalidAnalysisError) return error;
        throw error;
      });
      if (result instanceof InvalidAnalysisError) await store.fail(job, result);
      else await store.complete(job, result);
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
  prepare: PrepareAnalysis,
  signal: AbortSignal,
  reportFailure: () => void,
): Promise<void> {
  for (;;) {
    try {
      signal.throwIfAborted();
      if (await workOnce(queue, store, prepare, signal)) continue;
    } catch {
      if (signal.aborted) return;
      reportFailure();
    }
    await setTimeout(1000, undefined, { signal }).catch(() => undefined);
  }
}
