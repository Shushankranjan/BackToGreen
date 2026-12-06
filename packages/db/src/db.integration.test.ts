import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type DbClient } from './client.js';
import { loadEnvFromRoot } from './env.js';
import { runMigrations } from './migrate.js';
import {
  analyses,
  feedback,
  installationMembers,
  installations,
  repositories,
  testResults,
  usageCounters,
  users,
  webhookEvents,
  workflowRuns,
} from './schema/index.js';
import { seedDatabase } from './seed.js';

loadEnvFromRoot();

describe('database migrations, seed, and CRUD', () => {
  let client: DbClient | undefined;

  beforeAll(async () => {
    await runMigrations();
    client = createDbClient();
  });

  afterAll(async () => {
    await client?.pool.end();
  });

  it('seeds all 10 tables idempotently', async () => {
    if (!client) {
      throw new Error('Database client was not initialized');
    }
    const first = await seedDatabase(client.db);
    const second = await seedDatabase(client.db);
    expect(first.tablesSeeded).toBe(10);
    expect(second.tablesSeeded).toBe(10);
  });

  it('inserts and reads one row per table', async () => {
    if (!client) {
      throw new Error('Database client was not initialized');
    }
    const suffix = Date.now();
    const userId = randomUUID();
    const installationId = randomUUID();
    const membershipId = randomUUID();
    const repositoryId = randomUUID();
    const workflowRunId = randomUUID();
    const analysisId = randomUUID();
    const testResultId = randomUUID();
    const usageCounterId = randomUUID();
    const feedbackId = randomUUID();
    const webhookEventId = randomUUID();

    try {
      const [insertedUser] = await client.db
        .insert(users)
        .values({
          id: userId,
          github_user_id: suffix,
          login: `test-user-${String(suffix)}`,
          email: 'test@example.com',
          avatar_url: 'https://avatars.githubusercontent.com/u/1',
        })
        .returning();
      expect(insertedUser?.id).toBe(userId);

      const [readUser] = await client.db.select().from(users).where(eq(users.id, userId));
      expect(readUser?.login).toBe(`test-user-${String(suffix)}`);

      await client.db.insert(installations).values({
        id: installationId,
        github_installation_id: suffix + 1,
        account_login: `test-org-${String(suffix)}`,
        account_type: 'org',
        plan: 'free',
        status: 'active',
      });
      const [readInstallation] = await client.db
        .select()
        .from(installations)
        .where(eq(installations.id, installationId));
      expect(readInstallation?.account_type).toBe('org');

      await client.db.insert(installationMembers).values({
        id: membershipId,
        installation_id: installationId,
        user_id: userId,
        role: 'owner',
      });
      const [readMembership] = await client.db
        .select()
        .from(installationMembers)
        .where(eq(installationMembers.id, membershipId));
      expect(readMembership?.role).toBe('owner');

      await client.db.insert(repositories).values({
        id: repositoryId,
        installation_id: installationId,
        github_repo_id: suffix + 2,
        full_name: `test-org/repo-${String(suffix)}`,
        is_private: true,
        active: true,
      });
      const [readRepo] = await client.db
        .select()
        .from(repositories)
        .where(eq(repositories.id, repositoryId));
      expect(readRepo?.is_private).toBe(true);

      await client.db.insert(workflowRuns).values({
        id: workflowRunId,
        repository_id: repositoryId,
        github_run_id: suffix + 3,
        workflow_name: 'CI',
        head_sha: '0123456789abcdef0123456789abcdef01234567',
        head_branch: 'main',
        pull_request_number: 42,
        conclusion: 'failure',
        run_url: 'https://github.com/test-org/repo/actions/runs/1',
      });
      const [readRun] = await client.db
        .select()
        .from(workflowRuns)
        .where(eq(workflowRuns.id, workflowRunId));
      expect(readRun?.pull_request_number).toBe(42);

      await client.db.insert(analyses).values({
        id: analysisId,
        workflow_run_id: workflowRunId,
        status: 'done',
        failure_type: 'test_failure',
        severity: 'high',
        failed_jobs: ['test'],
        impact: 'CI blocked.',
        root_cause: 'Assertion failed.',
        suggested_fix: 'Fix the assertion.',
        failing_files: ['src/index.test.ts'],
        error_fingerprint: 'test_failure:assertion',
        model_used: 'gemini-2.5-flash',
        tokens_in: 100,
        tokens_out: 50,
        latency_ms: 500,
      });
      const [readAnalysis] = await client.db
        .select()
        .from(analyses)
        .where(eq(analyses.id, analysisId));
      expect(readAnalysis?.failure_type).toBe('test_failure');
      expect(readAnalysis?.failed_jobs).toEqual(['test']);

      await client.db.insert(testResults).values({
        id: testResultId,
        analysis_id: analysisId,
        repository_id: repositoryId,
        test_name: 'handles valid input',
        file_path: 'src/index.test.ts',
        outcome: 'failed',
      });
      const [readTestResult] = await client.db
        .select()
        .from(testResults)
        .where(eq(testResults.id, testResultId));
      expect(readTestResult?.outcome).toBe('failed');

      await client.db.insert(usageCounters).values({
        id: usageCounterId,
        installation_id: installationId,
        period: '2026-12',
        analyses_used: 3,
      });
      const [readCounter] = await client.db
        .select()
        .from(usageCounters)
        .where(eq(usageCounters.id, usageCounterId));
      expect(readCounter?.analyses_used).toBe(3);

      await client.db.insert(feedback).values({
        id: feedbackId,
        analysis_id: analysisId,
        signal: 'helpful',
        source: 'dashboard',
      });
      const [readFeedback] = await client.db
        .select()
        .from(feedback)
        .where(eq(feedback.id, feedbackId));
      expect(readFeedback?.signal).toBe('helpful');

      await client.db.insert(webhookEvents).values({
        id: webhookEventId,
        github_delivery_id: `delivery-${String(suffix)}`,
        event_type: 'workflow_run',
        processed: true,
      });
      const [readEvent] = await client.db
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.id, webhookEventId));
      expect(readEvent?.processed).toBe(true);
    } finally {
      await client.db.delete(webhookEvents).where(eq(webhookEvents.id, webhookEventId));
      await client.db.delete(installations).where(eq(installations.id, installationId));
      await client.db.delete(users).where(eq(users.id, userId));
    }
  });
});
