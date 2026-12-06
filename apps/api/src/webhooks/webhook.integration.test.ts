import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, eq, installations, webhookEvents, workflowRuns } from '@failscope/db';
import { createApiServer } from '../app.js';
import { createLogger } from '../logger.js';
import { DrizzleWebhookStore } from './drizzleStore.js';
import installation from './__fixtures__/installation.created.json' with { type: 'json' };
import workflow from './__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };

const secret = 'integration-secret';
const client = createDbClient();
const store = new DrizzleWebhookStore(client.db);
const server = createApiServer({
  webhookSecret: secret,
  store,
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
      'x-github-delivery': id,
      'x-hub-signature-256': `sha256=${signature}`,
    },
    body,
  });
}

describe('webhooks with PostgreSQL', () => {
  beforeAll(async () => {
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
    await client.pool.end();
  });

  it('rolls back a failed delivery and accepts a retry', async () => {
    await expect(
      store.processDelivery('rollback', 'installation', async (tx) => {
        await tx.upsertInstallation({
          githubInstallationId: 987654321,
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
        .where(eq(installations.github_installation_id, 987654321)),
    ).toHaveLength(0);
    expect(
      await client.db
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.github_delivery_id, 'rollback')),
    ).toHaveLength(0);
    expect(await store.processDelivery('rollback', 'ping', () => Promise.resolve('ok'))).toEqual({
      duplicate: false,
      result: 'ok',
    });
  });

  it('persists a signed failed run and ignores duplicate deliveries', async () => {
    expect((await send('workflow_run', 'bad-signature', workflow, false)).status).toBe(401);
    expect((await send('installation', 'installation', installation)).status).toBe(200);
    const responses = await Promise.all([
      send('workflow_run', 'run', workflow),
      send('workflow_run', 'run', workflow),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const bodies = await Promise.all(
      responses.map((response) => response.json() as Promise<{ status: string }>),
    );
    expect(bodies.map((body) => body.status).sort()).toEqual(['duplicate', 'ok']);
    const runs = await client.db
      .select()
      .from(workflowRuns)
      .where(eq(workflowRuns.github_run_id, workflow.workflow_run.id));
    expect(runs).toHaveLength(1);
    expect(runs[0]?.conclusion).toBe('failure');
  });
});
