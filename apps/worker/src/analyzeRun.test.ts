import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import type { Database } from '@failscope/db';
import { afterEach, expect, it, vi } from 'vitest';
import type { Analysis } from './analysis/analyze.js';
import { createRunAnalysis } from './analyzeRun.js';

const run = {
  installationId: 42,
  repository: 'octo/test',
  runId: 30,
  repositoryId: 'repository-id',
};
const job = { analysis_id: 'analysis', workflow_run_id: 'run' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('sends the redacted context to the analyzer without writing files or logging', async () => {
  const query = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([run]),
  };
  const database = { select: vi.fn().mockReturnValue(query) } as unknown as Database;
  const result: Analysis = {
    output: {
      failure_type: 'build_error',
      severity: 'medium',
      confidence: 'high',
      failed_job: 'build',
      impact: 'Build stopped.',
      root_cause: 'Compilation error.',
      suggested_fix: 'Fix the compilation error.',
      failing_files: [],
      failing_tests: [],
    },
    model: 'gemini-test',
    tokensIn: 100,
    tokensOut: 25,
    latencyMs: 20,
  };
  const analyze = vi.fn().mockResolvedValue(result);
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        jobs: [
          { id: 1, conclusion: 'success' },
          { id: 2, conclusion: 'failure' },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response('Error: runtime-log-marker\nPASSWORD=fixture-password'));
  vi.stubGlobal('fetch', fetchMock);
  const fileWrites = [
    vi.spyOn(fs, 'writeFile'),
    vi.spyOn(fs, 'writeFileSync'),
    vi.spyOn(fs, 'createWriteStream'),
    vi.spyOn(fsPromises, 'writeFile'),
  ];
  const logWrites = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error')];
  const authenticate = vi.fn().mockResolvedValue('fake-token');
  const signal = new AbortController().signal;
  await expect(createRunAnalysis(database, authenticate, analyze)(job, signal)).resolves.toEqual({
    ...result,
    repositoryId: run.repositoryId,
    fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
  });
  expect(analyze).toHaveBeenCalledExactlyOnceWith(
    'Error: runtime-log-marker\nPASSWORD=[REDACTED]',
    signal,
  );
  expect(authenticate).toHaveBeenCalledExactlyOnceWith(42);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1]?.[0]).toBe(
    'https://api.github.com/repos/octo/test/actions/jobs/2/logs',
  );
  for (const write of [...fileWrites, ...logWrites]) expect(write).not.toHaveBeenCalled();
});

it('rejects an unavailable run before exchanging credentials', async () => {
  const query = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
  };
  const db = { select: vi.fn().mockReturnValue(query) } as unknown as Database;
  const authenticate = vi.fn();

  const analyze = vi.fn();
  await expect(createRunAnalysis(db, authenticate, analyze)(job)).rejects.toThrow(
    'Workflow run is unavailable.',
  );
  expect(authenticate).not.toHaveBeenCalled();
  expect(analyze).not.toHaveBeenCalled();
});
