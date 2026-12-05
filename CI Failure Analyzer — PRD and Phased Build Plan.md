# CI Failure Analyzer: PRD and Phased Build Plan

*Working name: **BackToGreen**. A FailBrief-style GitHub App that explains failed GitHub Actions runs with AI. Written so an AI coding assistant can build it one small phase at a time.*

## 2. Product overview

**One-line pitch:** When a GitHub Actions run fails, BackToGreen reads the logs, asks an AI what went wrong, and posts a clear explanation on the pull request.

**Problem:** Developers waste time scrolling through hundreds of lines of CI logs to find one error.

**Solution:** A GitHub App that is installed once, works on every repo, and posts a short structured breakdown (type, severity, impact, root cause, suggested fix) on the PR within seconds.

**Target users:** Individual developers, small teams, and startups that use GitHub Actions.

**Success metrics (first 90 days):**

- Time from failed run to PR comment is under 60 seconds (p95).
- At least 80% of analyses are rated "helpful" or get no negative reaction.
- Install to first analysis takes under 5 minutes.
- Zero stored raw logs (privacy promise holds).

## 3. Scope

### In scope (v1)

| # | Feature | Priority |
| --- | --- | --- |
| 1 | GitHub App install, webhook receiver | Must |
| 2 | Fetch logs of failed runs, trim to relevant context | Must |
| 3 | AI analysis returning structured JSON | Must |
| 4 | Post analysis as a PR comment | Must |
| 5 | Web dashboard: login, repo list, failure list, failure detail | Must |
| 6 | Flaky test detection and failure insights | Should |
| 7 | Plans, quotas, usage metering (Free tier first) | Must |
| 8 | Paid billing (Stripe) with Starter, Pro, Business | Should |
| 9 | Priority queue by plan | Should |
| 10 | Email notifications | Could |
| 11 | Read-only MCP server with OAuth | Should |
| 12 | Public "paste a log" demo on the landing page | Could |

### Out of scope (v1)

- GitLab, Bitbucket, CircleCI, Jenkins.
- Auto-fixing code or opening fix PRs.
- Reading or storing source code.
- Self-hosted version.
- Slack and other integrations (plan for them, build later).

## 4. User stories

- As a developer, I install the app once and every failed run on my PR gets an explanation without any setup per repo.
- As a developer, I read the PR comment and know what broke and how to fix it in under 30 seconds.
- As a team lead, I open a dashboard and see which tests are flaky and which workflows fail most.
- As a user, I can see how many analyses I have left this month.
- As a user, I can uninstall the app and nothing of mine remains stored.
- As a user of Claude or Cursor, I can ask "why did last night's deploy fail?" and get an answer from my CI history.

## 5. System architecture

```
GitHub  --webhook-->  API (webhook handler)  -->  Queue  -->  Worker
                                                              |
                                  fetch logs (GitHub API) <---+
                                  trim + redact logs          |
                                  call LLM -> JSON            |
                                  save analysis (no raw logs) |
                                  post PR comment  ---------->  GitHub

Dashboard (Next.js)  -->  API  -->  Database
MCP server  -->  API (read-only)  -->  Database
```

### Default tech stack (swap only if you have a reason)

- **Language:** TypeScript, Node.js 20, strict mode.
- **Monorepo:** pnpm workspaces with `apps/api`, `apps/worker`, `apps/web`, `packages/shared`, `infra/`.
- **API:** Fastify (or Hono) for HTTP routes.
- **Queue:** AWS SQS (separate queues per priority level). For local dev, use ElasticMQ or a simple in-memory fake behind the same interface.
- **Database:** PostgreSQL with Drizzle ORM and SQL migrations.
- **Dashboard:** Next.js (App Router), Tailwind CSS.
- **Auth for dashboard:** Sign in with GitHub (OAuth).
- **LLM:** Anthropic Claude API through one wrapper module so the provider can be swapped.
- **Infra:** Terraform on AWS (Lambda or ECS Fargate, SQS, RDS or Neon Postgres, Secrets Manager, CloudWatch).
- **CI for this project:** GitHub Actions (lint, typecheck, test).
- **Testing:** Vitest for unit tests, recorded webhook fixtures for integration tests.

