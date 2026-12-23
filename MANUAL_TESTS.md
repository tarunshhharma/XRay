# Test XRay locally

Run `npm ci` once on Node 24. Start `npm run dev` in the project root and open the local link printed by Vite. No Docker, hosted account or secrets are needed. Stop with Ctrl+C. Keep the terminal open while testing.

The local app uses an in-memory PostgreSQL build (PGlite), the project migrations and a half-second polling loop. Restarting the server clears the database. A refresh keeps the last ten run receipts in the current tab. All tabs share the two receiver settings. Use fictional events only.

## Walkthrough

Open **Simulator** in the top navigation. Switch back to **Event log** at any point.

| Action | What to look for |
| --- | --- |
| Set both apps to Healthy. Select Stripe, expand Sample payload and send one. | One accepted ID. Both apps report HTTP 200, one attempt each. |
| Set Orders to Down. Send one Shopify event. | Orders reports HTTP 500 and Retrying. Analytics delivers once. |
| Return Orders to Healthy while it is retrying. | The next automatic retry delivers. Analytics still has one attempt. The accepted event ID is unchanged. |
| Select GitHub. Set Orders to Slow and send one. | Analytics finishes first. Orders returns HTTP 200 in about four seconds. |
| Set both to Healthy and send 100. | 100 accepted IDs, then 100 delivered to each app. Acceptance and delivery are timed separately. The local queue takes about 10–15 seconds to drain. |
| Set Orders to Down, send one and leave it down for about 40 seconds. | After four attempts Orders shows Needs action. Restoring health does not automatically resend exhausted deliveries. Restore Orders to Healthy. Open Event log and choose Retry 1 to Orders. Check that Analytics still has just one attempt. |
| Choose an older run from Delivery results. Refresh the tab. | Earlier receipts remain available. Expand the IDs and compare them with the original run. |

For the automated version run `npm run check` and `npm run test:e2e`. The latter uses an isolated Vite instance on port 5197 and locally installed Chrome. It includes keyboard controls and a 375 px viewport.

## Incident recovery and inspection

1. Set Orders to Down and Analytics to Healthy. Send three individual Stripe samples. Wait about 40 seconds for the last sample to exhaust its retries.
2. Open Event log. Expand the order count in the incident banner and select an order ID. Inspect the matching row, expand an HTTP 500 attempt, compare the successful Analytics response, and inspect the original payload.
3. Switch Orders to Healthy in Simulator. Return to Event log. Focus a failed row with J and press R. Verify that the banner drops from three failures to two. Retry both remaining failures from the banner. Confirm both recover and Analytics has one attempt on each event.
4. Send a burst and use the page controls at the bottom of the list. Search by ID or event type and filter by source and delivery status. A status filter matches any receiver. The banner covers all exhausted deliveries for that receiver regardless of filters, up to 1,000 at once.
5. Test keyboard navigation with / for search, J and K for movement, Enter for inspection and Escape to close. R retries a single exhausted destination. When more than one has failed, choose the destination in the inspector.

## Scope

The local loop runs the same claim, finish and recovery SQL as the worker and makes real HTTP requests to the two mock paths. It does not test Supabase scheduling, Vault, Vercel routing or hosted throughput. For concurrent Postgres lock tests, follow the separate integration instructions in README.md.
