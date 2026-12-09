import { FakeQueue, VISIBILITY_SECONDS } from '@failscope/queue';
import { describe, expect, it, vi } from 'vitest';
import { InvalidAnalysisError } from './analysis/analyze.js';
import { runWorker, workOnce, type RunAnalysis } from './worker.js';

const job = { analysis_id: 'analysis', workflow_run_id: 'run' };

const result: RunAnalysis = {
  output: {
    failure_type: 'unknown',
    severity: 'low',
    confidence: 'low',
    failed_job: 'unknown',
    impact: 'Unknown.',
    root_cause: 'Unknown.',
    suggested_fix: 'Check the workflow.',
    failing_files: [],
    failing_tests: [],
  },
  model: 'gemini-test',
  tokensIn: 20,
  tokensOut: 10,
  latencyMs: 5,
  repositoryId: 'repository',
  fingerprint: 'fixture-hash',
};
const analyze = () => Promise.resolve(result);

describe('workOnce', () => {
  it('marks the job processing and complete before acknowledging it', async () => {
    const queue = new FakeQueue();
    const acknowledge = vi.spyOn(queue, 'acknowledge');
    const store = {
      start: vi.fn().mockResolvedValue(true),
      complete: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn(),
    };
    await queue.enqueue(job);
    expect(await workOnce(queue, store, analyze)).toBe(true);
    expect(store.start).toHaveBeenCalledWith(job);
    expect(store.complete).toHaveBeenCalledWith(job, result);
    expect(store.start).toHaveBeenCalledBefore(store.complete);
    expect(store.complete).toHaveBeenCalledBefore(acknowledge);
    expect(store.fail).not.toHaveBeenCalled();
    expect(await workOnce(queue, store, analyze)).toBe(false);
  });

  it('acknowledges a completed job again after an acknowledgement failure', async () => {
    let time = 0;
    const queue = new FakeQueue(() => time);
    const store = {
      start: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
      complete: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn(),
    };
    const ack = vi.spyOn(queue, 'acknowledge').mockRejectedValueOnce(new Error('unavailable'));
    await queue.enqueue(job);
    await expect(workOnce(queue, store, analyze)).rejects.toThrow();
    time += VISIBILITY_SECONDS * 1000;
    expect(await workOnce(queue, store, analyze)).toBe(true);
    expect(store.complete).toHaveBeenCalledTimes(1);
    expect(store.fail).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledTimes(2);
    expect(await workOnce(queue, store, analyze)).toBe(false);
  });

  it('backs off for 2 then 4 seconds and redrives a job after three failures', async () => {
    let time = 0;
    const queue = new FakeQueue(() => time);
    const store = {
      start: vi.fn().mockResolvedValue(true),
      complete: vi.fn().mockRejectedValue(new Error('unavailable')),
      fail: vi.fn().mockResolvedValue(undefined),
    };
    await queue.enqueue(job);
    expect(await workOnce(queue, store, analyze)).toBe(true);
    time = 1999;
    expect(await workOnce(queue, store, analyze)).toBe(false);
    time = 2000;
    expect(await workOnce(queue, store, analyze)).toBe(true);
    time = 5999;
    expect(await workOnce(queue, store, analyze)).toBe(false);
    time = 6000;
    expect(await workOnce(queue, store, analyze)).toBe(true);
    expect(await workOnce(queue, store, analyze)).toBe(false);
    expect(store.complete).toHaveBeenCalledTimes(3);
    expect(store.fail).toHaveBeenCalledExactlyOnceWith(job);
    expect(queue.deadLetters).toEqual([job]);
  });

  it('retries a failed preparation before completing the job', async () => {
    let time = 0;
    const queue = new FakeQueue(() => time);
    const store = {
      start: vi.fn().mockResolvedValue(true),
      complete: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn(),
    };
    const signal = new AbortController().signal;
    const prepare = vi
      .fn()
      .mockRejectedValueOnce(new Error('download failed'))
      .mockResolvedValueOnce(result);
    await queue.enqueue(job);
    expect(await workOnce(queue, store, prepare, signal)).toBe(true);
    expect(store.complete).not.toHaveBeenCalled();
    time += 2000;
    expect(await workOnce(queue, store, prepare, signal)).toBe(true);
    expect(prepare).toHaveBeenCalledWith(job, signal);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(store.complete).toHaveBeenCalledExactlyOnceWith(job, result);
  });

  it('marks invalid model output failed and acknowledges the message without queue retries', async () => {
    const queue = new FakeQueue();
    const store = {
      start: vi.fn().mockResolvedValue(true),
      complete: vi.fn(),
      fail: vi.fn().mockResolvedValue(undefined),
    };
    const error = new InvalidAnalysisError();
    const prepare = vi.fn().mockRejectedValue(error);
    await queue.enqueue(job);

    expect(await workOnce(queue, store, prepare)).toBe(true);
    expect(store.fail).toHaveBeenCalledExactlyOnceWith(job, error);
    expect(store.complete).not.toHaveBeenCalled();
    expect(await queue.receive()).toBeNull();
    expect(queue.deadLetters).toEqual([]);
  });

  it('leaves a malformed job for redrive without touching the store', async () => {
    const queue = new FakeQueue();
    vi.spyOn(queue, 'receive').mockResolvedValue({ job: null, attempt: 3, receipt: 'invalid' });
    const release = vi.spyOn(queue, 'release');
    const store = { start: vi.fn(), complete: vi.fn(), fail: vi.fn() };
    await workOnce(queue, store, analyze);
    expect(release).toHaveBeenCalledWith('invalid', 0);
    expect(store.start).not.toHaveBeenCalled();
    expect(store.fail).not.toHaveBeenCalled();
  });
});

describe('runWorker', () => {
  it('passes the shutdown signal to receive and exits on abort', async () => {
    const controller = new AbortController();
    const queue = new FakeQueue();
    const receive = vi.spyOn(queue, 'receive').mockImplementation(() => {
      controller.abort();
      return Promise.reject(new Error('aborted'));
    });
    const reportFailure = vi.fn();
    await runWorker(
      queue,
      { start: vi.fn(), complete: vi.fn(), fail: vi.fn() },
      analyze,
      controller.signal,
      reportFailure,
    );
    expect(receive).toHaveBeenCalledWith(controller.signal);
    expect(reportFailure).not.toHaveBeenCalled();
  });
});
