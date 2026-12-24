# XRay

Webhook recovery for a small engineering team. The simulator sends individual webhooks and bursts through transactional ingestion and two independent receivers. Supabase hosts the relay. Vercel serves the static interface and forwards the three public API routes in vercel.json.

## Public demo

[Open XRay](https://xray-henna.vercel.app) · [Watch the 84-second demo](https://xray-henna.vercel.app/demo.mp4) · [Product decisions](PRODUCT.md) · [Architecture](ARCHITECTURE.md) · [AI notes](ai/PROMPTS.md)

XRay opens in the film view. Choose **Original** in the top bar (the layers icon on phones) for the paper view. The browser remembers your choice.

No login is needed. Use fictional data only. Anyone with the URL can view payloads and change receiver modes. The mock settings are shared, so coordinate outage tests with other testers.

### Reproduce the outage

1. In **Simulator**, set Orders to Down, leave Analytics healthy and send one Stripe event.
2. Open **Event log** and select the event. Analytics returns 200 while Orders retries. Restore Orders now to watch automatic recovery, or wait about 45–60 seconds to exhaust all four attempts.
3. Once the incident appears, switch Orders to Healthy, return to the log and retry the failed delivery. Expand the attempt history to verify that Analytics received the event only once.

### Verify one payment before replaying the backlog

With three exhausted deliveries to Orders, choose **Verify 1, then retry 2**. If Orders still returns 500, the banner shows the error and both remaining deliveries stay put. Restore Orders to Healthy and verify again. A 2xx response queues the other two automatically. Analytics keeps its original receipts.

[![XRay recovers three missed payments after a failed verification and a successful retry](public/demo.gif)](https://xray-henna.vercel.app/demo.mp4)

[Watch the captioned MP4](public/demo.mp4) · [Open the looping GIF](public/demo.gif)

The recording uses the local simulator with fictional payments. The wait for automatic retries is shortened.

## Known limits

Only events that reach XRay can be recovered. HTTP success does not prove fulfilment. The demo does not validate provider signatures or apply per-sender rate limits. Do not send real payments, customer information or secrets. A new inbound POST creates a new event ID. Use provider IDs to deduplicate upstream retries. In-app alerts require an open dashboard. The log shows 25 events per page and the incident view handles the oldest 1,000 failures at a time. Orders and Analytics are the two preconfigured receivers.

## Deployment verification

Use a separate, idle demo project with both receivers healthy. Set the target explicitly. This test changes the demo receiver modes, restores them in a finally block and leaves synthetic events in the log.

```powershell
$env:XRAY_TEST_URL = 'https://xray-henna.vercel.app'
npm run test:deployed
```

Allow about four minutes. The test checks individual receipts, a four-second receiver, automatic recovery, exhausted retries, single and bulk replay, stable headers, phone layout and a 100-event burst. It closes the dashboard before checking that both queues drained. Acceptance is timed separately from downstream delivery. The hosted worker takes up to five jobs per receiver every five seconds, so a 100-event burst takes about 100 seconds to deliver under normal conditions.

The site is a Vercel Hobby CLI deployment. The repository does not continuously deploy on push. Deploy changes to the four Supabase functions separately. Only use the public JWT settings with synthetic demo data. The free Supabase project can pause after a week of inactivity. Check that the public demo remains available throughout the evaluation.

## Local development

Use Node.js 24 and npm. Run these commands from the project root.

```sh
npm ci
npm run check
npm run dev
```

Open the URL printed by Vite. Follow [the manual walkthrough](MANUAL_TESTS.md) to test failures, recovery and the 100-event burst. The local simulator uses a disposable in-memory database. The preview and tests need no credentials. The check command runs TypeScript, a production build, Deno type checking and Vitest. The database tests run the migration and seed in disposable PGlite with simulated Supabase roles. The ingestion suite starts a temporary Deno HTTP server and connects through the Postgres wire protocol to PGlite. It verifies a 100-request burst locally. PGlite serializes database operations, so hosted capacity and parallel worker behavior still need separate tests.

## Database

The migration in supabase/migrations creates a private relay schema. Sources connect to destinations through routes. Each event stores the original bytes. A delivery is unique per event and destination. Each attempt records one outbound request. Replaying a delivery preserves its attempt history.

For a fresh development Supabase project, run the migrations in filename order in the SQL editor, followed by supabase/seed.sql. The seed creates fictional Stripe, Shopify and GitHub routes to Orders and Analytics. No real endpoints are contacted.

## Receiving demo events

With the migrations applied, set SUPABASE_DB_URL in an ignored .env file to a Postgres connection URL with access to relay. Use the transaction pooler for hosted functions. Start the local Deno endpoint from the repository root.

```sh
npx deno run --allow-env --allow-net --env-file=.env supabase/functions/ingest/index.ts
```

From PowerShell, send a fictional payment.

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8000/ingest/stripe -ContentType application/json -Body '{"type":"payment","order_id":"demo-42"}'
```

The Supabase path is /functions/v1/ingest/{slug}. A 202 response contains event_id and delivery_count after the transaction commits. Unknown or disabled sources get 404. Payloads above 1 MiB get 413. No enabled routes or an unconfirmed write returns 503. Retrying after an ambiguous response may create duplicates. Every accepted POST receives a fresh ID.

The demo endpoint accepts unsigned requests. Use fictional data only. Add provider authentication and rate limits before accepting real traffic. Only content-type, x-github-event and x-shopify-topic are retained as headers. Raw bytes are stored even if JSON parsing fails.

## Configuration

For standalone tests set WORKER_SECRET to a long random value. Leave it unset on Supabase so the worker verifies requests through Vault. SUPABASE_DB_URL and SUPABASE_URL are supplied by Supabase. Never put server credentials in a VITE_ variable. The worker uses a dedicated x-worker-secret header instead of a user JWT. Only trusted administrators should configure destination URLs.

## Delivery worker

Apply all migrations and deploy the worker Edge Function with the supplied config. For a new deployment replace the Supabase hostname in both vercel.json and supabase/bootstrap.sql with your own project hostname before running any SQL. Run supabase/bootstrap.sql to enable Cron, pg_net and Vault and generate the private worker credential. Run supabase/schedule.sql once after the receiver endpoints are deployed. Deploy the mock and dashboard Edge Functions with the provided config for the seeded receivers. The simulator uses same-origin /dashboard/*, /mock/* and /ingest/* paths. The worker has no frontend route. The demo controls, event details and replay API are public and shared. Use fictional data only. Alerts appear in the event log. Email is not configured. Keep demo traffic separate from real integrations.

Every five seconds the scheduler recovers claims older than 30 seconds and requests one batch per ready destination. Each batch claims up to five jobs within the available slots. Requests time out after five seconds. Only 2xx succeeds. A failed mock delivery retries after 5, 10 and 20 seconds, then enters dead status. External destinations get nine exponentially spaced retries. The next scheduler tick can add delay. Receivers should deduplicate by X-Event-Id.

The default suite uses PGlite and stubbed scheduler extensions. For the separate concurrency test use a disposable local PostgreSQL cluster with a postgres admin, loopback access and TEST_PG_PORT set. It creates roles if absent and a new test database per run. Discard the cluster afterwards.

```sh
npx deno run --allow-env --allow-read --allow-net=127.0.0.1 tests/worker.integration.deno.ts
```

## Project records

See [the AI notes](ai/PROMPTS.md) and [redacted session export](ai/sessions/xray.jsonl). New raw files are ignored by default to keep unreviewed exports out of Git.
