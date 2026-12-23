# XRay | Recover an outage

*Local build through Step 6.*

## Start with the support ticket

A customer says they paid. Riya needs to find the order, see which app missed the payment event and recover the rest of the backlog. A successful HTTP response confirms receipt only. XRay cannot verify fulfilment or account for events that never reached it.

[Stripe](https://docs.stripe.com/webhooks) retries live deliveries for up to three days. [GitHub](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks) leaves redelivery to developers. Checking each provider means reconstructing one outage several times. [Hookdeck](https://hookdeck.com/docs/events) offers attempt history, custom fields and bulk retries. Its distinction between retrying deliveries and [replaying requests](https://hookdeck.com/docs/requests) helps with complex routing. During an outage, Riya should have one obvious action with a clear scope.

## What Riya sees

When healthy, show a searchable event list. During brief failures, show the next automatic retry. When retries run out, group unresolved failures by destination and show an incident above the log. Email is deferred until a verified sender is available. A fictional example shows the intended hierarchy.

> **Orders needs attention** · 12 deliveries failed since 09:14  
> 9 distinct order IDs · 2 deliveries without an order ID  
> Analytics received all 12. **Retry 12 failed deliveries to Orders**

Queue only the displayed failures still eligible at click time. Skip anything already delivered or in progress. Show how many succeeded and what remains. Open an event to inspect the original payload, destinations and each attempt's time, status, latency and response.

**The extra feature is an order impact list.** Ten deliveries can concern one order. Group explicit order IDs from supported sample fields within the store and make each ID searchable. Keep unmatched deliveries visible. Never infer a customer count. This helps Riya answer the support ticket directly. A traffic chart or AI error summary would still leave her searching through payloads.

## Scope and validation

The first preview showed a disconnected event log. I replaced it with a small routing diagram and a direct path to the simulator. On desktop, aligned receiver columns show where delivery diverged. On phones, both outcomes stay together under the event. Keep recovery visible on a phone and support keyboard navigation. Include Orders and Analytics simulators with 200, 500 and four-second responses, plus single and 100-event sends. Defer visual routing, transformations and team management.

Send 100 events in ten seconds with Orders down. Reconcile every accepted ID. Verify automatic recovery after a brief outage and manual recovery after retries run out. Analytics should receive no extra attempts from recovery. Ask a first-time tester to find an order and recover the backlog in under a minute. Record friction and document actual design revisions here. Next, let stores specify their order ID field and measure the share of unmatched deliveries.
