import { createHmac, timingSafeEqual } from 'node:crypto';

const SHA256_PREFIX = 'sha256=';
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Verifies GitHub's X-Hub-Signature-256 header using constant-time comparison.
 */
export function verifyGitHubSignature(
  payload: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!secret || !signatureHeader || !signatureHeader.startsWith(SHA256_PREFIX)) {
    return false;
  }

  const receivedHex = signatureHeader.slice(SHA256_PREFIX.length);
  if (!SHA256_HEX_REGEX.test(receivedHex)) {
    return false;
  }

  const expectedHex = createHmac('sha256', secret).update(payload).digest('hex');

  const receivedBuffer = Buffer.from(receivedHex.toLowerCase(), 'utf8');
  const expectedBuffer = Buffer.from(expectedHex, 'utf8');

  if (receivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(receivedBuffer, expectedBuffer);
}
