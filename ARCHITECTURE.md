# XRay architecture | $0 deployment plan

Deployed for the take-home on Vercel Hobby and Supabase Free in Mumbai. No paid services or expiring trial credits.

- [Vercel Hobby](https://vercel.com/docs/plans/hobby) serves the React/Vite interface and routes API paths to Supabase. No Vercel scheduled jobs.
- [Supabase Free](https://supabase.com/pricing) hosts Postgres, Cron and TypeScript Edge Functions for ingestion, delivery and the two simulated receivers.
- [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) checks Postgres every five seconds. Recover stale claims and invoke the private worker only when work is due. Keep cron history bounded. The dashboard can be closed.
- [Edge Functions](https://supabase.com/docs/guides/functions/limits) have a 150-second free worker lifetime. Process bounded batches and store progress in Postgres. Never depend on an in-memory timer for recovery.

## Event path

    POST /ingest/:source_slug -> Postgres transaction -> commit -> 202
                                   | raw event
                                   | one delivery per destination
    Cron -> worker -> claim due rows -> HTTP -> record attempts
                             | Orders      (5 in flight)
                             | Analytics   (5 in flight)

Lock destination rows when allocating slots across concurrent workers. Claim due deliveries with FOR UPDATE SKIP LOCKED. Record attempt starts before sending. Enforce a five-second HTTP deadline. Reclaim processing rows older than 30 seconds and fence late results with a claim token. A crash after receipt can cause duplicates. Receivers should deduplicate by stable X-Event-Id in the same transaction as their business change.

## Deployment checks

Free projects can pause after a week of inactivity. Verify availability during the 14-day evaluation, including a mid-period end-to-end test. Monitor the 500 MB database allowance, function quotas and egress. Test the 100-event burst and recovery with the dashboard closed before submission. Use the in-app incident banner by default. External email needs a verified free sending option.
