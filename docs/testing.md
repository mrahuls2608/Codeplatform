# Testing: CodePlatform

Last updated: 2026-12-08. Tests prove the criteria in [acceptance-criteria.md](acceptance-criteria.md).

## 1. What we test and where

| Kind | Tool | What it covers | Runs |
| --- | --- | --- | --- |
| Unit | Vitest | Scoring, ratings, streaks, prices, main domains, harness output | Every pull request |
| API | Vitest, Supertest, real PostgreSQL | Rules, permissions, transactions, races | Every pull request |
| Judge | Reference programs in the real sandbox | Verdicts, types, limits, isolation | Every pull request that touches the judge or harness; nightly |
| Browser | Playwright | Main flows | Every pull request in Chromium; nightly in Firefox and WebKit |
| Accessibility | axe, then by hand | Main pages in every visual style | Automated on every pull request; by hand before launch |
| Load | k6 | NFR-1 to NFR-4 | Before launch, before paid events, after judge changes |
| Recovery | Script and checklist | Restore and judge failure | Before launch, then every quarter |

The database is never mocked. Google, GitHub, Razorpay, email and the backup runner are replaced with fakes at the edge.

**Naming.** Put the criterion in the test name so it can be searched:

```ts
test('AC-CON-3.2 ranks by solved, then penalty', () => {
  expect(rank(example, 'PENALTY')).toMatchObject([
    { username: 'priya', rank: 1, penalty: 75 },
    { username: 'ravi', rank: 2, penalty: 90 },
  ]);
});
```

## 2. Unit tests that matter most

| Area | Cases |
| --- | --- |
| Contest scoring | The PRD example in both formats, ties, no submissions, compile and judge errors, same-second submissions, submissions after acceptance |
| Ratings | Three newcomers, ties, mixed `K`, one participant, recalculating later contests |
| Streaks | Gap days, today not counted yet, midnight, time zone change |
| Prices | Each limit alone and together, free events left and used, buying more places |
| Main domain | `acme.in`, `tech.acme.in`, `cs.college.ac.in`, capital letters, public providers |
| Test scoring | Single and multiple correct options, partly right choices, no answer |
| Harness | Every type in every language, empty and nested lists |

Ratings and scoring also get property tests. For example, changing the order of input rows never changes the result, and an extra wrong attempt never improves a rank.

## 3. API tests

**Permissions.** One table lists every endpoint with the expected status for each role, and for another organization's data. A test compares the table with the registered routes and fails if a new endpoint is missing.

**Hidden data.** Seed every hidden test, correct option and unopened question with a marker word. Call every solver endpoint before, during and after an event, and fail if a marker appears in any response.

**Races.** Run these in parallel against a real database, many times:

| Race | Must end with |
| --- | --- |
| Two registrations for the last place | One registered |
| Two publishes with one free event | One free, one priced |
| Two people registering one domain | One account |
| The same submission sent twice | One submission |
| Two accepted results for one question | One solve |
| Two reviewers deciding | One decision |
| Ratings applied twice | One change per person |
| The same webhook sent three times | One payment |
| Finish and the deadline at the same moment | One finished attempt |

**Time.** Boundary tests insert events with times around the database's current time. They don't change the application's clock, because the database decides.

## 4. Judge tests

`apps/judge/tests/programs` has small programs, each with its expected verdict.

| Group | Programs, in every language where possible |
| --- | --- |
| Verdicts | One for each verdict a program can cause |
| Types | Echo every supported type, including limits, empty values, quotes, line breaks and Unicode |
| Output | Prints before and during the function, prints the old marker, prints 2 MB |
| Time | Busy loop, sleep, many threads |
| Memory | Large list, deep recursion, slow leak |
| Processes | Fork bomb, background process left behind |
| Files | Reads system files, other boxes, old results; fills the scratch folder |
| Network | Opens connections to the internet, the API and local addresses |
| Compile | Huge error output, very slow templates, including files from outside the box |

Also test a judge killed during compilation and during a test, a late result after the lease expired, and wrong or old tokens.

## 5. Browser flows

