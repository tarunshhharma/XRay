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
3. Leave Orders down. With three failures, click **Verify 1, then retry 2**. Expect **HTTP 500** inside the banner. Only the oldest failed delivery gains a fifth attempt, marked Verification. Check its response for the original event ID. Wait at least 10 seconds. All three should still need attention, with no further attempts.
4. Set Orders to Slow. Return to the log and click **Verify 1, then retry 2** again. During the four-second wait the button is disabled. Only the oldest current failure should be sending. After HTTP 200, the remaining two queue automatically. Expect **3 of 3 delivered** and no incident. Analytics must still have exactly one attempt per event.
5. Repeat with two failures at a phone width of 375 px. Check that **Verify 1, then retry 1** fits and the error wraps. Restore Orders to Healthy. Focus a failed row with J and press R for a single retry. The last failure should show **Retry 1 to Orders** and recover directly without a verification step.
6. Send a burst and use the page controls at the bottom of the list. Search by ID or event type and filter by source and delivery status. A status filter matches any receiver. The banner covers all exhausted deliveries for that receiver regardless of filters, up to 1,000 at once.
7. Test keyboard navigation with / for search, J and K for movement, Enter for inspection and Escape to close. R retries a single exhausted destination. When more than one has failed, choose the destination in the inspector.

## Scope

The local loop runs the same claim, finish and recovery SQL as the worker and makes real HTTP requests to the two mock paths. It does not test Supabase scheduling, Vault, Vercel routing or hosted throughput. For concurrent Postgres lock tests, follow the separate integration instructions in README.md.

## Hosted verification, 23 December 2026 (before the canary change)

The deployed suite ran against https://xray-henna.vercel.app in fresh Chrome contexts. The first pass exposed double encoding of array parameters by the PostgreSQL driver. The affected queries now bind serialized JSON as text before casting to jsonb. Database regression tests use the same driver.

After the fix, both deployed scenarios passed. The short outage recovered automatically. The slow receiver took 4,031 ms. Three events exhausted retries at Orders, then recovered through one individual retry and one bulk replay. Each kept its original event ID and Analytics received each only once. A repeated replay request queued nothing.

The second 100-event burst returned 100 unique receipts in 906 ms. After the browser closed, the hosted worker delivered all 200 copies, with one attempt each. Across both test passes and the initial smoke check, the database contained 211 events and 422 successful deliveries. No attempts remained open. These are sample measurements, not a throughput guarantee.

The worker returned 401 without its private header. Invalid filters and replay selections returned 400, an unknown source returned 404, unsupported ingestion methods returned 405 and a payload exceeding 1 MiB returned 413. A separate hosted database transaction simulated a 31-second stale claim, verified that the replacement claim won and rolled back its test fixtures.
