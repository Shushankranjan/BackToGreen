import { afterEach, expect, it, vi } from 'vitest';
import { downloadJobLog, listFailedJobs } from './jobs.js';

const run = { repository: 'octo/test', runId: 30, installationId: 42 };

afterEach(() => vi.unstubAllGlobals());

it('paginates jobs and returns unique IDs for failures and timeouts', async () => {
  const jobs = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    conclusion: index === 0 ? 'failure' : 'success',
  }));
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ jobs }))
    .mockResolvedValueOnce(
      Response.json({
        jobs: [
          { id: 1, conclusion: 'failure' },
          { id: 101, conclusion: 'timed_out' },
          { id: 102, conclusion: 'cancelled' },
          { id: 103, conclusion: null },
        ],
      }),
    );
  vi.stubGlobal('fetch', fetchMock);

  await expect(listFailedJobs(run, 'fake-token')).resolves.toEqual([1, 101]);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    'https://api.github.com/repos/octo/test/actions/runs/30/jobs?filter=latest&per_page=100&page=1',
    'https://api.github.com/repos/octo/test/actions/runs/30/jobs?filter=latest&per_page=100&page=2',
  ]);
});

it('follows the HTTPS log redirect without forwarding the installation token', async () => {
  const location = 'https://logs.example.test/job?signed=fake';
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.redirect(location))
    .mockResolvedValueOnce(new Response('Error: test failure'));
  vi.stubGlobal('fetch', fetchMock);
  await expect(downloadJobLog(run.repository, 1, 'fake-token')).resolves.toBe(
    'Error: test failure',
  );
  const [apiCall, download] = fetchMock.mock.calls;
  expect(apiCall?.[0]).toBe('https://api.github.com/repos/octo/test/actions/jobs/1/logs');
  expect(new Headers(apiCall?.[1]?.headers).get('authorization')).toBe('Bearer fake-token');
  expect(apiCall?.[1]?.redirect).toBe('manual');
  expect(download?.[0]).toEqual(new URL(location));
  expect(download?.[1]?.headers).toBeUndefined();
  expect(download?.[1]?.redirect).toBe('error');
});

it('rejects malformed job responses and unsafe log redirects', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ jobs: [{ id: 1 }] }))
    .mockResolvedValueOnce(Response.redirect('http://logs.example.test/job'));
  vi.stubGlobal('fetch', fetchMock);
  await expect(listFailedJobs(run, 'fake-token')).rejects.toThrow('invalid job');
  await expect(downloadJobLog(run.repository, 1, 'fake-token')).rejects.toThrow(
    'invalid log download URL',
  );
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('cancels oversized log streams before reading more data', async () => {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(32 * 1024 * 1024 + 1));
    },
    cancel,
  });
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(stream)));
  await expect(downloadJobLog(run.repository, 1, 'fake-token')).rejects.toThrow('download limit');
  expect(cancel).toHaveBeenCalledOnce();
});
