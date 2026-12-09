import { pgEnum } from 'drizzle-orm/pg-core';
import {
  ACCOUNT_TYPES,
  ANALYSIS_STATUSES,
  CONFIDENCE_LEVELS,
  FAILURE_TYPES,
  FEEDBACK_SIGNALS,
  FEEDBACK_SOURCES,
  INSTALLATION_STATUSES,
  MEMBER_ROLES,
  PLANS,
  SEVERITIES,
  TEST_OUTCOMES,
} from '@failscope/shared';

export const accountTypeEnum = pgEnum('account_type', ACCOUNT_TYPES);
export const planEnum = pgEnum('plan', PLANS);
export const installationStatusEnum = pgEnum('installation_status', INSTALLATION_STATUSES);
export const memberRoleEnum = pgEnum('member_role', MEMBER_ROLES);
export const analysisStatusEnum = pgEnum('analysis_status', ANALYSIS_STATUSES);
export const failureTypeEnum = pgEnum('failure_type', FAILURE_TYPES);
export const severityEnum = pgEnum('severity', SEVERITIES);
export const confidenceEnum = pgEnum('analysis_confidence', CONFIDENCE_LEVELS);
export const testOutcomeEnum = pgEnum('test_outcome', TEST_OUTCOMES);
export const feedbackSignalEnum = pgEnum('feedback_signal', FEEDBACK_SIGNALS);
export const feedbackSourceEnum = pgEnum('feedback_source', FEEDBACK_SOURCES);
