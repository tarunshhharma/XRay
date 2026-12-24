# Working with Codex on XRay

These notes were drafted with Codex from the [session export](sessions/xray.jsonl). The quotes preserve the original wording. The export contains the visible questions, prompts, progress updates and replies in order, from the first request through submission preparation. It omits machine-generated environment records, tool internals and screenshots. Account names, local paths and sign-in information are redacted.

## The prompt that shaped the architecture

> this is what I will be building, read agents.md use XRAY folder in downloads as the directory

The important part was pointing Codex at [AGENTS.md](../AGENTS.md) before it scaffolded anything. That file required the original bytes and all destination jobs to commit together before returning 202. It also made separate concurrency limits and a crash-recovery test part of the design from day one.

## Where the AI was wrong

> start step 7. deploy on Vercel and Supabase using the free tiers, test everything on the deployed version, commit and push the code also.

The local checks gave us too much confidence in replay. The deployed browser test accepted 100 events but got HTTP 500 when it asked for results, and replay left Orders failed. Codex traced the errors to the driver encoding JSON twice, fixed the parameter casts, and added a regression test through the actual Postgres driver before repeating the live run.

## A prompt that needed a rewrite

> approved, commit and push step 2 and begin step 3

> you need to commit after every step and changes in the code need to recorded and not just a single final commit. Did you not read the assignment rules, take the permission required now

The first instruction authorized Step 2, while the rules still told Codex to stop before every later commit. The follow-up made the desired order explicit, and [the rules changed](../AGENTS.md) to test and commit each milestone before review. The separate Windows authentication failure required connecting GitHub and verifying the branch directly.

## A recommendation I rejected

> go with 0$ hosting stack

Codex proposed a persistent Railway worker on a paid plan. The zero-dollar constraint led to Vercel Hobby and a five-second Supabase Cron job that dispatches work only for ready destinations. The trade-off is visible in the demo. Accepting a burst takes seconds, while draining it takes roughly 100 seconds.

## Rules, tools and models

> start step 6. Follow the design rules in AGENTS.md and make sure the dashboard doesn't look like AI slop. Test, commit and push the code also.

The rules gave failures the strongest visual weight and specified how to inspect a row from a keyboard. That gave us concrete checks for the desktop log and phone layout. The original disconnected preview became an empty state with a routing diagram and a way to send a sample.

The coding tool was Codex (session model label `gpt-6.3-astra`), with one agent and no delegated implementation. The GitHub and Supabase connections published changes and inspected hosted state. Plugin management, computer use, Vercel CLI and Supabase guidance helped with setup and verification. The test tools included Vitest, PGlite, PostgreSQL 17, Deno and Playwright with Chrome. Playwright and FFmpeg captured and captioned the live demo.

## Paxel

This submission uses the assignment’s raw-session option. The Codex session began in a separate desktop workspace before the first prompt selected XRay as the working directory. A project-only report could not be verified from that session location. The session was not uploaded to Paxel or its analysis providers. There is no report finding to dispute.