## 6. Data model

All tables use UUID primary keys and `created_at` / `updated_at` timestamps.

**users**: id, github\_user\_id, login, email, avatar\_url

**installations**: id, github\_installation\_id, account\_login, account\_type (user or org), plan (free, starter, pro, business), status (active, suspended, removed), stripe\_customer\_id (nullable)

**installation\_members**: installation\_id, user\_id, role

**repositories**: id, installation\_id, github\_repo\_id, full\_name, is\_private, active

**workflow\_runs**: id, repository\_id, github\_run\_id, workflow\_name, head\_sha, head\_branch, pull\_request\_number (nullable), conclusion, run\_url, received\_at

**analyses**: id, workflow\_run\_id, status (queued, processing, done, failed, skipped), failure\_type, severity (low, medium, high, critical), failed\_jobs (json), impact, root\_cause, suggested\_fix, failing\_files (json), error\_fingerprint, model\_used, tokens\_in, tokens\_out, latency\_ms, github\_comment\_id (nullable), error\_message (nullable)

**test\_results**: id, analysis\_id, repository\_id, test\_name, file\_path, outcome (failed or passed), seen\_at

**usage\_counters**: installation\_id, period (YYYY-MM), analyses\_used

**feedback**: id, analysis\_id, signal (helpful or not\_helpful), source (reaction or dashboard)

**webhook\_events**: id, github\_delivery\_id (unique), event\_type, received\_at, processed (bool). Used for idempotency.

**Important:** There is **no column anywhere that stores raw logs**. Only the short AI output, a fingerprint, and extracted test names are stored.

## 7. Core logic specifications

### 7.1 Webhook handling

- Endpoint: `POST /webhooks/github`.
- Verify the `X-Hub-Signature-256` header with the webhook secret using constant-time comparison. Reject with 401 if invalid.
- Use `X-GitHub-Delivery` for idempotency. If the delivery id was already seen, return 200 and do nothing.
- Events handled: `workflow_run` (action `completed`), `installation`, `installation_repositories`.
- Only enqueue when `conclusion` is `failure` (ignore success, cancelled, skipped).
- Respond within 2 seconds. All heavy work happens in the worker.

### 7.2 Log fetching and trimming

- Use the installation access token (short-lived, generated from the app private key).
- Download logs for the failed jobs only.
- Strip ANSI colour codes and timestamps.
- Find failure context: lines containing error markers (`Error`, `FAIL`, `✕`, `exit code`, stack traces), plus 30 lines before and 10 lines after each marker.
- Cap the final context sent to the LLM at about 12,000 tokens. If longer, keep the first error block and the last error block.
- **Redact secrets** before sending: tokens, keys, passwords, and anything matching common secret patterns.
- Discard the raw logs from memory after analysis. Never write them to disk or the database.

### 7.3 AI analysis contract

The LLM must return **only** JSON matching this shape (validate with Zod, retry once on invalid output):

```json
{
  "failure_type": "test_failure | build_error | dependency_error | lint_error | type_error | timeout | infra_error | config_error | unknown",
  "severity": "low | medium | high | critical",
  "failed_job": "string",
  "impact": "1 to 2 sentences",
  "root_cause": "1 to 3 sentences",
  "suggested_fix": "1 to 4 sentences, concrete",
  "failing_files": ["path/to/file.ts"],
  "failing_tests": ["test name"],
  "confidence": "low | medium | high"
}
```

Rules for the prompt: be specific, never invent file names that are not in the logs, say "unknown" if unsure, keep it short.

### 7.4 PR comment format

Post one comment per run, and **update the same comment** if the run is re-analysed (store `github_comment_id`).

```
## FailScope Analysis: <workflow name>
**Type:** Test Failure   **Severity:** 🔴 High   **Failed job:** run-tests

**Impact**
...
**Root cause**
...
**Suggested fix**
...
[View full logs](run_url)
```

