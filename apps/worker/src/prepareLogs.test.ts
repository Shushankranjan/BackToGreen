import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import type { Database } from '@failscope/db';
import { FakeQueue } from '@failscope/queue';
import { afterEach, expect, it, vi } from 'vitest';
import { createLogPreparation } from './prepareLogs.js';
import { DrizzleAnalysisStore, PLACEHOLDER } from './store.js';
import { workOnce } from './worker.js';

const run = { installationId: 42, repository: 'octo/test', runId: 30 };
const job = { analysis_id: 'analysis', workflow_run_id: 'run' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('downloads only failed logs and writes only analysis status and placeholder fields', async () => {
  const where = vi
    .fn()
    .mockReturnValueOnce({ returning: () => Promise.resolve([{ id: job.analysis_id }]) })
    .mockResolvedValueOnce(undefined);
  const set = vi.fn().mockReturnValue({ where });
  const runWhere = vi.fn().mockResolvedValue([run]);
  const innerJoin = vi
    .fn()
    .mockReturnValueOnce({ innerJoin: vi.fn().mockReturnValue({ where: runWhere }) });
  const db = {
    select: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ innerJoin }) }),
    update: vi.fn().mockReturnValue({ set }),
    insert: vi.fn(),
    execute: vi.fn(),
  };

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
  const queue = new FakeQueue();
  await queue.enqueue(job);
  const database = db as unknown as Database;
  await expect(
    workOnce(
      queue,
      new DrizzleAnalysisStore(database),
      undefined,
      createLogPreparation(database, authenticate),
    ),
  ).resolves.toBe(true);

  expect(await queue.receive()).toBeNull();
  expect(authenticate).toHaveBeenCalledExactlyOnceWith(42);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1]?.[0]).toBe(
    'https://api.github.com/repos/octo/test/actions/jobs/2/logs',
  );
  expect(db.select).toHaveBeenCalledOnce();
  expect(db.update).toHaveBeenCalledTimes(2);
  expect(db.insert).not.toHaveBeenCalled();
  expect(db.execute).not.toHaveBeenCalled();
  expect(set.mock.calls).toEqual([
    [{ status: 'processing', updated_at: expect.any(Date) as unknown }],
    [{ status: 'done', root_cause: PLACEHOLDER, updated_at: expect.any(Date) as unknown }],
  ]);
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

  await expect(createLogPreparation(db, authenticate)(job)).rejects.toThrow(
    'Workflow run is unavailable.',
  );
  expect(authenticate).not.toHaveBeenCalled();
});
