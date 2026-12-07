import type { AnalysisQueue } from '@failscope/queue';
import type { InstallationStatus } from '@failscope/shared';
import type { Logger } from '../logger.js';
import {
  installationEventSchema,
  installationRepositoriesEventSchema,
  mapGitHubAccountType,
  workflowRunEventSchema,
} from './schemas.js';
import type { WebhookStore } from './store.js';

export interface HandlerResult {
  handled: boolean;
  action?: string;
  enqueued?: boolean;
  reason?: string;
}

function installationStatusForAction(action: string): InstallationStatus | null {
  switch (action) {
    case 'created':
    case 'unsuspend':
    case 'new_permissions_accepted':
      return 'active';
    case 'suspend':
      return 'suspended';
    case 'deleted':
      return 'removed';
    default:
      return null;
  }
}

/**
 * Handles GitHub `installation` webhook events by persisting installation state and initial repos.
 */
export async function handleInstallationEvent(
  rawPayload: unknown,
  store: WebhookStore,
  logger: Logger,
): Promise<HandlerResult> {
  const payload = installationEventSchema.parse(rawPayload);
  const status = installationStatusForAction(payload.action);

  if (status === null) {
    logger.info('Ignoring unsupported installation action', { action: payload.action });
    return { handled: false, action: payload.action, reason: 'unsupported_action' };
  }

  const installation = await store.upsertInstallation({
    githubInstallationId: payload.installation.id,
    accountLogin: payload.installation.account.login,
    accountType: mapGitHubAccountType(payload.installation.account.type),
    status,
  });

  if (payload.action === 'created' && payload.repositories.length > 0) {
    await store.upsertRepositories(
      installation.id,
      payload.repositories.map((repo) => ({
        githubRepoId: repo.id,
        fullName: repo.full_name,
        isPrivate: repo.private,
      })),
    );
  }

  logger.info('Processed installation event', {
    action: payload.action,
    githubInstallationId: payload.installation.id,
    status,
    repositoryCount: payload.repositories.length,
  });

  return { handled: true, action: payload.action };
}

/**
 * Handles GitHub `installation_repositories` webhook events by activating or deactivating repos.
 */
export async function handleInstallationRepositoriesEvent(
  rawPayload: unknown,
  store: WebhookStore,
  logger: Logger,
): Promise<HandlerResult> {
  const payload = installationRepositoriesEventSchema.parse(rawPayload);

  const installation = await store.upsertInstallation({
    githubInstallationId: payload.installation.id,
    accountLogin: payload.installation.account.login,
    accountType: mapGitHubAccountType(payload.installation.account.type),
    status: 'active',
  });

  if (payload.action === 'added' && payload.repositories_added.length > 0) {
    await store.upsertRepositories(
      installation.id,
      payload.repositories_added.map((repo) => ({
        githubRepoId: repo.id,
        fullName: repo.full_name,
        isPrivate: repo.private,
      })),
    );
  } else if (payload.action === 'removed' && payload.repositories_removed.length > 0) {
    await store.deactivateRepositories(
      installation.id,
      payload.repositories_removed.map((repo) => repo.id),
    );
  } else {
    logger.info('Ignoring installation_repositories action', { action: payload.action });
    return { handled: false, action: payload.action, reason: 'unsupported_action' };
  }

  logger.info('Processed installation_repositories event', {
    action: payload.action,
    githubInstallationId: payload.installation.id,
    added: payload.repositories_added.length,
    removed: payload.repositories_removed.length,
  });

  return { handled: true, action: payload.action };
}

/**
 * Handles GitHub `workflow_run` webhook events: saves completed runs and queues analysis on failure.
 */
export async function handleWorkflowRunEvent(
  rawPayload: unknown,
  store: WebhookStore,
  logger: Logger,
  queue: Pick<AnalysisQueue, 'enqueue'>,
): Promise<HandlerResult> {
  const payload = workflowRunEventSchema.parse(rawPayload);

  if (payload.action !== 'completed') {
    return { handled: false, action: payload.action, reason: 'ignored_action' };
  }

  let repo = await store.findRepositoryByGithubId(payload.repository.id);
  if (!repo && payload.installation) {
    const installation = await store.findInstallationByGithubId(payload.installation.id);
    if (installation) {
      await store.upsertRepositories(installation.id, [
        {
          githubRepoId: payload.repository.id,
          fullName: payload.repository.full_name,
          isPrivate: payload.repository.private,
        },
      ]);
      repo = await store.findRepositoryByGithubId(payload.repository.id);
    }
  }

  if (!repo) {
    logger.warn('Ignoring workflow_run for unknown repository', {
      githubRepoId: payload.repository.id,
      repository: payload.repository.full_name,
    });
    return { handled: false, action: payload.action, reason: 'unknown_repository' };
  }

  const conclusion = payload.workflow_run.conclusion ?? 'unknown';
  const pullRequestNumber = payload.workflow_run.pull_requests[0]?.number ?? null;

  const savedRun = await store.upsertWorkflowRun({
    repositoryId: repo.id,
    githubRunId: payload.workflow_run.id,
    workflowName: payload.workflow_run.name ?? 'Workflow',
    headSha: payload.workflow_run.head_sha,
    headBranch: payload.workflow_run.head_branch ?? 'unknown',
    pullRequestNumber,
    conclusion,
    runUrl: payload.workflow_run.html_url,
  });

  if (conclusion === 'failure') {
    const analysis = await store.createQueuedAnalysis(savedRun.id);
    await queue.enqueue({ analysis_id: analysis.id, workflow_run_id: savedRun.id });
    return { handled: true, action: payload.action, enqueued: true };
  }

  logger.info('Saved non-failure workflow_run', {
    workflowRunId: savedRun.id,
    githubRunId: payload.workflow_run.id,
    conclusion,
  });
  return { handled: true, action: payload.action, enqueued: false };
}
