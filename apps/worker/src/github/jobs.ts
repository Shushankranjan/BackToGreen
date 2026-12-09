import { githubJson, githubRequest } from './http.js';

export interface WorkflowRun {
  installationId: number;
  repository: string;
  runId: number;
}

const MAX_LOG_BYTES = 32 * 1024 * 1024;

async function readLog(response: Response): Promise<string> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`GitHub log download failed (HTTP ${String(response.status)}).`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_LOG_BYTES) throw new Error('GitHub job log exceeds the download limit.');
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

export async function listFailedJobs(run: WorkflowRun, token: string, signal?: AbortSignal) {
  const repo = run.repository.split('/').map(encodeURIComponent).join('/');
  const failed = new Set<number>();
  for (let page = 1; ; page++) {
    const response = await githubRequest(
      `/repos/${repo}/actions/runs/${String(run.runId)}/jobs?filter=latest&per_page=100&page=${String(page)}`,
      token,
      { signal: signal ?? null },
    );
    const data = await githubJson(response);
    if (!data || typeof data !== 'object' || !('jobs' in data) || !Array.isArray(data.jobs)) {
      throw new Error('GitHub returned an invalid job list.');
    }
    for (const job of data.jobs as unknown[]) {
      if (
        !job ||
        typeof job !== 'object' ||
        !('id' in job) ||
        typeof job.id !== 'number' ||
        !Number.isSafeInteger(job.id) ||
        job.id <= 0 ||
        !('conclusion' in job) ||
        (job.conclusion !== null && typeof job.conclusion !== 'string')
      ) {
        throw new Error('GitHub returned an invalid job.');
      }
      if (job.conclusion === 'failure' || job.conclusion === 'timed_out') failed.add(job.id);
    }
    if (data.jobs.length < 100) return [...failed];
  }
}

export async function downloadJobLog(
  repository: string,
  jobId: number,
  token: string,
  signal?: AbortSignal,
): Promise<string> {
  const repo = repository.split('/').map(encodeURIComponent).join('/');
  const response = await githubRequest(`/repos/${repo}/actions/jobs/${String(jobId)}/logs`, token, {
    signal: signal ?? null,
  });
  if (response.status !== 302) return readLog(response);

  await response.body?.cancel();
  const location = response.headers.get('location');
  const url = location ? URL.parse(location) : null;
  if (url?.protocol !== 'https:' || url.username || url.password) {
    throw new Error('GitHub returned an invalid log download URL.');
  }
  const timeout = AbortSignal.timeout(30_000);
  return readLog(
    await fetch(url, {
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }),
  );
}
