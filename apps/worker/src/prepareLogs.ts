import type { Database } from '@failscope/db';
import { fetchFailureContext } from './logs/fetchContext.js';
import { findWorkflowRun } from './runLookup.js';
import type { PrepareAnalysis } from './worker.js';

export function createLogPreparation(
  db: Database,
  authenticate: (installationId: number) => Promise<string>,
): PrepareAnalysis {
  return async (job, signal) => {
    const run = await findWorkflowRun(db, job.workflow_run_id);
    await fetchFailureContext(run, authenticate, signal);
  };
}
