import { readFile } from 'node:fs/promises';
import { FailureContext } from '../logs/context.js';
import type { Analyze, Analysis } from './analyze.js';

const samples = [
  ['Jest', '../logs/fixtures/jest.txt', 'Identify the assertion mismatch.'],
  ['TypeScript', '../logs/fixtures/typescript.txt', 'Identify the string-to-number assignment.'],
  ['npm', '../logs/fixtures/npm.txt', 'Identify the missing local package manifest.'],
  ['pytest', '../logs/fixtures/pytest.txt', 'Identify the failing assertion.'],
  ['Docker', '../logs/fixtures/docker.txt', 'Identify the BuildKit deadline.'],
  ['ESLint', './eval-fixtures/eslint.txt', 'Identify the unused variable and the lint rule.'],
  ['Playwright', './eval-fixtures/timeout.txt', 'Identify the checkout navigation timeout.'],
  ['Disk full', './eval-fixtures/disk-full.txt', 'Identify the runner disk space issue.'],
  ['Compose', './eval-fixtures/compose-config.txt', 'Identify the invalid environment field.'],
  ['Rust', './eval-fixtures/rust-build.txt', 'Identify the unresolved crate import.'],
] as const;

type Evaluation = { sample: string; expected: string } & (
  { analysis: Analysis } | { error: string }
);

export async function evaluate(
  analyze: Analyze,
  report: (result: Evaluation) => void,
): Promise<number> {
  let failures = 0;
  for (const [sample, path, expected] of samples) {
    try {
      const context = new FailureContext();
      context.add(await readFile(new URL(path, import.meta.url), 'utf8'));
      const analysis = await analyze(context.text);
      report({ sample, expected, analysis });
    } catch {
      failures++;
      report({ sample, expected, error: 'Evaluation could not produce an analysis.' });
    }
  }
  return failures;
}
