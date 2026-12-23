# Project Rules: Webhook Relay ("The Missing Events")

## Product Goal
Build an inbound webhook gateway for a 3-engineer startup. Primary user: Riya.
Core value: quiet when healthy, unmistakable when broken, zero dropped events, one-click outage recovery.

## Hard Architectural Invariants
1. **Transactional Ingest:** `POST /ingest/:source_slug` MUST save the raw event and create all fan-out `deliveries` rows in a single Postgres transaction, then return `202 Accepted` immediately. Never make outbound HTTP calls during ingestion.
2. **Crash-Safe Worker:** Use Postgres `SELECT ... FOR UPDATE SKIP LOCKED` for job claiming. Include a reaper that resets `processing` rows stuck longer than 30s back to `retrying`.
3. **Noisy-Neighbour Isolation:** Enforce per-destination max concurrency (default 5) and strict HTTP timeouts (5s). A slow or failing destination must never delay healthy destinations.
4. **At-Least-Once Delivery:** Attach a stable `X-Event-Id` header to every delivery attempt and log every attempt (status code, latency ms, truncated response body).
5. **Built-in Simulator:** Include pre-seeded mock destinations (`/mock/orders`, `/mock/analytics`) with runtime toggles (Healthy 200, Down 500, Slow 4s) plus a 100-event burst generator so evaluators can test without a server.

## Design & Craft Rules (Strictly No AI Slop)
- **Aesthetic:** Utilitarian flight-recorder / Swiss grid. Warm paper background (`#FAF9F7`), crisp 1px borders (`#E4E4E7`), high-contrast ink (`#111827`).
- **Colour:** Semantic status only—muted emerald (delivered), amber (retrying), crimson (dead/needs action). NO purple gradients, NO glowing cards, NO glassmorphism, NO emojis as icons (use Lucide icons).
- **Typography:** Inter / IBM Plex Sans for UI; JetBrains Mono with `tabular-nums` for IDs, HTTP codes, latencies, timestamps, and JSON payloads.
- **Hierarchy:** Failure/triage banner must carry the highest visual weight when incidents exist. No fake charts or decorative stat cards.
- **Copy:** Plain, specific text everywhere—especially empty states and errors. Never use marketing fluff like "Supercharge" or "Seamless".
- **Polish:** Must work cleanly on mobile (stacked cards, no horizontal table overflow), support keyboard navigation (`j`/`k` list, `r` replay, `/` search), and handle messy/huge JSON payloads gracefully.

## Workflow Rules
- Work in small, verifiable milestones. Do NOT generate the entire app in one shot.
- After each milestone, run tests and commit the verified changes separately. Keep the real commit history. Wait for review before starting the next milestone.
- Never hardcode secrets; keep all config in `.env.example`.
