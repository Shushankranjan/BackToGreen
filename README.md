# FailScope

AI-powered GitHub Actions CI failure analyzer. When a workflow run fails, FailScope fetches and trims the failure logs, generates a structured root-cause analysis, and posts an explanation directly on the pull request.

## Workspace structure

- `apps/api` (`@failscope/api`) — HTTP API and GitHub webhook receiver
- `apps/worker` (`@failscope/worker`) — Background job worker for log fetching, AI analysis, and PR commenting
- `apps/web` (`@failscope/web`) — Next.js web dashboard
- `packages/db` (`@failscope/db`) — PostgreSQL Drizzle schema, migrations, and seed script
- `packages/shared` (`@failscope/shared`) — Shared TypeScript types, schemas, and utilities

## Prerequisites

- Node.js 22.13+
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
- `pnpm test` — Run Vitest unit test suites across all packages

## Database (Local Postgres)

1. Start PostgreSQL via Docker Compose:

   ```bash
   docker compose up -d
   ```

2. Set `DATABASE_URL` in `.env`:

   ```env
   DATABASE_URL=postgresql://failscope:failscope@localhost:5432/failscope
   ```

3. Run migrations, seed, and database integration tests:

   ```bash
   pnpm --filter @failscope/db db:migrate
   pnpm --filter @failscope/db db:seed
   pnpm --filter @failscope/db test:db
   ```

## Running the API server (Webhook Receiver)

1. Follow [docs/github-app-setup.md](docs/github-app-setup.md) to configure `GITHUB_WEBHOOK_SECRET` and your local tunnel.
2. Start the API server:

   ```bash
   pnpm --filter @failscope/api dev
   ```
