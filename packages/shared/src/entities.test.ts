import { describe, expect, it } from 'vitest';
import {
  analysisSchema,
  feedbackSchema,
  installationMemberSchema,
  installationSchema,
  repositorySchema,
  testResultSchema,
  usageCounterSchema,
  usagePeriodSchema,
  userSchema,
  webhookEventSchema,
  workflowRunSchema,
} from './entities.js';

const uuid1 = '11111111-1111-4111-8111-111111111111';
const uuid2 = '22222222-2222-4222-8222-222222222222';
const now = new Date('2026-01-15T12:00:00.000Z');

describe('entity schemas', () => {
  it('validates all 10 data model entities', () => {
    expect(
      userSchema.parse({
        id: uuid1,
        github_user_id: 1001,
        login: 'octocat',
        email: 'octocat@example.com',
        avatar_url: 'https://avatars.githubusercontent.com/u/1001',
        created_at: now,
        updated_at: now,
      }).login,
    ).toBe('octocat');

    expect(
      installationSchema.parse({
        id: uuid1,
        github_installation_id: 2002,
        account_login: 'acme-org',
        account_type: 'org',
        plan: 'free',
        status: 'active',
        stripe_customer_id: null,
        created_at: now,
        updated_at: now,
      }).plan,
    ).toBe('free');

    expect(
      installationMemberSchema.parse({
        id: uuid1,
        installation_id: uuid1,
        user_id: uuid2,
        role: 'owner',
        created_at: now,
        updated_at: now,
      }).role,
    ).toBe('owner');

    expect(
      repositorySchema.parse({
        id: uuid1,
        installation_id: uuid2,
        github_repo_id: 3003,
        full_name: 'acme-org/web-app',
        is_private: true,
        active: true,
        created_at: now,
        updated_at: now,
      }).full_name,
    ).toBe('acme-org/web-app');

    expect(
      workflowRunSchema.parse({
        id: uuid1,
        repository_id: uuid2,
        github_run_id: 4004,
        workflow_name: 'CI',
        head_sha: 'abc123def456',
        head_branch: 'feat/login',
        pull_request_number: 42,
        conclusion: 'failure',
        run_url: 'https://github.com/acme-org/web-app/actions/runs/4004',
        received_at: now,
        created_at: now,
        updated_at: now,
      }).pull_request_number,
    ).toBe(42);

    expect(
      analysisSchema.parse({
        id: uuid1,
        workflow_run_id: uuid2,
        status: 'queued',
        failure_type: null,
        severity: null,
        failed_jobs: null,
        impact: null,
        root_cause: null,
        suggested_fix: null,
        failing_files: null,
        error_fingerprint: null,
        model_used: null,
        tokens_in: null,
        tokens_out: null,
        latency_ms: null,
        github_comment_id: null,
        error_message: null,
        created_at: now,
        updated_at: now,
      }).status,
    ).toBe('queued');

    expect(
      testResultSchema.parse({
        id: uuid1,
        analysis_id: uuid1,
        repository_id: uuid2,
        test_name: 'handles timeouts',
        file_path: 'src/client.test.ts',
        outcome: 'failed',
        seen_at: now,
        created_at: now,
        updated_at: now,
      }).outcome,
    ).toBe('failed');

    expect(
      usageCounterSchema.parse({
        id: uuid1,
        installation_id: uuid2,
        period: '2026-01',
        analyses_used: 3,
        created_at: now,
        updated_at: now,
      }).analyses_used,
    ).toBe(3);

    expect(
      feedbackSchema.parse({
        id: uuid1,
        analysis_id: uuid2,
        signal: 'helpful',
        source: 'reaction',
        created_at: now,
        updated_at: now,
      }).signal,
    ).toBe('helpful');

    expect(
      webhookEventSchema.parse({
        id: uuid1,
        github_delivery_id: 'delivery-123',
        event_type: 'workflow_run',
        received_at: now,
        processed: false,
        created_at: now,
        updated_at: now,
      }).processed,
    ).toBe(false);
  });

  it('rejects invalid usage period format', () => {
    expect(usagePeriodSchema.safeParse('2026-01').success).toBe(true);
    expect(usagePeriodSchema.safeParse('2026-13').success).toBe(false);
    expect(usagePeriodSchema.safeParse('2026-1').success).toBe(false);
  });

  it('rejects invalid UUIDs', () => {
    expect(() =>
      feedbackSchema.parse({
        id: 'not-a-uuid',
        analysis_id: uuid2,
        signal: 'helpful',
        source: 'dashboard',
        created_at: now,
        updated_at: now,
      }),
    ).toThrow();
  });
});
