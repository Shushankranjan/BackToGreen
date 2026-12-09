export async function githubRequest(path: string, token: string, init: RequestInit = {}) {
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2026-03-10',
  };
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers,
    redirect: 'manual',
    signal: init.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(30_000)])
      : AbortSignal.timeout(30_000),
  });
}

export async function githubJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub API request failed (HTTP ${String(response.status)}).`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error('GitHub returned invalid JSON.');
  }
}
