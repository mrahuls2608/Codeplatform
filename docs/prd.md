# Product Requirements: CodePlatform

Last updated: 2026-12-08. Covers release 1. Nothing here is built yet. "CodePlatform" is a working name.

## 1. Summary

CodePlatform is a web app where people practice coding questions, take timed mock tests and compete in contests. Clubs run their own contests on it, and companies run hiring tests. Solving is free. Contest and company accounts get a free allowance, then pay per event.

## 2. Users

| User | What they do |
| --- | --- |
| **Guest** | Reads global questions, public contests and rankings |
| **User** | Solves questions, takes mock tests, joins contests, chats, proposes questions |
| **Contest account** | Creates and runs contests |
| **Company account** | Creates and runs hiring tests, with a team |
| **Candidate** | A user invited to a hiring test |
| **Reviewer** | Reviews questions proposed for the whole app |
| **Admin** | Runs weekly contests and manages questions, users, prices and the judge |

A person has one login. Contest and company accounts are separate workspaces under that login, and the person switches between them and their personal account.

## 3. Goals

1. A new user solves a first question within 10 minutes of arriving.
2. A club can publish a three-question contest in under an hour without help.
3. Everyone in an event gets the same rules, limits and clock.
4. Hidden tests and MCQ answers never reach someone who is being tested.
5. A platform failure never costs anyone score, rank or a paid event.

## 4. Not in release 1

- Any AI feature
- Study plans and their streaks
- Live interviews, video or private messages
- Monthly subscriptions
- Plagiarism detection, webcam or screen recording
- Linked list and tree questions (see D-07 in [decisions.md](decisions.md))
- Native mobile apps

## 5. Functional requirements

Each requirement has tests in [acceptance-criteria.md](acceptance-criteria.md) under the same ID.

### Sign-in

| ID | Requirement |
| --- | --- |
| AUTH-1 | A guest can register with a username, email and password. |
| AUTH-2 | A guest can register or sign in with Google or GitHub. |
| AUTH-3 | A user can sign in and out. Signing out ends the session on the server. |
| AUTH-4 | A user can verify their email. Contest accounts, company accounts, chat and question requests need a verified email. |
| AUTH-5 | A user can reset a forgotten password. This ends all their sessions. |
| AUTH-6 | A user can delete their account. Contest results stay under an anonymous name. An owner must first transfer or close their contest and company accounts. |

### Contest and company accounts

| ID | Requirement |
| --- | --- |
| ACC-1 | A verified user can register their organization for a contest account, a company account or both. |
| ACC-2 | A user can switch between Personal, Contest and Company without signing in again. |
| ACC-3 | A company owner can invite team members as Recruiter or Viewer, and remove them. |
| ACC-4 | Only a contest account can create contests, and only a company account can create hiring tests. Weekly contests are created by admins. |
| ACC-5 | An organization can register only once for each account type. A second email from the same organization is refused. |
| ACC-6 | Ownership can move to another email only after the registered owner's email confirms it, the new owner accepts and a platform admin approves. |

### Global questions

| ID | Requirement |
| --- | --- |
| PRAC-1 | Anyone can browse, search and filter published coding questions by difficulty and topic. Signed-in users can also filter by solved state. |
| PRAC-2 | A question page shows the statement, examples, limits and an editor with a starter function in JavaScript, TypeScript, Python, Java, C and C++. |
| PRAC-3 | Unsubmitted code is saved in the browser for each user, question and language. |
| PRAC-4 | A question can have written hints, shown one at a time, and a written solution. Both are blocked while the user is being tested on that question. |

### Judging

| ID | Requirement |
| --- | --- |
| JUDGE-1 | **Run** tests code against every sample and shows input, expected value, returned value and printed output. |
| JUDGE-2 | **Submit** tests code against all tests, samples first, and stops at the first failure. |
| JUDGE-3 | Every finished submission has one verdict from section 6.1. |
| JUDGE-4 | Data from hidden tests, including printed output and errors, is never sent to the person solving. |
| JUDGE-5 | Each question's time and memory limits are enforced, adjusted by language. |
| JUDGE-6 | If a judge fails, the submission is retried. If every attempt fails, the verdict is `JUDGE_ERROR`, which costs nothing. |
| JUDGE-7 | A user can see their own submissions, with code and results. |
| JUDGE-8 | Sending a request twice creates one submission. Runs and submits are rate limited. |

### Mock tests

