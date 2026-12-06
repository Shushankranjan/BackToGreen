# GitHub App & Local Webhook Tunnel Setup

This guide explains how to register the FailScope GitHub App, configure its permissions and webhook events, and forward webhooks to your local API server.

## 1. Create a local webhook tunnel (smee.io)

1. Visit [https://smee.io](https://smee.io) and click **Start a new channel**.
2. Copy the generated webhook proxy URL (for example, `https://smee.io/your-channel-id`) and set `WEBHOOK_PROXY_URL` in `.env`.
3. Run the tunnel script to forward events to `apps/api` (`http://localhost:3001/webhooks/github`):

   ```bash
   pnpm --filter @failscope/api tunnel
   ```

   Or run `smee-client` directly:

   ```bash
   npx smee-client --url https://smee.io/your-channel-id --target http://localhost:3001/webhooks/github
   ```

## 2. Register the GitHub App

1. Open **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Fill in the basic details:
   - **GitHub App name:** e.g. `FailScope Dev (<your-username>)`
   - **Homepage URL:** `http://localhost:3000`
   - **Webhook:** check **Active**
   - **Webhook URL:** your Smee channel URL (`https://smee.io/your-channel-id`)
   - **Webhook secret:** generate a strong random string:

     ```bash
     openssl rand -hex 32
     ```

3. Set **Repository permissions** (least privilege):
   - **Actions:** Read-only
   - **Checks:** Read-only
   - **Metadata:** Read-only
   - **Pull requests:** Read & write

4. Subscribe to **Webhook events**:
   - `Workflow run` (`workflow_run`)
   - _(Installation events — `installation` and `installation_repositories` — are sent automatically for GitHub Apps.)_

5. Click **Create GitHub App**.

## 3. Configure local environment variables

1. On the App's settings page, note the **App ID**.
2. Scroll to **Private keys** and click **Generate a private key** (downloads a `.pem` file).
3. Update your `.env` file (never commit `.env` or `.pem` files):

   ```env
   DATABASE_URL=postgresql://failscope:failscope@localhost:5432/failscope
   API_PORT=3001
   GITHUB_APP_ID=<your-app-id>
   GITHUB_WEBHOOK_SECRET=<your-webhook-secret>
   GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
   ```

## 4. Install on a test repository and verify

1. In your GitHub App settings, open **Install App** and install it on a test repository.
2. Start PostgreSQL and run migrations:

   ```bash
   docker compose up -d
   pnpm --filter @failscope/db db:migrate
   ```

3. Start the API server:

   ```bash
   pnpm --filter @failscope/api dev
   ```

4. Push a commit that fails a GitHub Actions workflow on the test repository.
   - `POST /webhooks/github` verifies `X-Hub-Signature-256`, records `X-GitHub-Delivery` for idempotency, saves the `workflow_runs` row, and logs `"would enqueue"` when `conclusion === "failure"`.

To run the PostgreSQL-backed webhook integration tests, set `DATABASE_URL` to a dedicated test database, apply migrations, and run:

```bash
pnpm --filter @failscope/db db:migrate
pnpm --filter @failscope/api test:db
```

The tests write fixture data to that database. They exercise signed HTTP requests, duplicate deliveries, and transaction rollback; the real GitHub delivery above is a separate end-to-end check.
