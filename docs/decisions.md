# Decisions: CodePlatform

Last updated: 2026-12-08.

**You decided** marks a choice made by the product owner. **Proposed** marks a technical choice made while writing these documents. Proposed choices can still change; the last column of the summary says what that would cost.

## Summary

| ID | Decision | Status | Cost to change later |
| --- | --- | --- | --- |
| D-01 | Practice, mock tests, contests and hiring in one app, without AI | You decided | Medium |
| D-02 | Express for the API | You decided | High |
| D-03 | PostgreSQL | You decided | High |
| D-04 | Job queue in PostgreSQL, without Redis | Proposed | Low |
| D-05 | Own judge on a separate server | You decided | Medium |
| D-06 | Hosted backup only for practice and mock tests | Proposed | Low |
| D-07 | Complete-a-function questions | You decided; types proposed | High |
| D-08 | One login with separate contest and company accounts | You decided | High |
| D-09 | One account per organization, found by email domain | You decided; method proposed | Medium |
| D-10 | Ownership transfer needs owner and admin approval | You decided | Low |
| D-11 | Three free events, then pay per event | You decided | Medium |
| D-12 | Only weekly admin contests change ratings | You decided; formula proposed | Medium |
| D-13 | Question chat, and one common room per contest | You decided; locking proposed | Low |
| D-14 | Coding questions are all or nothing | Proposed | Medium |
| D-15 | Sessions stored in the database | Proposed | Medium |
| D-16 | Three visual styles, one per area | You decided | Medium |
| D-17 | Two small servers at the start | Proposed | Low |
| D-18 | One table for all events and one for all attempts | Proposed | High |
| D-19 | Web, API and judge are separate apps with no shared code | You decided | Medium |

## D-01: One app, four areas, no AI

Practice brings people in, mock tests and contests bring them back, and contest and company accounts pay. All four share questions, judging and timers. AI features and study plans wait for release 2.

**Trade-off:** this is a large first release. The [plan](implementation-plan.md) has a usable product after phase 4, before contests and payments.

## D-02: Express

It's familiar and quick to start with. NestJS would provide more structure but more code to learn and write; Fastify was also considered.

**Trade-off:** Express doesn't enforce structure, so the module rules in [architecture.md](architecture.md#2-api-structure) have to be followed and checked by lint.

## D-03: PostgreSQL

Rankings, limits, payments and ownership need transactions and rules the database can enforce. MongoDB was considered and would need more of this in code.

**Trade-off:** schema changes need migrations, and more SQL knowledge.

## D-04: Queue in PostgreSQL

A submission and its job are saved in one transaction, so neither can be lost. At this size, Redis would add a server to run and a second place for data to disagree.

**Change when:** claiming jobs shows up as a real cost in database monitoring.

## D-05: Own judge

It has no fee per run, keeps hidden tests private and is valuable to build. `isolate` was chosen over a new Docker container per test because it starts faster and measures CPU time and memory directly. It was made for programming contests.

**Trade-off:** we're responsible for its security. If `isolate` doesn't work on the chosen server, use Docker with gVisor behind the same interface.

## D-06: Limited backup

A hosted runner keeps practice working if our judge is down. Contest and hiring tests don't go there, because they'd leave our control and timings would differ between people.

**Trade-off:** if the only judge fails during an event, people wait. A second judge solves this and is required before paid events.

## D-07: Complete a function

This matches interview practice. The platform creates the code around the function in six languages.

Release 1 supports numbers, booleans, text, lists and lists of lists. Linked lists and trees are common in interviews but need extra design in every language, especially C. They should be the first addition after launch.

## D-08: One login, separate accounts

One person, one email and one password or provider. Contest and company accounts have their own data, allowance and payments. Two logins with the same email would confuse Google sign-in and password reset.

## D-09: One account per organization

This prevents repeating the free allowance. The email's main domain identifies an organization, because names are easy to change and tax numbers would block small clubs. Clubs without a domain need admin approval.

**Trade-off:** two clubs at one college share a domain, so the second needs an admin exception (OPEN-2 in the PRD). Someone with a second domain can still register twice.

## D-10: Ownership transfer

The registered owner's email starts and confirms it, the new owner accepts, and a platform admin approves. An admin can start one for a lost email, with a 7-day wait.

## D-11: Pay per event

Three free events in total, each with 3 questions and 30 people. After that, the price depends on questions and people. Most clubs don't run events every month, so a subscription would suit them badly.

Razorpay is proposed because the first customers are in India and it supports UPI. Prices are settings, not code.

**Trade-off:** income is less predictable than a subscription.

## D-12: Ratings

Only weekly contests count, so nobody can create or buy an easy contest to raise a rating. The formula compares each person with everyone else, in the style of Elo. It's short enough to explain to users and test by hand.

**Trade-off:** CodeChef and others use more advanced systems that handle uncertainty better. Results are stored, so ratings can be recalculated with a new formula.

## D-13: Chat

Global questions each have a room. A contest has one common room and none per question. Participants can't post while it's running, because they could share answers; organizers can still make announcements. Only the locking is proposed (OPEN-5 in the PRD).

Server-Sent Events are enough, since people send messages through normal requests.

## D-14: All or nothing

A coding question earns full points or none. It's simple, and it lets judging stop at the first failure, which matters on a small server.

**Trade-off:** hiring tests often give part marks. Adding them later means running every test for hiring submissions.

## D-15: Database sessions

Bans, sign-outs and password resets take effect at once. With self-contained tokens, they would wait until the token expired.

**Trade-off:** one small query per request.

## D-16: Three styles

Clean pages for reading and managing, a dark dense screen for coding, and bold pages for contests and rankings. All three share the same components, spacing and status colors, so it still feels like one product.

## D-17: Two small servers

The budget is close to zero, and submitted code must not run beside the database. Both servers fit a free allowance.

**Trade-off:** a free server can be taken away and has no guarantee. That's acceptable for practice and not for paying customers, so a paid judge comes before the first paid event.

## D-18: Shared tables

Club contests, weekly contests and hiring tests all have questions, people, times and publishing. Keeping them together means one set of rules for limits, locking and payment. Database checks keep the differences safe, such as a club contest never being rated.

## D-19: Separate apps, no shared code

Web, API and judge are hosted and released separately. Each app is a self-contained project in `apps/` with its own `package.json`, lockfile, settings, Dockerfile and CI workflow. There is no `packages/` folder and no root workspace, so changing or deploying one app never needs another app's code.

| Was planned as a shared package | Now |
| --- | --- |
| `contracts` | The API owns its Zod schemas and publishes an OpenAPI file. The web app generates its TypeScript types from that file, and CI fails if the generated types are out of date. The judge keeps its own small schemas for the judge endpoints and has contract tests against the same file. |
| `domain` | Lives in the API. The web app shows values the API has already calculated. |
| `harness` | Lives in the API. The API builds the full program from the signature and the user's function and sends it with the job; the judge compiles and runs what it receives. |
| `ui` | Lives in the web app, in `apps/web/src/ui`. |

**Considered:** a pnpm workspace with shared packages. It avoids writing types twice, but ties the three apps' builds, versions and releases together.

**Trade-off:** API types are written once and generated for the web app, so a breaking API change shows up as a type error in the web app's CI rather than in one combined build. The API keeps `/api/v1` stable and adds fields rather than changing them.

**Look again:** if a fourth app needs the same code, or generated types prove hard to keep in step.

## Adding a decision

Use the next number. Write the choice, why, what else was considered, the trade-off and when to look at it again. Don't rewrite an old decision; mark it "Replaced by D-xx".
