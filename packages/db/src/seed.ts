import { pathToFileURL } from 'node:url';
import { createDbClient, type Database } from './client.js';
import { loadEnvFromRoot } from './env.js';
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

const SEED_IDS = {
  user: '00000000-0000-4000-8000-000000000001',
  installation: '00000000-0000-4000-8000-000000000002',
  membership: '00000000-0000-4000-8000-000000000003',
  repository: '00000000-0000-4000-8000-000000000004',
  workflowRun: '00000000-0000-4000-8000-000000000005',
  analysis: '00000000-0000-4000-8000-000000000006',
  testResult1: '00000000-0000-4000-8000-000000000007',
  testResult2: '00000000-0000-4000-8000-000000000008',
  usageCounter: '00000000-0000-4000-8000-000000000009',
  feedback: '00000000-0000-4000-8000-000000000010',
  webhookEvent: '00000000-0000-4000-8000-000000000011',
} as const;

export interface SeedResult {
  tablesSeeded: number;
}

/**
 * Populates the database with deterministic development sample data across all tables.
 * Safe to invoke multiple times (uses onConflictDoNothing).
 */
export async function seedDatabase(db: Database): Promise<SeedResult> {
  const seedTime = new Date('2026-01-15T12:00:00.000Z');
  const period = '2026-01';

  await db
    .insert(users)
    .values({
      id: SEED_IDS.user,
      github_user_id: 100001,
      login: 'demo-dev',
      email: 'demo-dev@example.com',
      avatar_url: 'https://avatars.githubusercontent.com/u/100001',
    })
    .onConflictDoNothing();

  await db
    .insert(installations)
    .values({
      id: SEED_IDS.installation,
      github_installation_id: 200001,
      account_login: 'demo-org',
      account_type: 'org',
      plan: 'free',
      status: 'active',
      stripe_customer_id: null,
    })
    .onConflictDoNothing();

  await db
    .insert(installationMembers)
    .values({
      id: SEED_IDS.membership,
      installation_id: SEED_IDS.installation,
      user_id: SEED_IDS.user,
      role: 'owner',
    })
    .onConflictDoNothing();

  await db
    .insert(repositories)
    .values({
      id: SEED_IDS.repository,
      installation_id: SEED_IDS.installation,
      github_repo_id: 300001,
      full_name: 'demo-org/sample-service',
      is_private: false,
      active: true,
    })
    .onConflictDoNothing();

  await db
    .insert(workflowRuns)
    .values({
      id: SEED_IDS.workflowRun,
      repository_id: SEED_IDS.repository,
      github_run_id: 400001,
      workflow_name: 'CI',
      head_sha: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
      head_branch: 'feat/add-auth',
      pull_request_number: 12,
      conclusion: 'failure',
      run_url: 'https://github.com/demo-org/sample-service/actions/runs/400001',
      received_at: seedTime,
    })
    .onConflictDoNothing();

  await db
    .insert(analyses)
    .values({
      id: SEED_IDS.analysis,
      workflow_run_id: SEED_IDS.workflowRun,
      status: 'done',
      failure_type: 'test_failure',
      severity: 'high',
      failed_jobs: ['unit-tests'],
      impact: 'Pull request checks fail on the unit-tests job.',
      root_cause:
        'The token expiry test expected 401 but received 500 due to an unset test secret.',
      suggested_fix:
        'Set a deterministic test secret in vitest setup before importing the auth module.',
      failing_files: ['src/auth/token.test.ts'],
      error_fingerprint: 'test_failure:expected_401_received_500',
      model_used: 'gemini-2.5-flash',
      tokens_in: 840,
      tokens_out: 165,
      latency_ms: 1420,
      github_comment_id: 900001,
      error_message: null,
    })
    .onConflictDoNothing();

  await db
    .insert(testResults)
    .values([
      {
        id: SEED_IDS.testResult1,
        analysis_id: SEED_IDS.analysis,
        repository_id: SEED_IDS.repository,
        test_name: 'rejects expired token',
        file_path: 'src/auth/token.test.ts',
        outcome: 'failed',
        seen_at: seedTime,
      },
      {
        id: SEED_IDS.testResult2,
        analysis_id: SEED_IDS.analysis,
        repository_id: SEED_IDS.repository,
        test_name: 'accepts valid token',
        file_path: 'src/auth/token.test.ts',
        outcome: 'passed',
        seen_at: seedTime,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(usageCounters)
    .values({
      id: SEED_IDS.usageCounter,
      installation_id: SEED_IDS.installation,
      period,
      analyses_used: 1,
    })
    .onConflictDoNothing();

  await db
    .insert(feedback)
    .values({
      id: SEED_IDS.feedback,
      analysis_id: SEED_IDS.analysis,
      signal: 'helpful',
      source: 'reaction',
    })
    .onConflictDoNothing();

  await db
    .insert(webhookEvents)
    .values({
      id: SEED_IDS.webhookEvent,
      github_delivery_id: 'seed-delivery-0001',
      event_type: 'workflow_run',
      received_at: seedTime,
      processed: true,
    })
    .onConflictDoNothing();

  return { tablesSeeded: 10 };
}

async function main(): Promise<void> {
  loadEnvFromRoot();
  const { db, pool } = createDbClient();
  try {
    const result = await seedDatabase(db);
    console.log(`Seed complete (${String(result.tablesSeeded)} tables).`);
  } finally {
    await pool.end();
  }
}

const entryArg = process.argv[1];
if (entryArg && import.meta.url === pathToFileURL(entryArg).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown seed error';
    console.error('Seed failed:', message);
    process.exitCode = 1;
  });
}
