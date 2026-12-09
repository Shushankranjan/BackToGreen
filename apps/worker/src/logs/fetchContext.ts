import { downloadJobLog, listFailedJobs, type WorkflowRun } from '../github/jobs.js';
import { FailureContext } from './context.js';

export async function fetchFailureContext(
  run: WorkflowRun,
  authenticate: (installationId: number) => Promise<string>,
  signal?: AbortSignal,
): Promise<string> {
  const token = await authenticate(run.installationId);
  const context = new FailureContext();
  for (const jobId of await listFailedJobs(run, token, signal)) {
    context.add(await downloadJobLog(run.repository, jobId, token, signal));
  }
  return context.text;
}