| ID | Requirement |
| --- | --- |
| MOCK-1 | A user can start a timed mock test by choosing length, number of coding and MCQ questions, difficulty and topics. |
| MOCK-2 | Coding questions are ones the user hasn't solved. MCQs they have seen least recently come first. |
| MOCK-3 | Answers save as the user works. The test ends when they finish or time runs out. |
| MOCK-4 | A report shows the score, time and attempts per question, correct MCQ answers with explanations, and space for notes. |
| MOCK-5 | A user can see past mock tests and how their score has changed. |

### Contests

| ID | Requirement |
| --- | --- |
| CON-1 | A contest account can create, edit and delete a draft contest. |
| CON-2 | It can write coding questions and tests, import tests from a ZIP, and check them with a reference solution. |
| CON-3 | It chooses one scoring format: points and time, or solved and penalty. |
| CON-4 | A contest can be published only when it passes the checks in section 6.5. |
| CON-5 | Questions, tests, scoring and start time lock at the start. After that, the end time can only move later. |
| CON-6 | A published contest can be cancelled before it starts. |
| CON-7 | A signed-in user can register until the end if there is space, and withdraw before the start. People who run the contest can't compete in it. |
| CON-8 | Questions stay hidden until the start, then open to registered users at the same moment. |
| CON-9 | Submissions are accepted from the start up to, but not including, the end. |
| CON-10 | A public leaderboard updates during the contest. It is **Provisional** until everything is judged, then **Final**. |
| CON-11 | The contest account can download the results as CSV. |

### Weekly contests, ratings and streaks

| ID | Requirement |
| --- | --- |
| RANK-1 | An admin can create and run a weekly contest with the same tools as a contest account and no size limit. |
| RANK-2 | Only weekly contests change ratings. Club contests, mock tests and hiring tests never do. |
| RANK-3 | A rated user has a rating, a star level and a global rank, calculated by section 6.4. |
| RANK-4 | After a weekly contest, an admin can publish its questions to the global list. |
| STREAK-1 | A user has a current and best streak of days on which they solved a global question for the first time. |

### Hiring tests

| ID | Requirement |
| --- | --- |
| HIRE-1 | A company can create a hiring test with MCQ and coding questions, using its own or published global questions, and set points, length and an open period. |
| HIRE-2 | It can invite candidates by email, singly or from a CSV. Each gets a private link that works only for that email. |
| HIRE-3 | A candidate starts once, at any time in the open period, and gets the full length. |
| HIRE-4 | The test records tab switches and pastes. Candidates are told before they start and must agree. |
| HIRE-5 | The company sees a report per candidate and a ranked list, and can download a CSV. |
| HIRE-6 | Candidates don't see scores, correct answers or other candidates. |
| HIRE-7 | Candidate results are deleted 180 days after the test closes. The company can delete them sooner. |

### Chat

| ID | Requirement |
| --- | --- |
| CHAT-1 | Each global coding question has one chat room. Guests can't read or post. |
| CHAT-2 | Each contest has one common room for registered participants, and no rooms per question. |
| CHAT-3 | Participants can't post in a contest's room while it is running. The people running it can post announcements. |
| CHAT-4 | Users can delete their own messages and report others. Admins can delete messages and mute users; a contest account can delete messages in its own room. |

### Question requests

| ID | Requirement |
| --- | --- |
| REQ-1 | A verified user can propose a coding question or MCQ for the whole app, and track its status. |
| REQ-2 | A reviewer can approve, reject or ask for changes, with a comment. Nobody reviews their own question. |
| REQ-3 | A contest or company account can propose a copy of its own question after the event that used it has ended. |

### Billing

| ID | Requirement |
| --- | --- |
| BILL-1 | Each contest and company account gets the free allowance in section 6.6. |
| BILL-2 | Anything over the allowance shows a price before publishing, and the event is published only after payment is confirmed. |
| BILL-3 | When an event is full, new registrations or invites stop. The account can pay for more places, and people already in aren't affected. |
| BILL-4 | An admin sets the prices. Until they're set, only free events can be published. |
| BILL-5 | An account can see its payments, receipts and remaining free events. |

### Profile and administration

| ID | Requirement |
| --- | --- |
| PROF-1 | A public profile shows rating, stars, rank, solved counts, streaks and public contests. Mock and hiring tests are never public. |
| ADMIN-1 | An admin can create, publish and archive global questions, including MCQs. |
| ADMIN-2 | An admin can change roles, ban users and suspend contest or company accounts. A ban takes effect on the next request. |
| ADMIN-3 | An admin can correct a test or MCQ answer and rejudge. Original times are kept. |
| ADMIN-4 | An admin can see judge health, queue length and recent errors. |
| ADMIN-5 | Every admin and reviewer action is recorded in an audit log. |

