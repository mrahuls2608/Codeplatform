# Security: CodePlatform

Last updated: 2026-12-08. The platform runs strangers' code, holds secret tests, stores candidates' results and takes payments. This document says how each is protected.

## 1. What we protect

| Asset | Worst case |
| --- | --- |
| Servers | Submitted code escapes the sandbox |
| Hidden tests and MCQ answers | An event becomes unfair |
| Candidate data | Personal results leak to another company or candidate |
| Accounts | Someone takes over an organization |
| Payments and allowance | Events published without payment, or free events repeated |
| Availability | An event stops halfway |

## 2. Trust boundaries

```mermaid
flowchart LR
    I[Internet: untrusted] --> C[Caddy] --> A[API: trusted]
    A --> D[(Database)]
    S[Submitted code: hostile] --- J[Judge server: exposed]
    J -->|limited endpoints| A
    P[Razorpay, Google, GitHub: checked] --> C
```

We assume the judge server could be broken into one day. So it has no database password, no payment or email keys, and no personal data. Its token can claim jobs, read tests and send results, and can be turned off from the admin page.

## 3. Running submitted code

| Control | Detail |
| --- | --- |
| Separate server | Only the judge runs on it |
| New box per test | Nothing is left from an earlier run |
| No network | In the sandbox. The judge server itself can reach only the API and, during setup, package sources. |
| Limits | CPU, wall time, memory, processes, output and file size |
| Nothing secret inside | Expected values, other tests, tokens and settings stay out of the box |
| Low privileges | Code runs as an unused user without extra rights |
| Easy to replace | The server is rebuilt from a script monthly and after any suspicion |
| Updates | Kernel and `isolate` security fixes within 7 days; critical ones before the next event |

Compilation is treated as hostile too, and runs in a limited box.

## 4. Keeping tests and answers secret

