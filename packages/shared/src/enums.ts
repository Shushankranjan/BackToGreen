import { z } from 'zod';

export const ACCOUNT_TYPES = ['user', 'org'] as const;
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);
export type AccountType = z.infer<typeof accountTypeSchema>;

export const PLANS = ['free', 'starter', 'pro', 'business'] as const;
export const planSchema = z.enum(PLANS);
export type Plan = z.infer<typeof planSchema>;

export const INSTALLATION_STATUSES = ['active', 'suspended', 'removed'] as const;
export const installationStatusSchema = z.enum(INSTALLATION_STATUSES);
export type InstallationStatus = z.infer<typeof installationStatusSchema>;

export const MEMBER_ROLES = ['owner', 'admin', 'member'] as const;
export const memberRoleSchema = z.enum(MEMBER_ROLES);
export type MemberRole = z.infer<typeof memberRoleSchema>;

export const ANALYSIS_STATUSES = ['queued', 'processing', 'done', 'failed', 'skipped'] as const;
export const analysisStatusSchema = z.enum(ANALYSIS_STATUSES);
export type AnalysisStatus = z.infer<typeof analysisStatusSchema>;

export const FAILURE_TYPES = [
  'test_failure',
  'build_error',
  'dependency_error',
  'lint_error',
  'type_error',
  'timeout',
  'infra_error',
  'config_error',
  'unknown',
] as const;
export const failureTypeSchema = z.enum(FAILURE_TYPES);
export type FailureType = z.infer<typeof failureTypeSchema>;

export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const severitySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof severitySchema>;

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export const confidenceSchema = z.enum(CONFIDENCE_LEVELS);
export type Confidence = z.infer<typeof confidenceSchema>;

export const TEST_OUTCOMES = ['failed', 'passed'] as const;
export const testOutcomeSchema = z.enum(TEST_OUTCOMES);
export type TestOutcome = z.infer<typeof testOutcomeSchema>;

export const FEEDBACK_SIGNALS = ['helpful', 'not_helpful'] as const;
export const feedbackSignalSchema = z.enum(FEEDBACK_SIGNALS);
export type FeedbackSignal = z.infer<typeof feedbackSignalSchema>;

export const FEEDBACK_SOURCES = ['reaction', 'dashboard'] as const;
export const feedbackSourceSchema = z.enum(FEEDBACK_SOURCES);
export type FeedbackSource = z.infer<typeof feedbackSourceSchema>;
