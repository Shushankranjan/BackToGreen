import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyGitHubSignature } from './signature.js';

function sign(payload: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
}

describe('verifyGitHubSignature', () => {
  const secret = 'test-webhook-secret';
  const payload = JSON.stringify({ hello: 'world' });

  it('returns true for a valid signature', () => {
    const signature = sign(payload, secret);
    expect(verifyGitHubSignature(Buffer.from(payload, 'utf8'), signature, secret)).toBe(true);
  });

  it('returns true for uppercase hex in a valid signature', () => {
    const signature = `sha256=${createHmac('sha256', secret).update(payload).digest('hex').toUpperCase()}`;
    expect(verifyGitHubSignature(payload, signature, secret)).toBe(true);
  });

  it('returns false when signature is missing or malformed', () => {
    expect(verifyGitHubSignature(payload, undefined, secret)).toBe(false);
    expect(verifyGitHubSignature(payload, '', secret)).toBe(false);
    expect(verifyGitHubSignature(payload, 'sha1=abc', secret)).toBe(false);
    expect(verifyGitHubSignature(payload, 'sha256=not-hex', secret)).toBe(false);
    expect(verifyGitHubSignature(payload, 'sha256=abcd', secret)).toBe(false);
  });

  it('returns false when secret or payload does not match', () => {
    const signature = sign(payload, secret);
    expect(verifyGitHubSignature(payload, signature, 'wrong-secret')).toBe(false);
    expect(verifyGitHubSignature('{"hello":"tampered"}', signature, secret)).toBe(false);
    expect(verifyGitHubSignature(payload, signature, '')).toBe(false);
  });
});
