# Test XRay locally

Run `npm ci` once on Node 24. Start `npm run dev` in the project root and open the local link printed by Vite. No Docker, hosted account or secrets are needed. Stop with Ctrl+C. Keep the terminal open while testing.

The local app uses an in-memory PostgreSQL build (PGlite), the project migrations and a half-second polling loop. Restarting the server clears the database. A refresh keeps the last ten run receipts in the current tab. All tabs share the two receiver settings. Use fictional events only.

## Walkthrough

| Action | What to look for |
| --- | --- |
| Set both apps to Healthy. Select Stripe, expand Sample payload and send one. | One accepted ID. Both apps report HTTP 200, one attempt each. |
| Set Orders to Down. Send one Shopify event. | Orders reports HTTP 500 and Retrying. Analytics delivers once. |
| Return Orders to Healthy while it is retrying. | The next automatic retry delivers. Analytics still has one attempt. The accepted event ID is unchanged. |
| Select GitHub. Set Orders to Slow and send one. | Analytics finishes first. Orders returns HTTP 200 in about four seconds. |
| Set both to Healthy and send 100. | 100 accepted IDs, then 100 delivered to each app. Acceptance and delivery are timed separately. The local queue takes about 10–15 seconds to drain. |
| Set Orders to Down, send one and leave it down for about 40 seconds. | After four attempts Orders shows Needs action. Restoring health does not automatically resend exhausted deliveries. Manual replay is planned for Step 6. |
| Choose an older run from Delivery results. Refresh the tab. | Earlier receipts remain available. Expand the IDs and compare them with the original run. |

For the automated version run `npm run check` and `npm run test:e2e`. The latter uses an isolated Vite instance on port 5197 and locally installed Chrome. It includes keyboard controls and a 375 px viewport.

## Scope

The local loop runs the same claim, finish and recovery SQL as the worker and makes real HTTP requests to the two mock paths. It does not test Supabase scheduling, Vault, Vercel routing or hosted throughput. For concurrent Postgres lock tests, follow the separate integration instructions in README.md.
