import { relations } from 'drizzle-orm';
import { installationMembers, installations, repositories, users } from './auth.js';
import { feedback, usageCounters } from './billing.js';
import { analyses, testResults, workflowRuns } from './ci.js';

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(installationMembers),
}));

export const installationsRelations = relations(installations, ({ many }) => ({
  members: many(installationMembers),
  repositories: many(repositories),
  usageCounters: many(usageCounters),
}));

export const installationMembersRelations = relations(installationMembers, ({ one }) => ({
  installation: one(installations, {
    fields: [installationMembers.installation_id],
    references: [installations.id],
  }),
  user: one(users, {
    fields: [installationMembers.user_id],
    references: [users.id],
  }),
}));

export const repositoriesRelations = relations(repositories, ({ one, many }) => ({
  installation: one(installations, {
    fields: [repositories.installation_id],
    references: [installations.id],
  }),
  workflowRuns: many(workflowRuns),
  testResults: many(testResults),
}));

export const workflowRunsRelations = relations(workflowRuns, ({ one, many }) => ({
  repository: one(repositories, {
    fields: [workflowRuns.repository_id],
    references: [repositories.id],
  }),
  analyses: many(analyses),
}));

export const analysesRelations = relations(analyses, ({ one, many }) => ({
  workflowRun: one(workflowRuns, {
    fields: [analyses.workflow_run_id],
    references: [workflowRuns.id],
  }),
  testResults: many(testResults),
  feedback: many(feedback),
}));

export const testResultsRelations = relations(testResults, ({ one }) => ({
  analysis: one(analyses, {
    fields: [testResults.analysis_id],
    references: [analyses.id],
  }),
  repository: one(repositories, {
    fields: [testResults.repository_id],
    references: [repositories.id],
  }),
}));

export const usageCountersRelations = relations(usageCounters, ({ one }) => ({
  installation: one(installations, {
    fields: [usageCounters.installation_id],
    references: [installations.id],
  }),
}));

export const feedbackRelations = relations(feedback, ({ one }) => ({
  analysis: one(analyses, {
    fields: [feedback.analysis_id],
    references: [analyses.id],
  }),
}));
