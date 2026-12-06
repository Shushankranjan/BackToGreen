import { describe, expect, it } from 'vitest';
import {
  installationEventSchema,
  installationRepositoriesEventSchema,
  mapGitHubAccountType,
  workflowRunEventSchema,
} from './schemas.js';
import installationCreated from './__fixtures__/installation.created.json' with { type: 'json' };
import reposAdded from './__fixtures__/installation_repositories.added.json' with { type: 'json' };
import workflowFailure from './__fixtures__/workflow_run.completed.failure.json' with { type: 'json' };

describe('webhook schemas', () => {
  it('maps GitHub account types to database enum values', () => {
    expect(mapGitHubAccountType('Organization')).toBe('org');
    expect(mapGitHubAccountType('User')).toBe('user');
  });

  it('validates installation.created fixture', () => {
    const parsed = installationEventSchema.parse(installationCreated);
    expect(parsed.installation.id).toBe(987654);
    expect(parsed.repositories).toHaveLength(1);
  });

  it('validates installation_repositories.added fixture', () => {
    const parsed = installationRepositoriesEventSchema.parse(reposAdded);
    expect(parsed.repositories_added).toHaveLength(1);
  });

  it('validates workflow_run.completed.failure fixture', () => {
    const parsed = workflowRunEventSchema.parse(workflowFailure);
    expect(parsed.workflow_run.conclusion).toBe('failure');
    expect(parsed.workflow_run.pull_requests[0]?.number).toBe(42);
  });
});
