import { describe, expect, it } from 'vitest';
import { aiAnalysisOutputSchema, parseAiAnalysisOutput } from './analysis.js';

describe('aiAnalysisOutputSchema', () => {
  const validOutput = {
    failure_type: 'test_failure',
    severity: 'high',
    failed_job: 'unit-tests',
    impact: 'Pull request checks are blocked due to a failing unit test.',
    root_cause: 'Expected status 200 in auth.test.ts but received 401.',
    suggested_fix: 'Update the test fixture to pass a valid mock session header.',
    failing_files: ['src/auth.test.ts'],
    failing_tests: ['rejects expired tokens cleanly'],
    confidence: 'high',
  };

  it('parses valid AI analysis output', () => {
    const parsed = parseAiAnalysisOutput(validOutput);
    expect(parsed).toEqual(validOutput);
  });

  it('allows empty arrays for failing_files and failing_tests', () => {
    const parsed = aiAnalysisOutputSchema.parse({
      ...validOutput,
      failure_type: 'timeout',
      failing_files: [],
      failing_tests: [],
    });
    expect(parsed.failing_files).toEqual([]);
    expect(parsed.failing_tests).toEqual([]);
  });

  it('rejects unknown failure_type values', () => {
    expect(() =>
      parseAiAnalysisOutput({
        ...validOutput,
        failure_type: 'syntax_error',
      }),
    ).toThrow();
  });

  it('rejects unknown severity or confidence values', () => {
    expect(() =>
      parseAiAnalysisOutput({
        ...validOutput,
        severity: 'urgent',
      }),
    ).toThrow();
    expect(() =>
      parseAiAnalysisOutput({
        ...validOutput,
        confidence: 'certain',
      }),
    ).toThrow();
  });

  it('rejects empty or missing required string fields', () => {
    expect(() =>
      parseAiAnalysisOutput({
        ...validOutput,
        root_cause: '   ',
      }),
    ).toThrow();
  });
});
