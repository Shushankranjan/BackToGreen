import { createPrivateKey, sign } from 'node:crypto';
import { githubJson, githubRequest } from './http.js';

type AccessToken = { token: string; expiresAt: number };

export function createInstallationAuth(env: NodeJS.ProcessEnv, now = Date.now) {
  const appId = env.GITHUB_APP_ID?.trim();
  const pem = env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (!appId || !pem) throw new Error('GitHub App ID and private key are required.');

  const key = createPrivateKey(pem.replaceAll('\\n', '\n'));
  if (key.asymmetricKeyType !== 'rsa') throw new Error('GitHub App private key must be RSA.');

  const cache = new Map<number, Promise<AccessToken>>();

  async function exchange(installationId: number): Promise<AccessToken> {
    const seconds = Math.floor(now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claims = { iat: seconds - 60, exp: seconds + 540, iss: appId };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const unsigned = `${header}.${payload}`;
    const signature = sign('RSA-SHA256', Buffer.from(unsigned), key).toString('base64url');
    const jwt = `${unsigned}.${signature}`;
    const response = await githubRequest(
      `/app/installations/${String(installationId)}/access_tokens`,
      jwt,
      {
        method: 'POST',
      },
    );
    const data = await githubJson(response);
    if (
      !data ||
      typeof data !== 'object' ||
      !('token' in data) ||
      typeof data.token !== 'string' ||
      !data.token ||
      !('expires_at' in data) ||
      typeof data.expires_at !== 'string'
    ) {
      throw new Error('GitHub returned an invalid installation token response.');
    }
    const expiresAt = Date.parse(data.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= now() + 60_000) {
      throw new Error('GitHub returned an invalid installation token expiry.');
    }
    return { token: data.token, expiresAt };
  }

  return async (installationId: number): Promise<string> => {
    const cached = cache.get(installationId);
    if (cached) {
      const entry = await cached;
      if (entry.expiresAt > now() + 60_000) return entry.token;
      const refreshed = cache.get(installationId);
      if (refreshed && refreshed !== cached) return (await refreshed).token;
    }

    const pending = exchange(installationId);
    cache.set(installationId, pending);
    try {
      return (await pending).token;
    } catch (error) {
      cache.delete(installationId);
      throw error;
    }
  };
}