1. Guest types code → signs up → code is still there → run → submit → accepted → solved and streak updated
2. Start a mock test → answer → reload → finish → report
3. Register a contest account → write a question → reference solution → publish → second user registers → solves → leaderboard is final
4. Full contest → buy places in test mode → registration reopens
5. Register a company → second person from the domain is refused → invite a candidate → consent → test → report
6. Transfer ownership through all approvals
7. Weekly contest → apply ratings → ranking and profile
8. Propose a question → changes requested → resubmitted → published
9. Chat in a question; closed during a contest; report and mute

Flows use roles and labels to find elements, as a screen reader would. Short events are created by seeding, not by waiting.

Most browser tests run against a small fake API (`apps/web/tests/support/fake-api.ts`), so they need no database and can reach rare answers such as 429 on demand. The full-stack tests (`apps/web/tests/fullstack`) run the same pages against the real API, PostgreSQL and Mailpit, to prove the session cookie, the `/api` route and the emails work across the two apps. They open the verify and reset links from the emails the API really sent (`tests/support/mailpit.ts`); the fake API hands out its tokens at `GET /__fake/links` instead. When a flow above is built, it moves to the full-stack set.

## 6. Load tests

| Test | Setup | Passes when |
| --- | --- | --- |
| Free event | 30 people, 60 minutes. Each runs every 2 minutes and submits every 5. Mixed languages. | NFR-1 and NFR-2 |
| Contest start | All registered people open the questions in the same 5 s | No errors; p95 under 1 s |
| Leaderboard | 500 people, 10 questions, 100 readers | NFR-3 |
| Judge restart | Restart the judge during the free event test | NFR-4 |
| Largest event | Increase people until a target fails | Records the largest size that can be sold, with 30% spare |

Run them on a copy of production, never during an event.

**Automated part.** `pnpm test:load` in `apps/api` (`tests/load/nfr.test.ts`) runs the contest-start, leaderboard and submit tests against a real HTTP server and PostgreSQL, every night in the **Nightly** workflow. `LOAD_PEOPLE` and `LOAD_READERS` change the size. First results on a CI-sized machine:

| Test | Requests | p95 | Budget |
| --- | --- | --- | --- |
| Contest start, 500 people | 500 | 218 ms | 1 s |
| Leaderboard, 500 people × 10 questions, 100 readers | 500 | 255 ms | 500 ms (NFR-3) |
| Accepting a Submit, 30 people | 150 | 82 ms | 300 ms (NFR-1) |

The first run found the leaderboard at 1.47 s: every reader recomputed the standings. They are now computed once per change and shared. NFR-2 (time to verdict) and the largest-event test need the real judge server, and NFR-4 (judge restart) is an API test: a job whose lease runs out is claimed again with nothing lost.

## 7. Accessibility checks by hand

- Complete flows 1, 2 and 5 with only a keyboard, including leaving the code editor.
- Complete flow 1 with NVDA and Firefox, and with VoiceOver and Safari.
- Zoom to 200% and 400%.
- Check both themes, reduced motion and forced colors.

Automated already: axe (WCAG 2.2 AA) on every page in both themes, keyboard paths in the component tests, no sideways scrolling at 320 px wide (400% zoom) and axe with forced colours (`apps/web/tests/e2e/reflow.spec.ts`). The screen reader runs above stay manual.

## 8. Continuous integration

```text
pull request: per changed app: install → check → unit + API → build → browser (Chromium) → judge, if changed
              web, and API source changes: full-stack test (web + real API + PostgreSQL + Mailpit)
main:         same → build images → deploy to staging → smoke test
nightly:      load tests → Firefox and WebKit browser tests (.github/workflows/nightly.yml)
release:      manual approval → deploy → smoke test
```

A failing test blocks merging. A test that fails at random is fixed or removed within two working days.

There's no overall coverage target. The API's domain functions and permission code should have every branch tested.

## 9. Ready to release

- [ ] Every criterion for the released requirements has a passing test or a signed manual check
- [ ] No open bug causes a wrong score, a leak, a wrong charge or lost work
- [ ] Load and recovery tests passed on the production setup
- [ ] The checklist in [security.md](security.md#13-before-launch) is complete
- [ ] The release can be rolled back, and that has been tried on staging
