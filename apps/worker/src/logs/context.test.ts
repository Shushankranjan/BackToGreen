import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanLog } from './clean.js';
import { FailureContext } from './context.js';
import { redactSecrets } from './redact.js';

describe('FailureContext', () => {
  it.each([
    ['jest', 'Expected: 2'],
    ['typescript', 'TS2322'],
    ['npm', 'ENOENT'],
    ['pytest', 'assert 1 == 2'],
    ['docker', 'DeadlineExceeded: context deadline exceeded'],
  ])('extracts the diagnostic from %s output', (sample, diagnostic) => {
    const context = new FailureContext();
    const log = readFileSync(new URL(`./fixtures/${sample}.txt`, import.meta.url), 'utf8');
    const secret = 'fake-password-for-test';
    context.add(`2026-01-01T01:02:03.123456Z DATABASE_PASSWORD="${secret}"\n${log}`);
    expect(context.text).toContain(diagnostic);
    expect(context.text).toContain('DATABASE_PASSWORD=[REDACTED]');
    expect(context.text).not.toContain(secret);
    expect(context.text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  });

  it('keeps exactly 30 lines before and 10 after, merging overlaps once', () => {
    const context = new FailureContext();
    const lines = Array.from({ length: 110 }, (_, i) => `line ${String(i)}`);
    lines[40] = 'Error: begin';
    lines[63] = '    at test (sample.js:2:1)';
    context.add(lines.join('\n'));
    expect(context.text.split('\n')).toEqual(lines.slice(10, 74));
  });

  it('returns an empty context for output without errors', () => {
    const context = new FailureContext();
    context.add('The build completed\nDone.');
    expect(context.text).toBe('');
  });

  it('retains the first and last errors within the aggregate budget', () => {
    const context = new FailureContext();
    for (const label of ['FIRST', 'MIDDLE', 'LAST']) {
      context.add(`${'🍀'.repeat(9000)} Error: ${label}\n${'あ'.repeat(4000)}`);
    }

    expect(Buffer.byteLength(context.text)).toBeLessThanOrEqual(12_000);
    expect(context.text).toContain('Error: FIRST');
    expect(context.text).toContain('Error: LAST');
    expect(context.text).not.toContain('Error: MIDDLE');
    expect(context.text).not.toContain('\uFFFD');
  });
});

it('strips terminal escapes and leading timestamps while preserving line breaks', () => {
  const log =
    '\x1b[31m2026-01-01T01:02:03.1234567Z Error\x1b[0m\r\n' +
    '[2026-01-01 01:02:03+01:00] next\r10:30 build summary';
  expect(cleanLog(log)).toBe('Error\nnext\n10:30 build summary');
});

it('redacts common credentials while retaining adjacent diagnostics', () => {
  const lines = [
    ['PASSWORD="two words"', 'PASSWORD=[REDACTED]'],
    ['"apiKey": "fake-value",', '"apiKey": [REDACTED],'],
    ['--token fake-value', '--token [REDACTED]'],
    ['Authorization: Bearer fake-token', 'Authorization: Bearer [REDACTED]'],
    ['Authorization: token fake-credential', 'Authorization: token [REDACTED]'],
    ['Authorization: Basic dGVzdA==', 'Authorization: Basic [REDACTED]'],
    ['https://fake-user:fake-password@example.test/repo', 'https://[REDACTED]@example.test/repo'],
    ['postgresql://fake-role:fake-secret@localhost/db', 'postgresql://[REDACTED]@localhost/db'],
    ['ghp_FAKE1234567890', '[REDACTED]'],
    ['AKIA0000000000000000', '[REDACTED]'],
    [`npm_${'x'.repeat(36)}`, '[REDACTED]'],
    ['npm_config_registry', 'npm_config_registry'],
    ['glpat-fake_test-token-', '[REDACTED]'],
    ['xoxb-fake-test-slack-token', '[REDACTED]'],
    ['aaa eyJabc.eyJdef.fake-signature zzz', 'aaa [REDACTED] zzz'],
    ['-----BEGIN PRIVATE KEY-----\nfake-key-data\n-----END PRIVATE KEY-----', '[REDACTED]'],
    ['TypeError: could not run test', 'TypeError: could not run test'],
  ];
  expect(redactSecrets(lines.map(([input]) => input).join('\n'))).toBe(
    lines.map(([, expected]) => expected).join('\n'),
  );
});
