import { expect, it, vi } from 'vitest';
import type { Analysis, Analyze } from './analyze.js';
import { evaluate } from './evaluate.js';

it('analyzes all ten excerpts and reports each expected diagnosis without dumping log excerpts', async () => {
  const analysis: Analysis = {
    output: {
      failure_type: 'unknown',
      severity: 'low',
      confidence: 'low',
      failed_job: 'unknown',
      impact: 'Unknown.',
      root_cause: 'Unknown.',
      suggested_fix: 'Review the failure.',
      failing_files: [],
      failing_tests: [],
    },
    model: 'gemini-test',
    tokensIn: 32,
    tokensOut: 24,
    latencyMs: 5,
  };
  const analyze = vi
    .fn<Analyze>()
    .mockResolvedValue(analysis)
    .mockRejectedValueOnce(new Error('private provider error'));
  const report = vi.fn();

  await expect(evaluate(analyze, report)).resolves.toBe(1);
  expect(analyze).toHaveBeenCalledTimes(10);
  expect(analyze.mock.calls.every(([context]) => context.length > 0)).toBe(true);
  expect(report).toHaveBeenCalledTimes(10);
  expect(report).toHaveBeenNthCalledWith(1, {
    sample: 'Jest',
    expected: 'Identify the assertion mismatch.',
    error: 'Evaluation could not produce an analysis.',
  });
  expect(report).toHaveBeenNthCalledWith(10, {
    sample: 'Rust',
    expected: 'Identify the unresolved crate import.',
    analysis,
  });
  expect(JSON.stringify(report.mock.calls)).not.toContain('private provider error');
});
