import { describe, expect, it } from 'vitest';
import { getDatabaseUrl } from './client.js';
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

describe('getDatabaseUrl', () => {
  it('returns the trimmed DATABASE_URL when set', () => {
    expect(getDatabaseUrl({ DATABASE_URL: '  postgresql://user:pass@localhost:5432/db  ' })).toBe(
      'postgresql://user:pass@localhost:5432/db',
    );
  });

  it('throws when DATABASE_URL is missing or blank', () => {
    expect(() => getDatabaseUrl({})).toThrow('DATABASE_URL environment variable is required');
    expect(() => getDatabaseUrl({ DATABASE_URL: '   ' })).toThrow(
      'DATABASE_URL environment variable is required',
    );
  });
});

describe('schema exports', () => {
  it('exports all 10 tables defined in the PRD', () => {
    const tables = [
      users,
      installations,
      installationMembers,
      repositories,
      workflowRuns,
      analyses,
      testResults,
      usageCounters,
      feedback,
      webhookEvents,
    ];
    expect(tables).toHaveLength(10);
    for (const table of tables) {
      expect(table).toBeDefined();
    }
  });
});
