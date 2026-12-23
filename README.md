# XRay

Webhook recovery for a small engineering team. The local preview, database and ingestion endpoint are implemented. Delivery and hosted deployment are pending.

## Local development

Use Node.js 24 and npm. Run these commands from the project root.

```sh
npm ci
npm run check
npm run dev
```

Open the URL printed by Vite. The preview and tests need no credentials. The check command runs TypeScript, a production build, Deno type checking and Vitest. The database tests run the migration and seed in disposable PGlite with simulated Supabase roles. The ingestion suite starts a temporary Deno HTTP server and connects through the Postgres wire protocol to PGlite. It verifies a 100-request burst locally. PGlite serializes database operations, so hosted capacity and parallel worker behavior still need separate tests.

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

See .env.example for planned server settings. SUPABASE_URL identifies the project and SUPABASE_SERVICE_ROLE_KEY is a server-only credential. DELIVERY_TIMEOUT_MS and CLAIM_TTL_SECONDS set worker deadlines. Never expose the key through a VITE_ variable.

## Project records

See PRODUCT.md and ARCHITECTURE.md for the proposed workflow and hosting limits. Raw exports in ai/sessions are ignored until reviewed for secrets and personal data. Explicitly stage only sanitized copies for submission.
