import { bigint, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { repositories } from './auth.js';
import { baseColumns } from './columns.js';
import {
  analysisStatusEnum,
  confidenceEnum,
  failureTypeEnum,
  severityEnum,
  testOutcomeEnum,
} from './enums.js';

export const workflowRuns = pgTable(
  'workflow_runs',
  {
    ...baseColumns(),
    repository_id: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    github_run_id: bigint('github_run_id', { mode: 'number' }).notNull().unique(),
    workflow_name: text('workflow_name').notNull(),
    head_sha: text('head_sha').notNull(),
    head_branch: text('head_branch').notNull(),
    pull_request_number: integer('pull_request_number'),
    conclusion: text('conclusion').notNull(),
    run_url: text('run_url').notNull(),
    received_at: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('workflow_runs_repository_idx').on(table.repository_id)],
);

export const analyses = pgTable(
  'analyses',
  {
    ...baseColumns(),
    workflow_run_id: uuid('workflow_run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    status: analysisStatusEnum('status').default('queued').notNull(),
    failure_type: failureTypeEnum('failure_type'),
    severity: severityEnum('severity'),
    confidence: confidenceEnum('confidence'),
    failed_jobs: jsonb('failed_jobs').$type<string[]>(),
    impact: text('impact'),
    root_cause: text('root_cause'),
    suggested_fix: text('suggested_fix'),
    failing_files: jsonb('failing_files').$type<string[]>(),
    error_fingerprint: text('error_fingerprint'),
    model_used: text('model_used'),
    tokens_in: integer('tokens_in'),
    tokens_out: integer('tokens_out'),
    latency_ms: integer('latency_ms'),
    github_comment_id: bigint('github_comment_id', { mode: 'number' }),
    error_message: text('error_message'),
  },
  (table) => [
    index('analyses_workflow_run_idx').on(table.workflow_run_id),
    index('analyses_error_fingerprint_idx').on(table.error_fingerprint),
  ],
);

export const testResults = pgTable(
  'test_results',
  {
    ...baseColumns(),
    analysis_id: uuid('analysis_id')
      .notNull()
      .references(() => analyses.id, { onDelete: 'cascade' }),
    repository_id: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    test_name: text('test_name').notNull(),
    file_path: text('file_path'),
    outcome: testOutcomeEnum('outcome').notNull(),
    seen_at: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('test_results_repo_seen_idx').on(table.repository_id, table.seen_at)],
);
