# XRay

Webhook recovery for a small engineering team. Step 2 includes a local interface preview and database foundation. Ingestion, delivery and hosted deployment are still pending.

## Local development

Use Node.js 24 and npm. Run these commands from the project root.

```sh
npm ci
npm run check
npm run dev
```

Open the URL printed by Vite. The preview and tests need no credentials. The check command runs TypeScript, a production build and Vitest. The database tests run the migration and seed in disposable PGlite with simulated Supabase roles. They do not exercise networking, parallel workers or hosted Supabase.

## Database

The migration in supabase/migrations creates a private relay schema. Sources connect to destinations through routes. Each event stores the original bytes. A delivery is unique per event and destination. Each attempt records one outbound request. Replaying a delivery preserves its attempt history.

For a fresh development Supabase project, run the migration in the SQL editor, followed by supabase/seed.sql. The seed creates fictional Stripe, Shopify and GitHub routes to Orders and Analytics. No real endpoints are contacted.

## Configuration

See .env.example for planned server settings. SUPABASE_URL identifies the project and SUPABASE_SERVICE_ROLE_KEY is a server-only credential. DELIVERY_TIMEOUT_MS and CLAIM_TTL_SECONDS set worker deadlines. Never expose the key through a VITE_ variable.

## Project records

See PRODUCT.md and ARCHITECTURE.md for the proposed workflow and hosting limits. Raw exports in ai/sessions are ignored until reviewed for secrets and personal data. Explicitly stage only sanitized copies for submission.
