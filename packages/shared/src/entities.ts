import { z } from 'zod';
import {
  accountTypeSchema,
  analysisStatusSchema,
  confidenceSchema,
  failureTypeSchema,
  feedbackSignalSchema,
  feedbackSourceSchema,
  installationStatusSchema,
  memberRoleSchema,
  planSchema,
  severitySchema,
  testOutcomeSchema,
} from './enums.js';

export const uuidSchema = z.string().uuid();
export const timestampSchema = z.coerce.date();
export const usagePeriodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, {
  message: 'Expected period in YYYY-MM format',
});

const baseEntityFields = {
  id: uuidSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema,
};

export const userSchema = z.object({
  ...baseEntityFields,
  github_user_id: z.number().int().positive(),
  login: z.string().min(1),
  email: z.string().email().nullable(),
  avatar_url: z.string().url().nullable(),
});
export type User = z.infer<typeof userSchema>;

export const installationSchema = z.object({
  ...baseEntityFields,
  github_installation_id: z.number().int().positive(),
  account_login: z.string().min(1),
  account_type: accountTypeSchema,
  plan: planSchema,
  status: installationStatusSchema,
  stripe_customer_id: z.string().min(1).nullable(),
});
export type Installation = z.infer<typeof installationSchema>;

export const installationMemberSchema = z.object({
  ...baseEntityFields,
  installation_id: uuidSchema,
  user_id: uuidSchema,
  role: memberRoleSchema,
});
export type InstallationMember = z.infer<typeof installationMemberSchema>;

export const repositorySchema = z.object({
  ...baseEntityFields,
  installation_id: uuidSchema,
  github_repo_id: z.number().int().positive(),
  full_name: z.string().min(1),
  is_private: z.boolean(),
  active: z.boolean(),
});
export type Repository = z.infer<typeof repositorySchema>;

export const workflowRunSchema = z.object({
  ...baseEntityFields,
  repository_id: uuidSchema,
  github_run_id: z.number().int().positive(),
  workflow_name: z.string().min(1),
  head_sha: z.string().min(1),
  head_branch: z.string().min(1),
  pull_request_number: z.number().int().positive().nullable(),
  conclusion: z.string().min(1),
  run_url: z.string().url(),
  received_at: timestampSchema,
});
export type WorkflowRun = z.infer<typeof workflowRunSchema>;

export const analysisSchema = z.object({
  ...baseEntityFields,
  workflow_run_id: uuidSchema,
  status: analysisStatusSchema,
  failure_type: failureTypeSchema.nullable(),
  severity: severitySchema.nullable(),
  confidence: confidenceSchema.nullable().default(null),
  failed_jobs: z.array(z.string()).nullable(),
  impact: z.string().nullable(),
  root_cause: z.string().nullable(),
  suggested_fix: z.string().nullable(),
  failing_files: z.array(z.string()).nullable(),
  error_fingerprint: z.string().nullable(),
  model_used: z.string().nullable(),
  tokens_in: z.number().int().nonnegative().nullable(),
  tokens_out: z.number().int().nonnegative().nullable(),
  latency_ms: z.number().int().nonnegative().nullable(),
  github_comment_id: z.number().int().positive().nullable(),
  error_message: z.string().nullable(),
});
export type Analysis = z.infer<typeof analysisSchema>;

export const testResultSchema = z.object({
  ...baseEntityFields,
  analysis_id: uuidSchema,
  repository_id: uuidSchema,
  test_name: z.string().min(1),
  file_path: z.string().min(1).nullable(),
  outcome: testOutcomeSchema,
  seen_at: timestampSchema,
});
export type TestResult = z.infer<typeof testResultSchema>;

export const usageCounterSchema = z.object({
  ...baseEntityFields,
  installation_id: uuidSchema,
  period: usagePeriodSchema,
  analyses_used: z.number().int().nonnegative(),
});
export type UsageCounter = z.infer<typeof usageCounterSchema>;

export const feedbackSchema = z.object({
  ...baseEntityFields,
  analysis_id: uuidSchema,
  signal: feedbackSignalSchema,
  source: feedbackSourceSchema,
});
export type Feedback = z.infer<typeof feedbackSchema>;

export const webhookEventSchema = z.object({
  ...baseEntityFields,
  github_delivery_id: z.string().min(1),
  event_type: z.string().min(1),
  received_at: timestampSchema,
  processed: z.boolean(),
});
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