## 6. Business rules

This section is the single source of truth for rules. Other documents link here.

### 6.1 Verdicts

| Verdict | Meaning | Wrong attempt? |
| --- | --- | --- |
| `ACCEPTED` | Every test passed | No |
| `WRONG_ANSWER` | The returned value is wrong | Yes |
| `TIME_LIMIT` | Used more than the allowed time | Yes |
| `MEMORY_LIMIT` | Used more than the allowed memory | Yes |
| `OUTPUT_LIMIT` | Printed more than 1 MB | Yes |
| `RUNTIME_ERROR` | Crashed, or exited without returning a value | Yes |
| `COMPILE_ERROR` | Did not compile | No |
| `JUDGE_ERROR` | The platform failed | No |

Returned values are compared by type. Whole numbers, booleans and text must match exactly. Decimals match within 0.00001, absolute or relative. A question can say that the order of a returned list doesn't matter.

### 6.2 Contest scoring

These apply to both formats:

- Only **Submit** counts. Submissions after the first accepted one on a question are ignored.
- Time is when the server received the submission, not when judging finished.
- Exact ties share a rank, and the next rank is skipped (1, 1, 3).
- A late registrant's clock still starts at the contest start.

**Points and time.** Each question has points set by the organizer. Rank is by most points, then by the earliest time of the last accepted submission that added points. Wrong attempts don't matter.

**Solved and penalty.** Every question is worth one. Rank is by most solved, then lowest penalty. For each solved question, the penalty is the whole minutes from the start to the accepted submission, plus 20 for each earlier wrong attempt. Unsolved questions add nothing.

**Example.** The contest starts at 18:00. A is worth 100 points and B 200.

| Contestant | A | B | Points and time | Solved and penalty |
| --- | --- | --- | --- | --- |
| Priya | Accepted 18:15 | Accepted 19:00 | 300 points, 60:00 → 2nd | 15 + 60 = 75 → 1st |
| Ravi | Wrong 18:12, accepted 18:20 | Accepted 18:50 | 300 points, 50:00 → 1st | 20 + 20 + 50 = 90 → 2nd |

The same submissions give different winners, so the format is shown on the contest page before registration.

### 6.3 Test scoring

| Test | Coding question | MCQ |
| --- | --- | --- |
| Mock test | Easy 10, Medium 20, Hard 30 | 2 |
| Hiring test | Points set by the company | Points set by the company |

A coding question earns all its points when accepted, otherwise none. An MCQ earns all its points when exactly the right options are chosen, otherwise none. There are no negative marks.

### 6.4 Ratings and stars

A user is unrated until their first weekly contest. They count as a participant if they **Submit** at least once.

When standings are final, an admin applies ratings. For each participant, with `N` participants:

```
expected = sum over every other participant j of 1 / (1 + 10^((rating_j - rating) / 400))
actual   = number of participants ranked below + 0.5 × number tied
change   = round(K × (actual - expected) / (N - 1))
```

- A first-time participant starts at 1200.
- `K` is 120 for a user's first five rated contests and 60 after that.
- Every change uses ratings from before the contest. With fewer than two participants, nothing changes.

Example: three newcomers finishing 1st, 2nd and 3rd get +60, 0 and −60.

| Stars | Rating |
| --- | --- |
| 1 | Below 1300 |
| 2 | 1300–1449 |
| 3 | 1450–1599 |
| 4 | 1600–1799 |
| 5 | 1800–1999 |
| 6 | 2000–2249 |
| 7 | 2250 and above |

Global rank is by rating among rated users. Equal ratings share a rank. If a rejudge changes a rated contest, that contest and every later one are recalculated in order.

### 6.5 Limits and publishing checks

**A contest** has at least 1 coding question. **A hiring test** has at least 1 MCQ or coding question. Both have at most 50 questions. Before publishing:

- every coding question has a statement, at least 1 sample, at least 1 hidden test and an accepted reference solution for its current tests and limits;
- every MCQ has 2 to 6 options, at least 1 correct option and a statement;
- a contest starts in the future and lasts between 15 minutes and 7 days;
- a hiring test lasts between 10 minutes and 4 hours and is open for at most 30 days.

| Item | Limit |
| --- | --- |
| Source code | 64 KB |
| Time limit | 500–10,000 ms, default 2,000 ms |
| Memory limit | 64–512 MB, default 256 MB |
| Tests per question | 100, each up to 1 MB |
| Samples | Up to 4 KB each |
| Test ZIP | 20 MB compressed, 50 MB uncompressed |
| Run | 20 per minute per user |
| Submit | 6 per minute per user |
| Mock test | 15–180 minutes; up to 3 coding and 30 MCQ; at least 1 question |
| Chat message | 1,000 characters, 10 per minute |

