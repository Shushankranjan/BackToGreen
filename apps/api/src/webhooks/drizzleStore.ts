import {
  analyses,
  and,
  eq,
  inArray,
  installations,
  repositories,
  webhookEvents,
  workflowRuns,
  type Database,
} from '@failscope/db';
import type { InstallationStatus } from '@failscope/shared';
import type {
  UpsertInstallationInput,
  UpsertRepositoryInput,
  UpsertWorkflowRunInput,
  WebhookStore,
} from './store.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * PostgreSQL-backed WebhookStore using Drizzle ORM.
 */
export class DrizzleWebhookStore implements WebhookStore {
  public constructor(private readonly db: Database | Transaction) {}

  public async processDelivery<T>(
    deliveryId: string,
    eventType: string,
    process: (store: WebhookStore) => Promise<T>,
  ): Promise<{ duplicate: true } | { duplicate: false; result: T }> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(webhookEvents)
        .values({
          github_delivery_id: deliveryId,
          event_type: eventType,
          processed: false,
        })
        .onConflictDoNothing({ target: webhookEvents.github_delivery_id })
        .returning({ id: webhookEvents.id });

      if (inserted.length === 0) return { duplicate: true } as const;
      const result = await process(new DrizzleWebhookStore(tx));
      await tx
        .update(webhookEvents)
        .set({ processed: true, updated_at: new Date() })
        .where(eq(webhookEvents.github_delivery_id, deliveryId));
      return { duplicate: false, result } as const;
    });
  }

  public async upsertInstallation(input: UpsertInstallationInput): Promise<{ id: string }> {
    const [row] = await this.db
      .insert(installations)
      .values({
        github_installation_id: input.githubInstallationId,
        account_login: input.accountLogin,
        account_type: input.accountType,
        status: input.status,
      })
      .onConflictDoUpdate({
        target: installations.github_installation_id,
        set: {
          account_login: input.accountLogin,
          account_type: input.accountType,
          status: input.status,
          updated_at: new Date(),
        },
      })
      .returning({ id: installations.id });

    if (!row) {
      throw new Error('Failed to upsert installation record.');
    }

    return { id: row.id };
  }

  public async findInstallationByGithubId(
    githubInstallationId: number,
  ): Promise<{ id: string } | null> {
    const [row] = await this.db
      .select({ id: installations.id })
      .from(installations)
      .where(eq(installations.github_installation_id, githubInstallationId))
      .limit(1);

    return row ?? null;
  }

  public async updateInstallationStatus(
    githubInstallationId: number,
    status: InstallationStatus,
  ): Promise<void> {
    await this.db
      .update(installations)
      .set({ status, updated_at: new Date() })
      .where(eq(installations.github_installation_id, githubInstallationId));
  }

  public async upsertRepositories(
    installationId: string,
    repos: UpsertRepositoryInput[],
  ): Promise<void> {
    for (const repo of repos) {
      await this.db
        .insert(repositories)
        .values({
          installation_id: installationId,
          github_repo_id: repo.githubRepoId,
          full_name: repo.fullName,
          is_private: repo.isPrivate,
          active: true,
        })
        .onConflictDoUpdate({
          target: repositories.github_repo_id,
          set: {
            installation_id: installationId,
            full_name: repo.fullName,
            is_private: repo.isPrivate,
            active: true,
            updated_at: new Date(),
          },
        });
    }
  }

  public async deactivateRepositories(
    installationId: string,
    githubRepoIds: number[],
  ): Promise<void> {
    if (githubRepoIds.length === 0) {
      return;
    }

    await this.db
      .update(repositories)
      .set({ active: false, updated_at: new Date() })
      .where(
        and(
          eq(repositories.installation_id, installationId),
          inArray(repositories.github_repo_id, githubRepoIds),
        ),
      );
  }

  public async findRepositoryByGithubId(githubRepoId: number): Promise<{ id: string } | null> {
    const [row] = await this.db
      .select({ id: repositories.id })
      .from(repositories)
      .where(eq(repositories.github_repo_id, githubRepoId))
      .limit(1);

    return row ?? null;
  }

  public async createQueuedAnalysis(workflowRunId: string): Promise<{ id: string }> {
    const [row] = await this.db
      .insert(analyses)
      .values({ workflow_run_id: workflowRunId, status: 'queued' })
      .returning({ id: analyses.id });
    if (!row) throw new Error('Failed to create queued analysis.');
    return row;
  }

  public async upsertWorkflowRun(input: UpsertWorkflowRunInput): Promise<{ id: string }> {
    const [row] = await this.db
      .insert(workflowRuns)
      .values({
        repository_id: input.repositoryId,
        github_run_id: input.githubRunId,
        workflow_name: input.workflowName,
        head_sha: input.headSha,
        head_branch: input.headBranch,
        pull_request_number: input.pullRequestNumber,
        conclusion: input.conclusion,
        run_url: input.runUrl,
      })
      .onConflictDoUpdate({
        target: workflowRuns.github_run_id,
        set: {
          workflow_name: input.workflowName,
          head_sha: input.headSha,
          head_branch: input.headBranch,
          pull_request_number: input.pullRequestNumber,
          conclusion: input.conclusion,
          run_url: input.runUrl,
          updated_at: new Date(),
        },
      })
      .returning({ id: workflowRuns.id });

    if (!row) {
      throw new Error('Failed to upsert workflow run record.');
    }

    return { id: row.id };
  }
}
