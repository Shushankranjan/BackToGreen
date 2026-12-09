import type { Analyze } from './analysis/analyze.js';
import { errorFingerprint } from './analysis/fingerprint.js';
import type { Database } from '@failscope/db';
import { fetchFailureContext } from './logs/fetchContext.js';
import { findWorkflowRun } from './runLookup.js';
import type { PrepareAnalysis } from './worker.js';

export function createRunAnalysis(
  db: Database,
  authenticate: (installationId: number) => Promise<string>,
  analyze: Analyze,
): PrepareAnalysis {
  return async (job, signal) => {
    const run = await findWorkflowRun(db, job.workflow_run_id);
    const context = await fetchFailureContext(run, authenticate, signal);
    const analysis = await analyze(context, signal);
    return {
      ...analysis,
      repositoryId: run.repositoryId,
      fingerprint: errorFingerprint(analysis.output.failure_type, context),
    };
  };
}
