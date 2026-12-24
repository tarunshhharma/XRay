# XRay · From acceptance to recovery

```text
POST /ingest/:slug → Vercel rewrite → Supabase ingest function
                                           │
                               one Postgres transaction
                               ├─ store original bytes
                               └─ queue one delivery per route
                                           │
                                      commit → 202

Supabase Cron (5 s) → reclaim expired jobs → find ready destinations
                                             ├─ Orders worker    → HTTP
                                             └─ Analytics worker → HTTP
                                                     │
                                  finish attempt and update delivery
                                  ├─ 2xx → delivered
                                  ├─ retry due → back to queue
                                  └─ exhausted → incident → manual retry
```

## What is durable

Sources and destinations are joined by routes. An event stores the source, raw bytes, allowed headers, receipt time and searchable metadata. A unique event/destination pair identifies a delivery. Its state, due time, failure count and claim token drive the queue. Each attempt records its own endpoint, times, HTTP status or error, latency when known and up to 4 KiB of response text. Incidents are grouped from exhausted deliveries.

The ingest function calls Postgres directly. A failed fan-out rolls back the event. A source without enabled routes gets 503. No downstream HTTP call is on the acceptance path.

## Crashes and duplicates

The claim and attempt start commit together before HTTP. If a worker dies, the next scheduler pass after 30 seconds marks the attempt abandoned and requeues an ordinary delivery. An abandoned verification returns to Needs action. A fresh token prevents an old worker from overwriting the new attempt.

Delivery is **at least once**. A receiver can commit an order just before the worker loses the response. Store the stable `X-Event-Id` under a unique constraint in the same transaction as the business update. Return success on duplicates. A fresh inbound POST gets a fresh ID, so also deduplicate by provider ID when a sender can resubmit the original event.

## Isolation and replay

Each ready destination gets a separate worker invocation. A destination row lock serializes slot allocation. Workers use `FOR UPDATE SKIP LOCKED`, claim up to five available slots and release locks before sending. Each call has a five-second deadline. Mocks retry after 5, 10 and 20 seconds. External routes get nine retries. Scheduling and backlog add delay.

Single replay resets the retry budget and preserves history. For a batch, the dashboard function checks the destination, failed IDs and timestamps. It claims one slot under the worker’s destination lock and sends the oldest failure outside the transaction. Only a current 2xx completion can record success and queue the remaining unchanged failures in one commit. A failed probe stays dead. A late response cannot release the batch.

## Limits at 100× traffic

[Vercel](https://vercel.com/docs/rewrites) forwards requests. [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) runs independently of browser activity. Five jobs per five-second tick limits sustained throughput to roughly one delivery per second per destination. At ten incoming events per second, each receiver can already accumulate nine queued jobs per second. The live 100-event test measured burst acceptance separately from draining the queue.

At 100× I would track oldest queued age, let workers refill available slots as requests finish, and scale independent consumers within destination limits. Then partition attempt history, move large bodies to object storage and establish retention limits before the [free database allowance](https://supabase.com/pricing) fills.
