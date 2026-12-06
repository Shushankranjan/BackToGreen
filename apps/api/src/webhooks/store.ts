import { randomUUID } from 'node:crypto';
import type { AccountType, InstallationStatus } from '@failscope/shared';

export interface UpsertInstallationInput {
  githubInstallationId: number;
  accountLogin: string;
  accountType: AccountType;
  status: InstallationStatus;
}

export interface UpsertRepositoryInput {
  githubRepoId: number;
  fullName: string;
  isPrivate: boolean;
}

export interface UpsertWorkflowRunInput {
  repositoryId: string;
  githubRunId: number;
  workflowName: string;
  headSha: string;
  headBranch: string;
  pullRequestNumber: number | null;
  conclusion: string;
  runUrl: string;
}

export interface WebhookStore {
  recordDeliveryIfNew(deliveryId: string, eventType: string): Promise<boolean>;
  markDeliveryProcessed(deliveryId: string): Promise<void>;
  upsertInstallation(input: UpsertInstallationInput): Promise<{ id: string }>;
  findInstallationByGithubId(githubInstallationId: number): Promise<{ id: string } | null>;
  updateInstallationStatus(githubInstallationId: number, status: InstallationStatus): Promise<void>;
  upsertRepositories(installationId: string, repos: UpsertRepositoryInput[]): Promise<void>;
  deactivateRepositories(installationId: string, githubRepoIds: number[]): Promise<void>;
  findRepositoryByGithubId(githubRepoId: number): Promise<{ id: string } | null>;
  upsertWorkflowRun(input: UpsertWorkflowRunInput): Promise<{ id: string }>;
}

/**
 * In-memory WebhookStore implementation for isolated unit tests.
 */
export class InMemoryWebhookStore implements WebhookStore {
  public readonly deliveries = new Map<string, { eventType: string; processed: boolean }>();
  public readonly installations = new Map<number, UpsertInstallationInput & { id: string }>();
  public readonly repositories = new Map<
    number,
    UpsertRepositoryInput & { id: string; installationId: string; active: boolean }
  >();
  public readonly workflowRuns = new Map<number, UpsertWorkflowRunInput & { id: string }>();

  public recordDeliveryIfNew(deliveryId: string, eventType: string): Promise<boolean> {
    if (this.deliveries.has(deliveryId)) {
      return Promise.resolve(false);
    }
    this.deliveries.set(deliveryId, { eventType, processed: false });
    return Promise.resolve(true);
  }

  public markDeliveryProcessed(deliveryId: string): Promise<void> {
    const existing = this.deliveries.get(deliveryId);
    if (existing) {
      existing.processed = true;
    }
    return Promise.resolve();
  }

  public upsertInstallation(input: UpsertInstallationInput): Promise<{ id: string }> {
    const existing = this.installations.get(input.githubInstallationId);
    if (existing) {
      existing.accountLogin = input.accountLogin;
      existing.accountType = input.accountType;
      existing.status = input.status;
      return Promise.resolve({ id: existing.id });
    }
    const id = randomUUID();
    this.installations.set(input.githubInstallationId, { ...input, id });
    return Promise.resolve({ id });
  }

  public findInstallationByGithubId(githubInstallationId: number): Promise<{ id: string } | null> {
    const found = this.installations.get(githubInstallationId);
    return Promise.resolve(found ? { id: found.id } : null);
  }

  public updateInstallationStatus(
    githubInstallationId: number,
    status: InstallationStatus,
  ): Promise<void> {
    const existing = this.installations.get(githubInstallationId);
    if (existing) {
      existing.status = status;
    }
    return Promise.resolve();
  }

  public upsertRepositories(installationId: string, repos: UpsertRepositoryInput[]): Promise<void> {
    for (const repo of repos) {
      const existing = this.repositories.get(repo.githubRepoId);
      if (existing) {
        existing.installationId = installationId;
        existing.fullName = repo.fullName;
        existing.isPrivate = repo.isPrivate;
        existing.active = true;
      } else {
        this.repositories.set(repo.githubRepoId, {
          ...repo,
          id: randomUUID(),
          installationId,
          active: true,
        });
      }
    }
    return Promise.resolve();
  }

  public deactivateRepositories(installationId: string, githubRepoIds: number[]): Promise<void> {
    const targetIds = new Set(githubRepoIds);
    for (const repo of this.repositories.values()) {
      if (repo.installationId === installationId && targetIds.has(repo.githubRepoId)) {
        repo.active = false;
      }
    }
    return Promise.resolve();
  }

  public findRepositoryByGithubId(githubRepoId: number): Promise<{ id: string } | null> {
    const found = this.repositories.get(githubRepoId);
    return Promise.resolve(found ? { id: found.id } : null);
  }

  public upsertWorkflowRun(input: UpsertWorkflowRunInput): Promise<{ id: string }> {
    const existing = this.workflowRuns.get(input.githubRunId);
    if (existing) {
      Object.assign(existing, input);
      return Promise.resolve({ id: existing.id });
    }
    const id = randomUUID();
    this.workflowRuns.set(input.githubRunId, { ...input, id });
    return Promise.resolve({ id });
  }
}
