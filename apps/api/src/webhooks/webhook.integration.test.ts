import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  analyses,
  createDbClient,
  eq,
  installations,
  runMigrations,
  testResults,
  webhookEvents,
  workflowRuns,
} from '@failscope/db';
import { FakeQueue } from '@failscope/queue';
import { createAnalyzer } from '@failscope/worker/analyze';
import { createRunAnalysis } from '@failscope/worker/analyzeRun';
import { DrizzleAnalysisStore } from '@failscope/worker/store';
import { workOnce } from '@failscope/worker/worker';
import { createApiServer } from '../app.js';
import { createLogger } from '../logger.js';
import { DrizzleWebhookStore } from './drizzleStore.js';
import installation from './__fixtures__/installation.created.json' with { type: 'json' };
import workflow from './__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };

const secret = 'integration-secret';
const client = createDbClient();
const store = new DrizzleWebhookStore(client.db);
const analysisStore = new DrizzleAnalysisStore(client.db);
const analyze = createAnalyzer({ GEMINI_API_KEY: 'fixture-key' });
const unexpectedAnalysis = () => Promise.reject(new Error('Unexpected analysis request.'));

function geminiReply(text: string): Response {
  return Response.json({
    modelVersion: 'gemini-integration-test',
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 80 },
  });
}

let time = 0;
const queue = new FakeQueue(() => time);
const deliveryPrefix = randomUUID();
const installationId = randomInt(1_000_000_000, 2_000_000_000);
const repositoryId = installationId + 2_000_000_000;
const runId = repositoryId + 2_000_000_000;
const installationPayload = {
  ...installation,
  installation: { ...installation.installation, id: installationId },
  repositories: [{ ...workflow.repository, id: repositoryId }],
};
const workflowPayload = {
  ...workflow,
  installation: { ...workflow.installation, id: installationId },
  repository: { ...workflow.repository, id: repositoryId },
  workflow_run: { ...workflow.workflow_run, id: runId },
};
const server = createApiServer({
  webhookSecret: secret,
  store,
  queue,
  logger: createLogger('test', 'error', () => {}),
});
let baseUrl: string;

async function send(event: string, id: string, payload: unknown, valid = true): Promise<Response> {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', valid ? secret : 'invalid')
    .update(body)
    .digest('hex');
  return fetch(`${baseUrl}/webhooks/github`, {
    method: 'POST',
    headers: {
      'x-github-event': event,
      'x-github-delivery': `${deliveryPrefix}-${id}`,
      'x-hub-signature-256': `sha256=${signature}`,
    },
    body,
  });
}

