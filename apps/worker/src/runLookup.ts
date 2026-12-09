import { and, eq, installations, repositories, workflowRuns, type Database } from '@failscope/db';
import type { WorkflowRun } from './github/jobs.js';

export async function findWorkflowRun(
  db: Database,
  id: string,
): Promise<WorkflowRun & { repositoryId: string }> {
  const [run] = await db
    .select({
      installationId: installations.github_installation_id,
      repository: repositories.full_name,
      repositoryId: repositories.id,
      runId: workflowRuns.github_run_id,
    })
    .from(workflowRuns)
    .innerJoin(repositories, eq(workflowRuns.repository_id, repositories.id))
    .innerJoin(installations, eq(repositories.installation_id, installations.id))
    .where(
      and(
        eq(workflowRuns.id, id),
        eq(repositories.active, true),
        eq(installations.status, 'active'),
      ),
    );
  if (!run) throw new Error('Workflow run is unavailable.');
  return run;
}
