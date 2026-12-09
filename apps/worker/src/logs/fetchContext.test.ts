import { afterEach, expect, it, vi } from 'vitest';
import { fetchFailureContext } from './fetchContext.js';

const run = { installationId: 42, repository: 'octo/test', runId: 30 };

afterEach(() => vi.unstubAllGlobals());

it('returns redacted error context from each failed job', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          jobs: [
            { id: 1, conclusion: 'failure' },
            { id: 2, conclusion: 'failure' },
          ],
        }),
      )
      .mockResolvedValueOnce(new Response('Error: compile\nPASSWORD=fixture-password'))
      .mockResolvedValueOnce(new Response('FAIL test case')),
  );
  await expect(fetchFailureContext(run, () => Promise.resolve('fake-token'))).resolves.toBe(
    'Error: compile\nPASSWORD=[REDACTED]\nFAIL test case',
  );
});

it('rejects a failed download using a generic error', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ jobs: [{ id: 1, conclusion: 'failure' }] }))
      .mockResolvedValueOnce(new Response('sensitive response', { status: 404 })),
  );
  await expect(fetchFailureContext(run, () => Promise.resolve('fake-token'))).rejects.toThrow(
    /^GitHub log download failed \(HTTP 404\)\.$/,
  );
});
