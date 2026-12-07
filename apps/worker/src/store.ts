import { analyses, and, eq, inArray, type Database } from '@failscope/db';
import type { AnalysisJob } from '@failscope/queue';
import type { AnalysisStore } from './worker.js';

export const PLACEHOLDER = 'Placeholder analysis for a failed workflow run.';

function matchesJob(job: AnalysisJob) {
  return and(eq(analyses.id, job.analysis_id), eq(analyses.workflow_run_id, job.workflow_run_id));
}

export class DrizzleAnalysisStore implements AnalysisStore {
  public constructor(private readonly db: Database) {}

  public async start(job: AnalysisJob): Promise<boolean> {
    const [row] = await this.db
      .update(analyses)
      .set({ status: 'processing', updated_at: new Date() })
      .where(and(matchesJob(job), inArray(analyses.status, ['queued', 'processing'])))
      .returning({ id: analyses.id });
    if (row) return true;

    const [existing] = await this.db
      .select({ status: analyses.status })
      .from(analyses)
      .where(matchesJob(job));
    if (!existing) throw new Error('Analysis is unavailable.');
    return false;
  }

  public async complete(job: AnalysisJob): Promise<void> {
    await this.db
      .update(analyses)
      .set({ status: 'done', root_cause: PLACEHOLDER, updated_at: new Date() })
      .where(and(matchesJob(job), eq(analyses.status, 'processing')));
  }

  public async fail(job: AnalysisJob): Promise<void> {
    await this.db
      .update(analyses)
      .set({
        status: 'failed',
        error_message: 'Analysis job exhausted its retries.',
        updated_at: new Date(),
      })
      .where(and(matchesJob(job), inArray(analyses.status, ['queued', 'processing'])));
  }
}