describe('webhooks with PostgreSQL', () => {
  beforeAll(async () => {
    await runMigrations();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    baseUrl = `http://127.0.0.1:${String(address.port)}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      }),
    );
    try {
      await client.db
        .delete(installations)
        .where(eq(installations.github_installation_id, installationId));
      for (const id of ['rollback', 'installation', 'run', 'enqueue-retry', 'invalid-analysis']) {
        await client.db
          .delete(webhookEvents)
          .where(eq(webhookEvents.github_delivery_id, `${deliveryPrefix}-${id}`));
      }
    } finally {
      await client.pool.end();
    }
  });

  it('rolls back a failed delivery and accepts a retry', async () => {
    const rollbackId = `${deliveryPrefix}-rollback`;
    await expect(
      store.processDelivery(rollbackId, 'installation', async (tx) => {
        await tx.upsertInstallation({
          githubInstallationId: installationId,
          accountLogin: 'rollback',
          accountType: 'org',
          status: 'active',
        });
        throw new Error('failure');
      }),
    ).rejects.toThrow('failure');
    expect(
      await client.db
        .select()
        .from(installations)
        .where(eq(installations.github_installation_id, installationId)),
    ).toHaveLength(0);
    expect(
      await client.db
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.github_delivery_id, rollbackId)),
    ).toHaveLength(0);
    expect(await store.processDelivery(rollbackId, 'ping', () => Promise.resolve('ok'))).toEqual({
      duplicate: false,
      result: 'ok',
    });
  });

  it('processes a signed failed run through the queue once', async () => {
    expect((await send('workflow_run', 'bad-signature', workflowPayload, false)).status).toBe(401);
    expect((await send('installation', 'installation', installationPayload)).status).toBe(200);
    const responses = await Promise.all([
      send('workflow_run', 'run', workflowPayload),
      send('workflow_run', 'run', workflowPayload),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const bodies = await Promise.all(
      responses.map((response) => response.json() as Promise<{ status: string }>),
    );
    expect(bodies.map((body) => body.status).sort()).toEqual(['duplicate', 'ok']);
    const runs = await client.db
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.github_run_id, runId));
    expect(runs).toHaveLength(1);
    expect(runs[0]?.conclusion).toBe('failure');
    const [run] = runs;
    if (!run) throw new Error('Expected the persisted workflow run.');
    const readAnalysis = () =>
      client.db.select().from(analyses).where(eq(analyses.workflow_run_id, run.id));
    const queued = await readAnalysis();
    expect(queued).toHaveLength(1);
    const [analysis] = queued;
    if (!analysis) throw new Error('Expected a queued analysis.');
    expect(analysis.status).toBe('queued');

    const inspectProcessing = vi
      .spyOn(analysisStore, 'complete')
      .mockImplementationOnce(async (job, result) => {
        expect(job).toEqual({ analysis_id: analysis.id, workflow_run_id: run.id });
        expect((await readAnalysis())[0]?.status).toBe('processing');
        await DrizzleAnalysisStore.prototype.complete.call(analysisStore, job, result);
      });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ jobs: [{ id: 77, conclusion: 'failure' }] }))
      .mockResolvedValueOnce(
        new Response(
          'Error: runtime-log-marker in src/app.test.ts\nFAIL renders summary\nPASSWORD=fixture-password',
        ),
      )
      .mockResolvedValueOnce(geminiReply('invalid JSON'))
      .mockResolvedValueOnce(
        geminiReply(
          JSON.stringify({
            failure_type: 'test_failure',
            severity: 'medium',
            confidence: 'high',
            failed_job: 'test',
            impact: 'CI could not verify the summary.',
            root_cause: 'The summary test failed.',
            suggested_fix: 'Correct the summary rendering.',
            failing_files: ['src/app.test.ts'],
            failing_tests: ['renders summary', 'renders summary'],
          }),
        ),
      );
    const authenticate = vi.fn().mockResolvedValue('fake-token');
    const prepare = createRunAnalysis(client.db, authenticate, analyze);
    try {
      expect(await workOnce(queue, analysisStore, prepare)).toBe(true);
      expect(authenticate).toHaveBeenCalledExactlyOnceWith(installationId);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      for (const [, request] of fetchMock.mock.calls.slice(2)) {
        expect(request?.body).toContain('PASSWORD=[REDACTED]');
        expect(request?.body).not.toContain('fixture-password');
      }
    } finally {
      fetchMock.mockRestore();
    }
    expect(inspectProcessing).toHaveBeenCalledOnce();
    const completed = (await readAnalysis())[0];
    expect(completed).toEqual({
      ...analysis,
      status: 'done',
      failure_type: 'test_failure',
      severity: 'medium',
      confidence: 'high',
      failed_jobs: ['test'],
      impact: 'CI could not verify the summary.',
      root_cause: 'The summary test failed.',
      suggested_fix: 'Correct the summary rendering.',
      failing_files: ['src/app.test.ts'],
      error_fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
      model_used: 'gemini-integration-test',
      tokens_in: 400,
      tokens_out: 160,
      latency_ms: expect.any(Number) as unknown,
      updated_at: expect.any(Date) as unknown,
    });
    expect(await workOnce(queue, analysisStore, unexpectedAnalysis)).toBe(false);
    // SQS may deliver a duplicate even after a successful acknowledgement.
    await queue.enqueue({ analysis_id: analysis.id, workflow_run_id: run.id });
    expect(await workOnce(queue, analysisStore, unexpectedAnalysis)).toBe(true);
    expect(inspectProcessing).toHaveBeenCalledOnce();
    expect(
      await client.db.select().from(testResults).where(eq(testResults.analysis_id, analysis.id)),
    ).toEqual([
      expect.objectContaining({
        repository_id: run.repository_id,
        test_name: 'renders summary',
        outcome: 'failed',
      }) as unknown,
    ]);
    inspectProcessing.mockRestore();
  });

  it('rolls back a queue send failure and dead-letters a job after three processing attempts', async () => {
    const failingWorkflow = {
      ...workflowPayload,
      workflow_run: { ...workflowPayload.workflow_run, id: runId + 1 },
    };
    const enqueue = vi
      .spyOn(queue, 'enqueue')
      .mockRejectedValueOnce(new Error('queue unavailable'));
    expect((await send('installation', 'installation', installationPayload)).status).toBe(200);
    expect((await send('workflow_run', 'enqueue-retry', failingWorkflow)).status).toBe(500);
    const readRuns = () =>
      client.db
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.github_run_id, runId + 1));
    expect(await readRuns()).toHaveLength(0);
    expect((await send('workflow_run', 'enqueue-retry', failingWorkflow)).status).toBe(200);
    const [run] = await readRuns();
    if (!run) throw new Error('Expected the retried workflow run.');
    const readAnalysis = () =>
      client.db.select().from(analyses).where(eq(analyses.workflow_run_id, run.id));
    const prepare = vi.fn().mockRejectedValue(new Error('processing unavailable'));
    try {
      expect(await workOnce(queue, analysisStore, prepare)).toBe(true);
      time += 2000;
      expect(await workOnce(queue, analysisStore, prepare)).toBe(true);
      time += 4000;
      expect(await workOnce(queue, analysisStore, prepare)).toBe(true);
      expect(await workOnce(queue, analysisStore, prepare)).toBe(false);
      expect(prepare).toHaveBeenCalledTimes(3);
      const [failed] = await readAnalysis();
      expect(failed?.status).toBe('failed');
      expect(queue.deadLetters).toEqual([{ analysis_id: failed?.id, workflow_run_id: run.id }]);
    } finally {
      enqueue.mockRestore();
    }
  });

  it('persists a safe terminal error after two invalid Gemini replies', async () => {
    const githubRunId = runId + 2;
    const invalidWorkflow = {
      ...workflowPayload,
      workflow_run: { ...workflowPayload.workflow_run, id: githubRunId },
    };
    expect((await send('workflow_run', 'invalid-analysis', invalidWorkflow)).status).toBe(200);
    const [run] = await client.db
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.github_run_id, githubRunId));
    if (!run) throw new Error('Expected the persisted workflow run.');

    const network = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ jobs: [{ id: 77, conclusion: 'failure' }] }))
      .mockResolvedValueOnce(new Response('Error: runtime-log-marker'))
      .mockResolvedValueOnce(geminiReply('fixture-private-output'))
      .mockResolvedValueOnce(geminiReply('{}'));
    try {
      const prepare = createRunAnalysis(client.db, () => Promise.resolve('fixture-token'), analyze);
      expect(await workOnce(queue, analysisStore, prepare)).toBe(true);
      expect(network).toHaveBeenCalledTimes(4);
    } finally {
      network.mockRestore();
    }

    const [failed] = await client.db
      .select()
      .from(analyses)
      .where(eq(analyses.workflow_run_id, run.id));
    expect(failed).toMatchObject({
      status: 'failed',
      error_message: 'Gemini returned invalid analysis JSON after two attempts.',
      root_cause: null,
    });
    expect(await queue.receive()).toBeNull();
  });
});
