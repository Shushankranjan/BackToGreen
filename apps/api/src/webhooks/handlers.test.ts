import { FakeQueue } from '@failscope/queue';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger.js';
import {
  handleInstallationEvent,
  handleInstallationRepositoriesEvent,
  handleWorkflowRunEvent,
} from './handlers.js';
import { InMemoryWebhookStore } from './store.js';
import installationCreated from './__fixtures__/installation.created.json' with { type: 'json' };
import reposAdded from './__fixtures__/installation_repositories.added.json' with { type: 'json' };
import workflowFailure from './__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };
import workflowSuccess from './__fixtures__/workflow_run.completed.success.json' with { type: 'json' };

function createTestLogger(): {
  logger: ReturnType<typeof createLogger>;
  entries: Array<{ level: string; message: string; context?: Record<string, unknown> }>;
} {
  const entries: Array<{ level: string; message: string; context?: Record<string, unknown> }> = [];
  const logger = createLogger('test-api', 'debug', (line) => {
    const parsed = JSON.parse(line) as {
      level: string;
      message: string;
      context?: Record<string, unknown>;
    };
    entries.push(parsed);
  });
  return { logger, entries };
}

describe('webhook handlers', () => {
  it('persists installation and repositories on installation.created', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();

    const result = await handleInstallationEvent(installationCreated, store, logger);
    expect(result).toEqual({ handled: true, action: 'created' });

    const installation = store.installations.get(987654);
    expect(installation?.accountLogin).toBe('acme-org');
    expect(installation?.accountType).toBe('org');
    expect(installation?.status).toBe('active');

    const repo = store.repositories.get(11223344);
    expect(repo?.fullName).toBe('acme-org/web-app');
    expect(repo?.active).toBe(true);
  });

  it('updates installation status on suspend and deleted', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();

    await handleInstallationEvent(installationCreated, store, logger);
    await handleInstallationEvent({ ...installationCreated, action: 'suspend' }, store, logger);
    expect(store.installations.get(987654)?.status).toBe('suspended');

    await handleInstallationEvent({ ...installationCreated, action: 'deleted' }, store, logger);
    expect(store.installations.get(987654)?.status).toBe('removed');
  });

  it('adds and deactivates repositories on installation_repositories events', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();

    await handleInstallationEvent(installationCreated, store, logger);
    await handleInstallationRepositoriesEvent(reposAdded, store, logger);

    expect(store.repositories.get(55667788)?.active).toBe(true);

    await handleInstallationRepositoriesEvent(
      {
        ...reposAdded,
        action: 'removed',
        repositories_added: [],
        repositories_removed: [
          {
            id: 55667788,
            full_name: 'acme-org/api-service',
            private: false,
          },
        ],
      },
      store,
      logger,
    );

    expect(store.repositories.get(55667788)?.active).toBe(false);
  });

  it('saves failed workflow_run and enqueues an analysis', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();
    const queue = new FakeQueue();

    await handleInstallationEvent(installationCreated, store, logger);
    const result = await handleWorkflowRunEvent(workflowFailure, store, logger, queue);

    expect(result).toEqual({ handled: true, action: 'completed', enqueued: true });
    const savedRun = store.workflowRuns.get(4455667788);
    expect(savedRun?.conclusion).toBe('failure');
    expect(savedRun?.pullRequestNumber).toBe(42);
    const delivery = await queue.receive();
    expect(delivery?.job?.analysis_id).toMatch(/^[a-f0-9-]{36}$/);
    expect(delivery?.job?.workflow_run_id).toBe(savedRun?.id);
  });

  it('saves successful workflow_run without enqueueing', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();
    const queue = new FakeQueue();

    await handleInstallationEvent(installationCreated, store, logger);
    const result = await handleWorkflowRunEvent(workflowSuccess, store, logger, queue);

    expect(result).toEqual({ handled: true, action: 'completed', enqueued: false });
    expect(store.workflowRuns.get(4455667799)?.conclusion).toBe('success');
    expect(await queue.receive()).toBeNull();
  });

  it('ignores non-completed workflow_run actions', async () => {
    const store = new InMemoryWebhookStore();
    const { logger } = createTestLogger();

    const result = await handleWorkflowRunEvent(
      { ...workflowFailure, action: 'requested' },
      store,
      logger,
      new FakeQueue(),
    );

    expect(result).toEqual({ handled: false, action: 'requested', reason: 'ignored_action' });
    expect(store.workflowRuns.size).toBe(0);
  });
});
