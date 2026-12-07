import { FakeQueue } from '@failscope/queue';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../logger.js';
import { processGitHubWebhook } from './processor.js';
import { InMemoryWebhookStore } from './store.js';
import installationCreated from './__fixtures__/installation.created.json' with { type: 'json' };
import workflowFailure from './__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };

const SECRET = 'test-webhook-secret';

function sign(rawBody: Buffer): string {
  return `sha256=${createHmac('sha256', SECRET).update(rawBody).digest('hex')}`;
}

describe('processGitHubWebhook', () => {
  it('retries a delivery when processing fails', async () => {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});
    const upsert = vi
      .spyOn(store, 'upsertInstallation')
      .mockRejectedValueOnce(new Error('database unavailable'));
    const rawBody = Buffer.from(JSON.stringify(installationCreated));
    const request = {
      rawBody,
      headers: { event: 'installation', deliveryId: 'retry', signature256: sign(rawBody) },
    };
    const deps = { webhookSecret: SECRET, store, logger, queue: new FakeQueue() };
    expect((await processGitHubWebhook(request, deps)).statusCode).toBe(500);
    expect((await processGitHubWebhook(request, deps)).statusCode).toBe(200);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(store.installations.size).toBe(1);
  });

  it('processes concurrent duplicate deliveries only once', async () => {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});
    const upsert = vi.spyOn(store, 'upsertInstallation');
    const rawBody = Buffer.from(JSON.stringify(installationCreated));
    const request = {
      rawBody,
      headers: { event: 'installation', deliveryId: 'concurrent', signature256: sign(rawBody) },
    };
    const deps = { webhookSecret: SECRET, store, logger, queue: new FakeQueue() };
    const results = await Promise.all([
      processGitHubWebhook(request, deps),
      processGitHubWebhook(request, deps),
    ]);
    expect(results.map((result) => result.body.status).sort()).toEqual(['duplicate', 'ok']);
    expect(upsert).toHaveBeenCalledTimes(1);
  });
  it('returns 401 for bad signatures', async () => {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});
    const rawBody = Buffer.from(JSON.stringify(workflowFailure), 'utf8');

    const response = await processGitHubWebhook(
      {
        rawBody,
        headers: {
          event: 'workflow_run',
          deliveryId: 'deliv-bad-sig',
          signature256: 'sha256=0000000000000000000000000000000000000000000000000000000000000000',
        },
      },
      { webhookSecret: SECRET, store, logger, queue: new FakeQueue() },
    );

    expect(response.statusCode).toBe(401);
    expect(store.deliveries.size).toBe(0);
  });

  it('ignores duplicate deliveries with 200', async () => {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});

    const installBody = Buffer.from(JSON.stringify(installationCreated), 'utf8');
    await processGitHubWebhook(
      {
        rawBody: installBody,
        headers: {
          event: 'installation',
          deliveryId: 'deliv-install-1',
          signature256: sign(installBody),
        },
      },
      { webhookSecret: SECRET, store, logger, queue: new FakeQueue() },
    );

    const runBody = Buffer.from(JSON.stringify(workflowFailure), 'utf8');
    const first = await processGitHubWebhook(
      {
        rawBody: runBody,
        headers: {
          event: 'workflow_run',
          deliveryId: 'deliv-run-1',
          signature256: sign(runBody),
        },
      },
      { webhookSecret: SECRET, store, logger, queue: new FakeQueue() },
    );
    expect(first.statusCode).toBe(200);
    expect(first.body.status).toBe('ok');

    const duplicate = await processGitHubWebhook(
      {
        rawBody: runBody,
        headers: {
          event: 'workflow_run',
          deliveryId: 'deliv-run-1',
          signature256: sign(runBody),
        },
      },
      { webhookSecret: SECRET, store, logger, queue: new FakeQueue() },
    );
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.body.status).toBe('duplicate');
    expect(store.workflowRuns.size).toBe(1);
  });

  it('returns 200 ignored for unhandled event types', async () => {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});
    const rawBody = Buffer.from(JSON.stringify({ zen: 'Keep it logically awesome.' }), 'utf8');

    const response = await processGitHubWebhook(
      {
        rawBody,
        headers: {
          event: 'ping',
          deliveryId: 'deliv-ping-1',
          signature256: sign(rawBody),
        },
      },
      { webhookSecret: SECRET, store, logger, queue: new FakeQueue() },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.status).toBe('ignored');
    expect(store.deliveries.get('deliv-ping-1')?.processed).toBe(true);
  });
});