### 6.6 Free allowance and pricing

| | Contest account | Company account |
| --- | --- | --- |
| Free events, in total | 3 contests | 3 hiring tests |
| Questions per free event | 3 | 3, MCQ and coding together |
| People per free event | 30 registered | 30 invited |

- Payment is per event. There is no monthly plan in release 1.
- The allowance is given once per organization and doesn't reset, even if the account changes owner or is closed.
- Publishing uses one free event. Cancelling before the start, or before any candidate begins, gives it back.
- An event over the question or people limit still uses a free event if one is left. Only the extra is charged.
- Once the free events are used, each event has a base fee that includes 3 questions and 30 people.

```
price = base fee (only if no free event is left)
      + questions over 3 × price per extra question
      + people over 30 × price per extra person
```

Prices are in rupees and set by an admin. Buying more places later costs only the difference, at the prices that applied when the event was first published.

### 6.7 Streaks

- A day counts when the user solves a global question they had never solved before. Solving it in a mock test counts.
- Days follow the user's time zone, India by default. Changing it affects future days only.
- The current streak stays alive until the end of the day after the last counted day.

### 6.8 One account per organization

**Who counts as the same organization**

- The email's main domain identifies the organization. `hr@acme.in` and `priya@tech.acme.in` are both `acme.in`.
- Each domain can have one contest account and one company account.
- A company account needs a work email. Gmail, Outlook and other public providers are refused.
- A contest account can use a public email if the club has no domain. An admin checks the club's name and details for duplicates, and approves it before it can publish.
- A refused person is told the organization is already registered and to ask the owner for access. The owner's email isn't shown.
- A closed account keeps its domain, so closing and registering again doesn't give a new free allowance.

**Transferring ownership**

1. The owner starts the transfer while signed in, and enters the new owner's email. It must be on the same domain. For an account without a domain, any verified email can be used.
2. A confirmation link goes to the registered owner's email. Nothing happens until it's confirmed.
3. The new owner signs in with that email and accepts.
4. A platform admin reviews and approves or rejects it.
5. On approval, events, payments, team and the remaining free allowance move to the new owner. The old owner loses access at once.

Steps 2 and 3 expire after 7 days. The owner can cancel before approval.

If the owner has left or lost their email, the organization contacts support with proof. An admin can start the transfer, but it waits 7 days, and the registered email is told and can object.

## 7. Quality targets

| ID | Area | Target |
| --- | --- | --- |
| NFR-1 | Accepting a submission | p95 under 300 ms |
| NFR-2 | Time to verdict with 30 active people on one judge slot | p95 under 15 s |
| NFR-3 | Leaderboard with 500 people and 10 questions | p95 under 500 ms |
| NFR-4 | Judge restart during an event | No lost submissions |
| NFR-5 | Availability during scheduled events | 99.5% |
| NFR-6 | Accessibility | WCAG 2.2 AA |
| NFR-7 | Browsers | Latest two versions of Chrome, Edge, Firefox and Safari |
| NFR-8 | Data recovery | Lose at most 15 minutes of data; restore within 4 hours |

NFR-2 is an estimate for a small free server. The load test in [testing.md](testing.md) must confirm it. It also sets the largest event that can be sold.

## 8. Success measures

| Measure | Target, first three months |
| --- | --- |
| New users who solve a question on day one | 40% |
| Users active again in week two | 20% |
| Events finished without support | 90% |
| Accounts that pay after using their free events | 10% |
| Submissions ending in `JUDGE_ERROR` | Under 0.5% |
| Confirmed leaks of hidden tests | 0 |

## 9. Open questions

The default applies until you decide. None of these blocks the first four build phases.

| ID | Question | Default in these docs |
| --- | --- | --- |
| OPEN-1 | Product name and domain | CodePlatform |
| OPEN-2 | Can two clubs from one college each have a contest account? | No, because they share an email domain. An admin can allow an exception. |
| OPEN-3 | Actual prices | Unset, so paid events are off |
| OPEN-4 | Refunds when a paid event is cancelled | An admin decides each case |
| OPEN-5 | Can participants chat while a contest is running? | No, announcements only, to prevent shared answers |
| OPEN-6 | How long candidate results are kept | 180 days |
| OPEN-7 | Tax, terms and privacy policy | Needs professional advice before taking payments |
| OPEN-8 | Can a company give a candidate extra time, for example for a disability? | Not included. Recommended for phase 7, as an "extra minutes" field on the invite. |