If the run is not attached to a PR, skip the comment and only save the analysis (it still shows in the dashboard).

### 7.5 Error fingerprint

Create a stable hash from: failure\_type + normalised first error line (numbers, paths, hashes removed). Used to answer "has this happened before?" and to group similar failures.

### 7.6 Flaky test detection

A test is **flaky** if, on the same repo and same code (`head_sha`) or within 7 days on the same branch, it has both failed and passed. Score = number of outcome flips divided by number of runs seen. Show tests with at least 2 flips.

### 7.7 Plans and quotas

| Plan | Price | Analyses / month | Queue priority |
| --- | --- | --- | --- |
| Free | $0 | 25 | low |
| Starter | $9 | 150 | high |
| Pro | $29 | 500 | high |
| Business | $59 | 2,000 | critical |

- One analysis equals one failed workflow run, no matter how many jobs failed.
- When the quota is used up, post a short comment: "Monthly limit reached. Upgrade to keep analysing." Post it **once** per month per installation, not on every failure.
- Counters reset on the 1st of each month (UTC).
- Unlimited repositories on every plan.

## 8. Non-functional requirements

- **Security:** verify webhook signatures; store secrets in AWS Secrets Manager; least-privilege IAM; no raw logs stored; encrypt database at rest.
- **GitHub App permissions:** Actions (read), Checks (read), Metadata (read), Pull requests (write). Nothing else.
- **Reliability:** idempotent webhooks, retries with backoff on GitHub and LLM errors, dead-letter queue for failed jobs.
- **Performance:** webhook returns in under 2 seconds; end to end under 60 seconds (p95).
- **Observability:** structured JSON logs, request ids, metrics for queue depth, analysis latency, LLM cost per analysis, error rate.
- **Cost control:** hard cap on tokens per analysis; cheaper model for Free, stronger model for higher plans.
- **Privacy:** uninstall removes the installation's data within 30 days (or immediately, if simple).
- **Accessibility and UI:** dashboard works on mobile, dark mode first.

## 9. Phased build plan

Each phase is small on purpose. Every phase has **Goal, Build, Do not build, Done when, and a Prompt starter** you can paste to the AI.

### Phase 0: Project setup

**Goal:** Empty but healthy monorepo.

**Build:**

- pnpm workspace with `apps/api`, `apps/worker`, `apps/web`, `packages/shared`.
- TypeScript strict config, ESLint, Prettier, Vitest.
- GitHub Actions workflow running lint, typecheck, and test.
- `.env.example` listing every variable (no real values).
- README with how to run everything.

**Do not build:** any feature code.

**Done when:** `pnpm install && pnpm test && pnpm lint && pnpm typecheck` all pass, and CI is green.

**Prompt starter:** "Set up the monorepo described in Phase 0 of the PRD. Do not add any features."

### Phase 1: Database and shared types

**Goal:** The data model exists.

**Build:**

- Postgres via Docker Compose for local dev.
- Drizzle schema and migrations for all tables in section 6.
- Shared Zod schemas and TypeScript types in `packages/shared` (including the AI analysis JSON from 7.3).
- A small seed script.

**Do not build:** API routes.

**Done when:** migrations run on an empty database, seed works, and a test inserts and reads one row per table.

### Phase 2: GitHub App and webhook receiver

**Goal:** GitHub can talk to us safely.

**Build:**

- `POST /webhooks/github` with signature verification and delivery-id idempotency (7.1).
- Handlers that save `installation` and `installation_repositories` events into the database.
- A handler for `workflow_run` that saves the run and logs "would enqueue" when the conclusion is failure.
- Test fixtures: saved sample payloads for each event.
- Docs: how to register the GitHub App, set permissions, and use a local tunnel (e.g. smee.io).

**Do not build:** the queue, logs, or AI.

**Done when:** a real failed run in a test repo creates a `workflow_runs` row, bad signatures get 401, and duplicate deliveries are ignored.

### Phase 3: Queue and worker skeleton

**Goal:** Failed runs become jobs.

**Build:**