1. Separate response schemas for solvers and authors. Solver schemas have no field for hidden data.
2. The database refuses hidden test data in result rows.
3. Compile output is shown because no test data exists at that point. Printed text and errors from hidden tests are dropped in the judge.
4. Event questions are loaded through one function that checks the start time and registration.
5. Hints, solutions and chat use the "being tested" check in [architecture.md](architecture.md#3-being-tested).
6. Contest and hiring tests never go to the hosted backup runner.

**Remaining risk:** a program can reveal a little about a hidden test through its verdict or timing. Rate limits and stopping at the first failure reduce this, but no judge can remove it.

## 5. Sign-in

| Topic | Rule |
| --- | --- |
| Passwords | 10 to 128 characters, checked against a list of common passwords, hashed with Argon2id (19 MB, 2 passes, 1 lane) |
| Sessions | 32 random bytes; only a SHA-256 hash is stored; 14 days, renewed with use: a session with under 13 days left goes back to 14, so most requests don't write. Signing out deletes the session; banning a person ends all their sessions at once. |
| Cookie | `__Host-session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain` |
| Failed sign-ins | A wrong password and an unknown email get the same answer and take the same time. 5 failures for one email from one address lock that pair for 15 minutes. |
| Email links | Random, hashed, single use. Verification lasts 24 hours and reset 1 hour. The page needs a click, so email scanners don't use the link. A new link replaces the older unused one. Forgot-password always answers 202 before any lookup, and sends at most 3 emails an hour to one address. |
| Google and GitHub | Authorization code with PKCE and `state`, plus `nonce` for Google. Only verified provider emails are trusted. |
| Linking | Automatic only when both sides have verified the same email. An account whose email isn't verified here is never linked (the sign-in is refused), so nobody can take it over by registering its address with Google or GitHub first. One Google and one GitHub account per person. The trip keeps `state`, the PKCE verifier and `nonce` in a 10-minute `__Host-oauth` cookie that works once. |
| Sensitive actions | Deleting an account, starting a transfer and paying need a sign-in from the last 15 minutes |
| Admins | Two-factor sign-in through Google or GitHub is required by policy; password sign-in is off for admins |

## 6. Who can do what

| Action | User | Contest account | Company owner | Recruiter | Viewer | Reviewer | Admin |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Solve, take mocks, join contests | Yes | As a user | As a user | As a user | As a user | As a user | Not contests |
| Create club contests | No | Yes | No | No | No | No | No |
| Create hiring tests, invite | No | No | Yes | Yes | No | No | No |
| See candidate reports | No | No | Own | Own | Own | No | No |
| Pay, manage team, transfer | No | Own | Own | No | No | No | No |
| Review proposed questions | No | No | No | No | No | Yes | Yes |
| Weekly contests and ratings | No | No | No | No | No | No | Yes |
| Approve transfers and accounts | No | No | No | No | No | No | Yes |

- Permissions are checked in the API on every request. Hiding a button isn't a permission check. A role change counts on the person's next request.
- `apps/api/tests/api/permissions.test.ts` holds the table of every endpoint and who may call it. It fails when a route is missing from the table, and calls each one as a guest, user, reviewer and admin.
- Every admin and reviewer action is written to `audit_log` in the same transaction as the change: who, what, when and why (ADMIN-5). Rows are never changed or deleted.
- Guardrails: the only admin can't step down, nobody can ban themselves or an admin, and a new admin must have Google or GitHub connected.
- Every workspace query includes the workspace ID, so another account's ID returns 404.
- Admins can't open candidate reports in the app. Support access needs the company's written request and is logged.

## 7. Organization accounts

| Attack | Defense |
| --- | --- |
| Registering a company twice for more free events | Unique domain in the database, including closed accounts |
| Using `tech.acme.in` as a different company | Compared by main domain with the Public Suffix List |
| Using Gmail for a company | Refused, from a maintained list of public providers |
| Many clubs with Gmail addresses | Admin approval before publishing |
| Registering someone else's company | Needs a verified email at that domain. The real company can ask an admin for a transfer. |
| Stealing an account through a transfer | Owner's email, new owner and admin must all agree |
| Tricking support | A 7-day wait, notice to the registered email and a recorded reason |

A person could still buy a second domain. Watch for similar names and accept that some abuse costs less than stopping it.

## 8. Payments

- Card and UPI details go only to Razorpay. We store order and payment IDs.
- Only a signed webhook, or a direct check with Razorpay's API, marks an order paid. The browser can't.
- The signature is checked on the raw body with a constant-time comparison. Then amount, currency and order are compared with our record.
- Each webhook is handled once.
- Test keys are used everywhere except production.

## 9. Web protections

| Risk | Defense |
| --- | --- |
| Script injection | React escaping, Markdown without HTML, safe link types, and a Content Security Policy with nonces |
| Forged requests | `SameSite=Lax`, an `Origin` check, and no changes through `GET` |
| SQL injection | Parameters only |
| Extra fields | Strict Zod schemas; services choose which columns change |
| Harmful ZIP files | Limits on size, count and expansion; paths refused; read in memory, never unpacked to disk |
| CSV formulas | Cells starting with `=`, `+`, `-`, `@`, tab or return get a leading `'` |
| Open redirects | `returnTo` must be a path on this site |
| Framing | `frame-ancestors 'none'` |

The policy allows inline styles, because the math and editor libraries need them, and Razorpay's checkout only on billing pages.

## 10. Rate limits

| Action | Limit |
| --- | --- |
| Sign-in | 10 per minute per IP, and 5 failures per 15 minutes per account and IP |
| Register | 5 per hour per IP |
| Email links | 3 per hour per address |
| Run, Submit, chat | As in the [PRD](prd.md#65-limits-and-publishing-checks) |
| Hiring invites | 500 per day per company |
| Everything else | 300 per minute per user, or per IP for guests |

College labs share one IP, so limits for signed-in users are per user.

## 11. Privacy

- Candidates see what is recorded, who receives it and how long it's kept before they agree.
- We record that a tab was hidden and that a paste happened, with its size. We don't record the screen, camera, keystrokes or clipboard.
- Reports say these signals aren't proof of cheating. Nothing is rejected automatically.
- Logs contain IDs, never code, answers, emails or tokens.
- Get legal advice on India's data protection rules, the privacy policy and terms before the first hiring test with real candidates.

## 12. When something goes wrong

1. **Contain:** turn off the judge, end sessions or pause publishing from the admin page.
2. **Keep evidence:** copy logs and take a server snapshot before rebuilding.
3. **Fix:** change every secret the affected part could reach, and rebuild it from scripts.
4. **Tell people:** affected users and companies, and any authority the law requires.
5. **Learn:** write what happened and add a test that would have caught it.

## 13. Before launch

- [ ] Sandbox tests in [testing.md](testing.md#4-judge-tests) pass on the production judge
- [ ] Judge server can't reach the database or the internet
- [ ] Judge endpoints aren't reachable from outside
- [x] Permission tests cover every endpoint and role (`apps/api/tests/api/permissions.test.ts` fails if a route is missing)
- [x] Response check finds no hidden data or MCQ answers (submissions, contests, mock and hiring tests; the database also refuses hidden test output)
- [ ] Secrets are only in server settings, and secret scanning is on (code: done, nothing in the repository; **you**: turn on secret scanning under the repository's Settings → Code security)
- [x] Dependency and image scans have no known critical problems (`pnpm audit` on every change; Trivy on all three images nightly)
- [x] Payment tests pass with forged, repeated and wrong-amount webhooks (`apps/api/tests/api/billing.test.ts`)
- [ ] A backup has been restored
- [ ] Someone other than the author has tried to break the judge
- [ ] Privacy policy and terms are published (drafts at `/privacy`, `/terms` and `/refunds`; need a professional review, OPEN-7)
