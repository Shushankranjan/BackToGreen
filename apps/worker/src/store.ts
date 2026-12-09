import { analyses, and, eq, inArray, testResults, type Database } from '@failscope/db';
import type { AnalysisJob } from '@failscope/queue';
import type { InvalidAnalysisError } from './analysis/analyze.js';
import type { AnalysisStore, RunAnalysis } from './worker.js';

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

  public async complete(job: AnalysisJob, result: RunAnalysis): Promise<void> {
    const { output } = result;
    await this.db.transaction(async (tx) => {
      const [completed] = await tx
        .update(analyses)
        .set({
          status: 'done',
          failure_type: output.failure_type,
          severity: output.severity,
          failed_jobs: [output.failed_job],
          impact: output.impact,
          root_cause: output.root_cause,
          suggested_fix: output.suggested_fix,
          failing_files: output.failing_files,
          confidence: output.confidence,
          error_fingerprint: result.fingerprint,
          model_used: result.model,
          tokens_in: result.tokensIn,
          tokens_out: result.tokensOut,
          latency_ms: result.latencyMs,
          error_message: null,
          updated_at: new Date(),
        })
        .where(and(matchesJob(job), eq(analyses.status, 'processing')))
        .returning({ id: analyses.id });

      const tests = [...new Set(output.failing_tests)];
      if (completed && tests.length > 0) {
        await tx.insert(testResults).values(
          tests.map<typeof testResults.$inferInsert>((name) => ({
            analysis_id: completed.id,
            repository_id: result.repositoryId,
            test_name: name,
            outcome: 'failed',
          })),
        );
      }
    });
  }

  public async fail(job: AnalysisJob, reason?: InvalidAnalysisError): Promise<void> {
    await this.db
      .update(analyses)
      .set({
        status: 'failed',
        error_message: reason?.message ?? 'Analysis job exhausted its retries.',
        updated_at: new Date(),
      })
      .where(and(matchesJob(job), inArray(analyses.status, ['queued', 'processing'])));
  }
}
