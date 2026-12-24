# Working with Codex on XRay

These notes were drafted with Codex from the [session export](sessions/xray.jsonl). The quotes preserve the original wording. The export contains the visible questions, prompts, progress updates and replies in order, from the first request through the live canary tests. It omits machine-generated environment records, tool internals and screenshots. Account names, local paths and sign-in information are redacted.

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

## Gating a bulk retry

> Add a gated pre-replay canary to the incident banner when a destination has more than 1 dead delivery ("Verify 1, then retry N"): send a single immediate attempt for the oldest failed delivery, auto-queue the remaining N-1 only on 2xx, and abort immediately with the inline status/error if it fails without retrying or touching healthy destinations. Follow AGENTS.md design and transactional invariants, add unit and Playwright tests (including failure-abort and success-drain cases), update PRODUCT.md/MANUAL_TESTS.md, verify everything passes, and commit and push the milestone.

A healthy status page cannot tell Riya whether the payment handler is working. The live test showed why the first delivery matters. An HTTP 500 left the other two untouched, and a later HTTP 200 released them only after the receiver responded. Analytics received each payment once.

## Paxel

[Read the XRay report](paxel-report.pdf). Pages 1 and 2 contain the project report. Page 3 contains Paxel’s answer to a follow-up about the five dimensions. It gives qualitative evidence for each dimension. Paxel did not publish numeric scores, model mix or a planning percentage. The Codex session recorded one model, listed above.

I disagree with Paxel calling “begin with step 2” my most cryptic prompt. We had already agreed on a numbered plan. In that conversation, the step number told the agent exactly which work to start.

### Scope and limitations

Codex opened in a separate desktop workspace. For this upload, a redacted copy of the session was associated with XRay’s Git remote and paired with a clean checkout at `6a8b112`. Paxel confirmed one repository and one session covering steps 1–8, with 18 user messages. The copy preserved timestamps, model and token counts. It excluded private tool traces, screenshots, credentials and environment details.

### Code analysis

Report #2 covers the same nine commits as the first upload. Git initially rejected the read-only Docker checkout because its owner differed from the container user. The rerun trusted only the verified `/repo` mount inside the container and accounted for Windows line endings. Git confirmed a clean diff before analysis. Paxel scanned 56 tracked files across 14 code-quality dimensions, including 29 TypeScript and TSX files. It scored one of two work streams and skipped the other for lack of evidence.

Paxel labels four test files as Jest on page 3. The [test scripts](../package.json) use Vitest for those four files and Playwright for three browser test files. The [worker tests](../tests/worker.test.ts) cover retry limits, stale claims and late completions.
