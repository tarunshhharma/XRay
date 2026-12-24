# XRay · The morning after an outage

A customer paid and has no order. Riya has two jobs. Find that payment, then work out who else might be waiting. The most important action is to recover the missed deliveries without repeating work that already succeeded.

## Why recovery starts with the receiving app

[Stripe](https://docs.stripe.com/webhooks) retries live deliveries for up to three days. [GitHub](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks) leaves redelivery to the developer. During one store outage Riya may have to inspect multiple logs, learn different retry policies and decide whether someone else has already intervened.

[Hookdeck](https://hookdeck.com/docs/events) already provides attempt history and bulk retries. Its distinction between retrying deliveries and [replaying requests](https://hookdeck.com/docs/requests) is useful when routing rules change. For this three-person team, I wanted the ordinary recovery decision to fit inside a single button.

A server can be back online while its payment handler still fails. With 12 exhausted deliveries to Orders, **Verify 1, then retry 11** sends the oldest one immediately. This is a real payment event with its original ID. Only a 2xx response queues the other 11. A failure shows the HTTP status or error in the banner and stops there. Riya can investigate without another burst hitting a broken handler. Analytics keeps its successful receipts. Searching for one order leaves the incident scope unchanged.

## The extra feature I chose

Three failed deliveries might refer to one order. The incident expands into distinct order IDs with counts. Select one and the log matches that exact ID. Missing identifiers are counted separately. This gives Riya a starting point for support without claiming to know how many customers were affected. A 200 confirms receipt. Only the store can confirm fulfilment.

I chose that over a traffic chart, AI-generated diagnosis and a visual routing editor. None would tell Riya which order to look up next. I also deferred email alerts. The demo flags exhausted retries inside the app, so someone still needs to open it.

## What changed during the build

The first AI preview stopped at “Event storage is disconnected.” The finished empty state shows the route to both receivers and opens the simulator. A first pass at the simulator grouped results by test run. The main log now puts both outcomes on the same row, or in the same block on a phone. Muted green, amber and crimson distinguish receipt, retry and intervention. The largest red action appears only after automatic recovery stops.

## What I would measure next

Give a first-time user an order ID and a mixed outage. Can they find the payment and recover the backlog in under a minute, with zero extra deliveries to Analytics? That usability test is still open. Next I would add one notification per incident and measure the time from exhausted retries to first action, alongside the number of duplicate alerts.
