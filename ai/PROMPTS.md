# Working with Codex on XRay

These notes were drafted with Codex from the [session export](sessions/xray.jsonl). The quotes preserve the original wording. The export contains the visible questions, prompts, progress updates and replies in order, from the first request through the film redesign, updated walkthrough and live deployment checks. It omits machine-generated environment records, tool internals and screenshots. Account names, local paths and sign-in information are redacted.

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

The coding tool was Codex (session model label `gpt-6.3-astra`), with one agent and no delegated implementation. The GitHub and Supabase connections published changes and inspected hosted state. Plugin management, computer use, Vercel CLI and Supabase guidance helped with setup and verification. The test tools included Vitest, PGlite, PostgreSQL 17, Deno and Playwright with Chrome. Playwright and FFmpeg captured and captioned the updated demo on a local instance. Image generation supplied the discarded background. The PDF and computer-use skills helped export the Paxel report.

## Gating a bulk retry

> Add a gated pre-replay canary to the incident banner when a destination has more than 1 dead delivery ("Verify 1, then retry N"): send a single immediate attempt for the oldest failed delivery, auto-queue the remaining N-1 only on 2xx, and abort immediately with the inline status/error if it fails without retrying or touching healthy destinations. Follow AGENTS.md design and transactional invariants, add unit and Playwright tests (including failure-abort and success-drain cases), update PRODUCT.md/MANUAL_TESTS.md, verify everything passes, and commit and push the milestone.

A healthy status page cannot tell Riya whether the payment handler is working. The live test showed why the first delivery matters. An HTTP 500 left the other two untouched, and a later HTTP 200 released them only after the receiver responded. Analytics received each payment once.

## Revising the film design

> make design look like an actual x ray report. Add the transparency that the report has. Keep the original too.

> this design is ugly, I can't even look at it. I don't want an actual x ray background I want the silhouette of x ray. When someone opens this page, the design itself should show that it is inspired from an x ray. People should remember this page for it's design.

The first version used an AI-generated chest radiograph behind the event rows. I rejected it because I wanted the interface itself to suggest X-ray film. The new version uses overlapping SVG lines and calibration marks in the header, leaving the event rows clear and the original paper view one click away.

> Good enough. Push the changes, deploy on Vercel and test the deployed version. Update the demo video and GIF with the new design also.

I kept the recording separate from the public simulator because an existing failed payment could have been swept into the demo replay. We checked both themes, keyboard navigation, mobile layouts and media playback on the public deployment.

## Paxel

[Read the XRay report](paxel-report.pdf). Pages 1 and 2 contain the project report. Page 3 contains Paxel’s answer to a follow-up about the five dimensions. It gives qualitative evidence for each dimension. Paxel did not publish numeric scores, model mix or a planning percentage. The Codex session recorded one model, listed above.

I disagree with Paxel calling “go with 0$ hosting stack” my most cryptic prompt. We were already comparing hosting options, and $0 was a clear budget limit.

### Scope and limitations

Codex opened in a separate desktop workspace. I associated a redacted copy of the conversation with XRay’s Git remote and paired it with a clean checkout at [41ec195](https://github.com/tarunshhharma/XRay/commit/41ec195052e8b8c159552e0d4db1ef40aa779caf). Report #4 covers one project and one session with 32 user messages and 149 assistant messages. The input preserved timestamps, model and token counts. It excluded private tool traces, screenshots, credentials, private links and environment details. The export ends after the film redesign, demo recording and production checks, before this report was generated.

### Code analysis

Paxel scanned 62 files across 14 code-quality dimensions, including 30 TypeScript and TSX files. It scored one of three work streams and skipped two for lack of evidence. The follow-up on page 3 covers the design revision and deployment. It describes what was visible in the conversation. The [manual test guide](../MANUAL_TESTS.md) explains how to check the behavior independently.
