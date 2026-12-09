import { generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { createInstallationAuth } from './auth.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  GITHUB_APP_ID: '123',
  GITHUB_APP_PRIVATE_KEY: keys.privateKey
    .export({ type: 'pkcs1', format: 'pem' })
    .toString()
    .replaceAll('\n', '\\n'),
};

afterEach(() => vi.unstubAllGlobals());

it('signs an app JWT and caches tokens per installation until refresh is needed', async () => {
  let now = 1_800_000_000_000;
  const beginning = now;
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(() =>
    Promise.resolve(
      Response.json({
        token: `fake-installation-${String(fetchMock.mock.calls.length)}`,
        expires_at: new Date(now + 3600_000).toISOString(),
      }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  const authenticate = createInstallationAuth(env, () => now);

  expect(await Promise.all([authenticate(42), authenticate(42)])).toEqual([
    'fake-installation-1',
    'fake-installation-1',
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  const jwt = new Headers(init?.headers).get('authorization')?.slice('Bearer '.length) ?? '';
  const [header = '', payload = '', signature = ''] = jwt.split('.');
  expect(url).toBe('https://api.github.com/app/installations/42/access_tokens');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(Buffer.from(header, 'base64url').toString()) as unknown).toEqual({
    alg: 'RS256',
    typ: 'JWT',
  });
  expect(JSON.parse(Buffer.from(payload, 'base64url').toString()) as unknown).toEqual({
    iss: '123',
    iat: beginning / 1000 - 60,
    exp: beginning / 1000 + 540,
  });
  expect(
    verify(
      'RSA-SHA256',
      Buffer.from(`${header}.${payload}`),
      keys.publicKey,
      Buffer.from(signature, 'base64url'),
    ),
  ).toBe(true);

  expect(await authenticate(7)).toBe('fake-installation-2');
  now += 3540_000;
  expect(await Promise.all([authenticate(42), authenticate(42)])).toEqual([
    'fake-installation-3',
    'fake-installation-3',
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it('retries failed exchanges and omits GitHub response bodies from errors', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('sensitive response', { status: 403 }))
    .mockResolvedValueOnce(new Response('invalid sensitive JSON'))
    .mockResolvedValueOnce(Response.json({ token: 'fake-token', expires_at: 'invalid' }))
    .mockResolvedValueOnce(
      Response.json({ token: 'fake-token', expires_at: new Date(3600_000).toISOString() }),
    );
  vi.stubGlobal('fetch', fetchMock);
  const authenticate = createInstallationAuth(env, () => 0);
  await expect(authenticate(42)).rejects.toThrow(/^GitHub API request failed \(HTTP 403\)\.$/);
  await expect(authenticate(42)).rejects.toThrow(/^GitHub returned invalid JSON\.$/);
  await expect(authenticate(42)).rejects.toThrow(
    /^GitHub returned an invalid installation token expiry\.$/,
  );
  await expect(authenticate(42)).resolves.toBe('fake-token');
});

it('requires GitHub App credentials at startup', () => {
  expect(() => createInstallationAuth({})).toThrow('GitHub App ID and private key are required.');
});
