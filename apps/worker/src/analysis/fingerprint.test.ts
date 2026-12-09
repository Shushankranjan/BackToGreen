import { expect, it } from 'vitest';
import { errorFingerprint } from './fingerprint.js';

it('groups equivalent first errors despite different numbers, paths, and hashes', () => {
  const first = errorFingerprint(
    'build_error',
    'Starting\nError: failed /tmp/a.js:3 at 0da12aee\nError: later',
  );
  const later = errorFingerprint(
    'build_error',
    'Different context\nERROR:  failed C:\\build\\b.js:100 at 968e2abc',
  );
  expect(first).toMatch(/^[a-f0-9]{64}$/);
  expect(first).toBe(later);
});

it('distinguishes failure types and diagnostic wording', () => {
  expect(errorFingerprint('type_error', 'Error: invalid assignment')).not.toBe(
    errorFingerprint('build_error', 'Error: invalid assignment'),
  );
  expect(errorFingerprint('type_error', 'Error: invalid assignment')).not.toBe(
    errorFingerprint('type_error', 'Error: missing declaration'),
  );
});

it('produces a stable type-specific fingerprint for missing diagnostics', () => {
  expect(errorFingerprint('unknown', '')).toBe(errorFingerprint('unknown', 'Everything passed.'));
  expect(errorFingerprint('unknown', '')).not.toBe(errorFingerprint('timeout', ''));
});