- A queue interface with an SQS implementation and a local fake implementation.
- The webhook handler now enqueues `{analysis_id, workflow_run_id}` and creates an `analyses` row with status `queued`.
- Worker app that pulls a job, marks it `processing`, then `done` with placeholder text.
- Retry with backoff and a dead-letter queue.

**Do not build:** real logs or AI.

**Done when:** a failed run flows webhook, queue, worker, database status change, and a failing job lands in the dead-letter queue after retries.

### Phase 4: GitHub API client and log fetching

**Goal:** The worker can read logs safely.

**Build:**

- GitHub App authentication (JWT then installation token, with caching).
- Function to list failed jobs of a run and download their logs.
- Log cleaner: strip ANSI, timestamps (7.2).
- Failure-context extractor with the 30 before / 10 after rule and the token cap.
- Secret redactor.
- Unit tests using at least 5 real sample logs (Jest, TypeScript, npm install, pytest, Docker build).

**Do not build:** AI calls. Do not store logs.

**Done when:** given a sample log, the extractor returns a short context containing the real error and no secrets, and tests prove nothing is written to disk or database.

### Phase 5: AI analysis

**Goal:** Logs become structured analysis.

**Build:**

- LLM wrapper module with one function: `analyze(context) -> Analysis`.
- Prompt template stored in its own file and versioned.
- Zod validation, one retry on invalid JSON, then mark the analysis `failed` with a clear error.
- Save results, tokens, latency, and model name into `analyses`.
- Error fingerprint function (7.5).
- Evaluation script that runs 10 sample failures and prints results for you to read.

**Do not build:** PR comments.

**Done when:** the 10 samples give sensible, specific output, invalid JSON is handled, and token and latency numbers are stored.

### Phase 6: PR comment posting

**Goal:** The product works end to end. This is your **MVP**.

**Build:**

- Comment formatter (7.4).
- Find the PR from the run (`pull_requests` field or lookup by head SHA).
- Post a new comment, or update the existing one using `github_comment_id`.
- Skip cleanly if there is no PR.
- Handle GitHub errors (deleted PR, missing permission) without crashing.

**Do not build:** dashboard.

**Done when:** you push a failing commit to a test repo and a correct comment appears on the PR in under 60 seconds. Re-running updates the same comment.

### Phase 7: Plans, quotas, and usage metering

**Goal:** Limits exist before real users do.

**Build:**

- Plan config file with limits and priorities (7.7).
- Check and increment `usage_counters` inside a transaction before analysing.
- Quota-exceeded behaviour: skip analysis, post the one-time limit comment.
- Separate queues (or message attributes) for low, high, critical priority and a worker that drains higher priorities first.
- Model selection by plan.

**Do not build:** payments.

**Done when:** a Free installation stops at 25, the limit comment posts once, and counters reset correctly in a test using a fake clock.

### Phase 8: Dashboard foundation

**Goal:** Users can log in and see their data.

**Build:**

- Next.js app with Sign in with GitHub.
- Session handling, and a check that the user belongs to the installation.
- Pages: Installations picker, Repositories list, Failures list (type, repo, file, time, severity), Failure detail (full analysis, link to GitHub run).
- Usage bar showing analyses used this month.
- Read-only API routes with pagination.

**Do not build:** insights, billing.

**Done when:** you can sign in, see only your own installations' data, and open a failure detail page. A test proves user A cannot read user B's data.

### Phase 9: Flaky tests and failure insights

**Goal:** The dashboard becomes useful beyond the PR.

**Build:**

- Save extracted test names into `test_results` during analysis.
- Flaky score calculation (7.6) as a scheduled job or query.
- Insights page: failures over last 7 and 30 days, top failure types, top failing workflows, pass rate trend, average time to fix.
- "Similar failures" list on the detail page using the fingerprint.

**Do not build:** alerts.

**Done when:** seeded data produces correct flaky rankings and charts, and queries stay fast with 10,000 rows.

### Phase 10: Billing with Stripe

**Goal:** People can pay.

**Build:**

