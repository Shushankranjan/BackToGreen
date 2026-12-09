# FailScope

AI-powered GitHub Actions CI failure analyzer. When a workflow run fails, FailScope fetches and trims the failure logs, generates a structured root-cause analysis, and posts an explanation directly on the pull request.

## Workspace structure

- `apps/api` (`@failscope/api`) — HTTP API and GitHub webhook receiver
- `apps/worker` (`@failscope/worker`) — Background worker for queued analyses
- `apps/web` (`@failscope/web`) — Next.js web dashboard
- `packages/db` (`@failscope/db`) — PostgreSQL Drizzle schema, migrations, and seed script
- `packages/queue` (`@failscope/queue`) — Analysis queue contract, SQS adapter, and in-memory fake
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

## Running Phase 3

1. Start PostgreSQL, set `DATABASE_URL` in `.env`, and run `pnpm --filter @failscope/db db:migrate`.
2. Create two **standard** SQS queues in the same region. On the source queue, enable the dead-letter redrive policy, select the dead-letter queue, and set **Maximum receives** to **3**.
3. Set `AWS_REGION` and `SQS_QUEUE_URL` (the source queue URL) in `.env`. The AWS SDK uses its default credential chain. The API needs `sqs:SendMessage` on the source queue. The worker needs `sqs:ReceiveMessage`, `sqs:DeleteMessage`, and `sqs:ChangeMessageVisibility` on that queue. For a separately running SQS-compatible local service, also set `SQS_ENDPOINT`.
4. Set up the webhook secret and tunnel using the [GitHub App setup guide](docs/github-app-setup.md), then start the API and worker in separate terminals.

   ```bash
   pnpm --filter @failscope/api dev
   pnpm --filter @failscope/worker dev
   ```

A signed failed workflow delivery creates a queued analysis. The worker marks it processing, then saves the Phase 5 result and marks it done. Failed processing attempts retry after 2 and 4 seconds. After the third failure, the worker attempts to record the failed status and SQS moves the message to the dead-letter queue.

## Testing Phase 3

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @failscope/api test:db
```

The last command uses `DATABASE_URL` to run migrations and exercise the signed webhook, queue, worker, and status transitions against PostgreSQL. It uses the in-memory queue so the retry and dead-letter tests require no AWS resources. Use a dedicated test database.

## Running Phase 4

1. Set up PostgreSQL, SQS, and the webhook as described in [Running Phase 3](#running-phase-3).
2. Set `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` in `.env`. The [GitHub App setup guide](docs/github-app-setup.md) covers the PEM format and the required Actions read permission.
3. Start the API and worker in separate terminals and trigger a failed workflow in an installed repository.

   ```sh
   pnpm --filter @failscope/api dev
   pnpm --filter @failscope/worker dev
   ```

The worker exchanges its signed App JWT for a cached installation access token and downloads logs for failed or timed-out jobs from the latest run attempt. It strips terminal escapes and timestamps, redacts common credentials, and keeps up to 30 lines before and 10 after each error marker. If the context exceeds the budget, it keeps the first and last error windows. The budget uses 12,000 UTF-8 bytes as a conservative token ceiling. Each individual download is limited to 32 MiB and an oversized download follows the existing retry path. The worker passes the redacted context to Phase 5 for analysis and then discards it.

## Testing Phase 4

```sh
pnpm --filter @failscope/worker test
pnpm --filter @failscope/api test:db
pnpm lint
pnpm typecheck
```

The worker suite uses real failure excerpts from Jest, TypeScript, npm, pytest, and Docker, with mocked GitHub requests. It checks that the worker sends redacted context to the analyzer without writing files or logging. The API integration suite uses a dedicated PostgreSQL test database and mocked provider responses to verify the full webhook-to-worker flow and the persisted analysis row.

## Running Phase 5

1. Complete the GitHub App, PostgreSQL, and queue setup above.
2. Set `GEMINI_API_KEY` in `.env`. The optional `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`.
3. Run the migration, start the API and worker in separate terminals, and trigger a failed workflow in an installed repository.

   ```sh
   pnpm --filter @failscope/db db:migrate
   pnpm --filter @failscope/api dev
   pnpm --filter @failscope/worker dev
   ```

The worker sends redacted failure excerpts to the Gemini API. It saves the validated analysis, confidence, fingerprint, model, cumulative input and output token counts, and elapsed model latency in `analyses`. It writes observed failing test names to `test_results` in the same transaction. Two invalid model replies mark the analysis failed with a fixed error message. Provider and transport failures use the queue retry policy.

## Testing Phase 5

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @failscope/api test:db
```

Use a dedicated PostgreSQL test database for the last command. It exercises the real migration and worker persistence using mocked GitHub and Gemini responses.

Run the live evaluation on ten bundled samples with `pnpm --filter @failscope/worker eval`. It uses your configured Gemini model, prints each expected diagnosis alongside the structured result and usage, and exits with an error if a sample fails to produce an analysis. Review the root cause and suggested fix for each sample against its expected diagnosis. The evaluation makes up to twenty billable requests if every sample requires a format retry.
