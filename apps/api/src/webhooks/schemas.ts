import { z } from 'zod';
import type { AccountType } from '@failscope/shared';

const githubRepositorySchema = z.object({
  id: z.number().int().positive(),
  full_name: z.string().min(1),
  private: z.boolean().optional().default(false),
});

const githubInstallationSchema = z.object({
  id: z.number().int().positive(),
  account: z.object({
    login: z.string().min(1),
    type: z.string().min(1),
  }),
});

export const installationEventSchema = z.object({
  action: z.string().min(1),
  installation: githubInstallationSchema,
  repositories: z.array(githubRepositorySchema).optional().default([]),
});

export type InstallationEventPayload = z.infer<typeof installationEventSchema>;

export const installationRepositoriesEventSchema = z.object({
  action: z.string().min(1),
  installation: githubInstallationSchema,
  repositories_added: z.array(githubRepositorySchema).optional().default([]),
  repositories_removed: z.array(githubRepositorySchema).optional().default([]),
});

export type InstallationRepositoriesEventPayload = z.infer<
  typeof installationRepositoriesEventSchema
>;

export const workflowRunEventSchema = z.object({
  action: z.string().min(1),
  installation: z
    .object({
      id: z.number().int().positive(),
    })
    .optional(),
  repository: githubRepositorySchema,
  workflow_run: z.object({
    id: z.number().int().positive(),
    name: z.string().nullable().optional(),
    head_sha: z.string().min(1),
    head_branch: z.string().nullable().optional(),
    conclusion: z.string().nullable().optional(),
    html_url: z.string().url(),
    pull_requests: z
      .array(
        z.object({
          number: z.number().int().positive(),
        }),
      )
      .optional()
      .default([]),
  }),
});

export type WorkflowRunEventPayload = z.infer<typeof workflowRunEventSchema>;

/**
 * Maps GitHub's account.type string to the database AccountType enum.
 */
export function mapGitHubAccountType(accountType: string): AccountType {
  return accountType.toLowerCase() === 'organization' ? 'org' : 'user';
}
