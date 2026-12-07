import { FakeQueue } from '@failscope/queue';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiServer } from './app.js';
import { createLogger } from './logger.js';
import { InMemoryWebhookStore } from './webhooks/store.js';
import installationCreated from './webhooks/__fixtures__/installation.created.json' with { type: 'json' };
import workflowFailure from './webhooks/__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };

const SECRET = 'http-test-secret';

function sign(payload: string): string {
  return `sha256=${createHmac('sha256', SECRET).update(payload).digest('hex')}`;
}

describe('API HTTP server', () => {
  const servers: Array<ReturnType<typeof createApiServer>> = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => {
              resolve();
            });
          }),
      ),
    );
    servers.length = 0;
  });

  async function startTestServer(): Promise<{
    baseUrl: string;
    store: InMemoryWebhookStore;
  }> {
    const store = new InMemoryWebhookStore();
    const logger = createLogger('test-api', 'error', () => {});
    const server = createApiServer({
      webhookSecret: SECRET,
      store,
      logger,
      queue: new FakeQueue(),
    });
    servers.push(server);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const address = server.address() as AddressInfo;
    return {
      baseUrl: `http://127.0.0.1:${String(address.port)}`,
      store,
    };
  }

  it('serves GET /health', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
  });

  it('rejects bad webhook signatures with 401 and processes valid webhooks', async () => {
    const { baseUrl, store } = await startTestServer();

    const badRes = await fetch(`${baseUrl}/webhooks/github`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'workflow_run',
        'x-github-delivery': 'http-deliv-1',
        'x-hub-signature-256': 'sha256=invalid',
      },
      body: JSON.stringify(workflowFailure),
    });
    expect(badRes.status).toBe(401);

    const installPayload = JSON.stringify(installationCreated);
    const installRes = await fetch(`${baseUrl}/webhooks/github`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'installation',
        'x-github-delivery': 'http-deliv-install',
        'x-hub-signature-256': sign(installPayload),
      },
      body: installPayload,
    });
    expect(installRes.status).toBe(200);

    const runPayload = JSON.stringify(workflowFailure);
    const runRes = await fetch(`${baseUrl}/webhooks/github`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'workflow_run',
        'x-github-delivery': 'http-deliv-run',
        'x-hub-signature-256': sign(runPayload),
      },
      body: runPayload,
    });
    expect(runRes.status).toBe(200);
    expect(store.workflowRuns.size).toBe(1);
  });
});
