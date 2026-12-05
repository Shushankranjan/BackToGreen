# FailScope

AI-powered GitHub Actions CI failure analyzer. When a workflow run fails, FailScope fetches and trims the failure logs, generates a structured root-cause analysis, and posts an explanation directly on the pull request.

## Workspace structure

- `apps/api` (`@failscope/api`) — HTTP API and GitHub webhook receiver
- `apps/worker` (`@failscope/worker`) — Background job worker for log fetching, AI analysis, and PR commenting
- `apps/web` (`@failscope/web`) — Next.js web dashboard
- `packages/shared` (`@failscope/shared`) — Shared TypeScript types, schemas, and utilities

## Prerequisites

- Node.js 20+
- pnpm 11+

## Setup

1. Copy the environment template:

   ```bash
   cp .env.example .env
   ```

2. Install dependencies:

   ```bash
   pnpm install
   ```

## Scripts

Run from the repository root:

- `pnpm lint` — Run ESLint and Prettier formatting checks across the workspace
- `pnpm format` — Format files with Prettier
- `pnpm typecheck` — Run strict TypeScript typechecking across all packages
- `pnpm test` — Run Vitest test suites across all packages