- Stripe products and prices for Starter, Pro, Business.
- Checkout session and customer portal links from the dashboard.
- Stripe webhook handler (signature verified) updating `installations.plan`.
- Downgrade and cancel behaviour (back to Free at period end).

**Do not build:** invoices UI, coupons.

**Done when:** a test-mode purchase changes the plan, the quota and priority update immediately, and cancelling returns to Free.

### Phase 11: Email notifications

**Goal:** Paid users get emailed.

**Build:**

- Email sender module (Resend or AWS SES).
- Email on every failure analysis for Starter and above, with an unsubscribe setting per user.
- Email when quota hits 80% and 100%.

**Done when:** emails send in test mode, respect settings, and never send twice for the same analysis.

### Phase 12: MCP server

**Goal:** Ask Claude about your CI history.

**Build:**

- Remote MCP server (streamable HTTP) with OAuth login tied to the dashboard user.
- **Read-only** tools: `list_recent_failures`, `get_failure(id)`, `find_similar_failures(fingerprint)`, `list_flaky_tests(period)`, `get_ci_health(period)`.
- Every tool filters by the installations the user can access.
- A docs page showing how to connect from Claude, Claude Code, and Cursor.

**Do not build:** any tool that writes or changes anything.

**Done when:** Claude can answer "which tests are flakiest this month?" from real data, and a test proves the server cannot access another user's data.

### Phase 13: Landing page and live demo

**Goal:** Visitors understand and try it.

**Build:**

- Landing page: hero, how it works, example PR comment, pricing, FAQ, install button.
- "Paste a log" demo (max 20,000 characters, rate limited by IP, no storage) using the same analysis function.
- Sample buttons (failing test, broken build, missing dependency).

**Done when:** a visitor can try a sample without signing in, and rate limiting works.

### Phase 14: Infrastructure as code and deployment

**Goal:** One command deploys everything.

**Build:**

- Terraform modules: network (if needed), database, queues plus dead-letter queues, API and worker compute, secrets, IAM, DNS and TLS, CloudWatch alarms.
- CI/CD workflow: test, build, deploy to staging, manual approval, deploy to production.
- Separate staging and production environments.

**Done when:** `terraform apply` creates a working staging stack from scratch and a push to main deploys it.

### Phase 15: Hardening and launch

**Goal:** Safe to show the public.

**Build:**

- Alarms: queue depth, dead-letter count, error rate, LLM cost per day.
- Rate limits and abuse protection on public endpoints.
- Data deletion on uninstall.
- Privacy policy and terms pages.
- Load test with 100 simultaneous failed runs.
- Launch checklist (GitHub Marketplace listing, Product Hunt page, docs).

**Done when:** the load test passes, alarms fire in a drill, and uninstall removes data.

## 10. Suggested timeline (solo developer)

| Phases | Outcome | Rough time |
| --- | --- | --- |
| 0 to 6 | Working MVP with PR comments | 2 to 3 weeks |
| 7 to 9 | Quotas, dashboard, insights | 2 weeks |
| 10 to 11 | Money and email | 1 week |
| 12 to 13 | MCP and landing page | 1 to 2 weeks |
| 14 to 15 | Deploy and launch | 1 to 2 weeks |

## 11. Risks and how to handle them

- **LLM gives wrong or made-up fixes:** require "unknown" when unsure, include a confidence field, show a thumbs up / down for feedback.
- **Huge logs blow up cost:** strict token cap and a cheaper model for the Free plan.
- **Secrets leak into prompts:** redact before the LLM call, and test the redactor with fake secrets.
- **GitHub rate limits:** cache installation tokens, back off on 403 and 429.
- **Webhook storms:** queue everything, keep the handler tiny, make it idempotent.
- **Competitor copy:** build your own name, brand, and copy. Do not reuse FailBrief's text, logo, or design. Only the idea and feature categories are being followed.

## 12. Open decisions (answer before Phase 0)

1. Final product name and domain.
2. Hosting choice: Lambda or ECS Fargate for the worker.
3. Database host: RDS or a managed service like Neon.
4. Which LLM model is used per plan.
5. Whether Free gets email notifications (the competitor does not offer it).
