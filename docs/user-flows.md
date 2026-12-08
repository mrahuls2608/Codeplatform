# User Flows: CodePlatform

Last updated: 2026-12-08. Requirement IDs and rules are in [prd.md](prd.md). Screens are in [ui-guidelines.md](ui-guidelines.md).

## 1. The whole product

```mermaid
flowchart LR
    V[Visitor] --> U[Personal account]
    U --> P[Global questions]
    U --> M[Mock tests]
    U --> C[Contests]
    P --> S[Streak]
    C --> W[Weekly contests only]
    W --> R[Rating, stars, rank]
    U --> Q[Propose a question] --> V2[Reviewer] --> P
    U --> CA[Contest account] --> C
    U --> CO[Company account] --> H[Hiring tests]
    CA --> B[Free allowance, then pay per event]
    CO --> B
```

## 2. Solve a global question

**Covers:** PRAC-1 to PRAC-4, JUDGE-1 to JUDGE-8, STREAK-1

1. Ravi opens **Questions** and filters for Easy, Arrays, Unsolved.
2. He opens "Two Sum Closest". The statement is on the left, and an editor with a starter function is on the right.
3. He picks Python, fills in the function and selects **Run**. Each sample shows his returned value next to the expected one.
4. He selects **Submit** and sees "Queued", "Running test 5 of 12", then "Wrong answer on test 7". The hidden test's data isn't shown.
5. He reveals the first hint, fixes the code and submits again. It's accepted.
6. The question is marked solved and his streak goes from 4 to 5 days.

| If this happens | The platform does this |
| --- | --- |
| A guest selects **Run** | Asks them to sign in, then brings them back with their code |
| He double-clicks **Submit** | Creates one submission |
| He closes the tab while waiting | Judging continues; the result is in his submissions |
| The judge fails three times | Shows "Something went wrong on our side. This doesn't count against you." |
| He solves the same question again | Saves the submission; solved count and streak don't change |

## 3. Take a mock test

**Covers:** MOCK-1 to MOCK-5

1. Ravi opens **Mock tests** and chooses 60 minutes, 2 coding questions, 10 MCQs, Medium, and Arrays and SQL.
2. The page confirms enough questions match. If not, it says how many are available and lets him change the choice.
3. He starts. The timer runs on the server's clock, and he can move between questions freely. Hints, solutions and chat are off.
4. MCQ answers save when chosen. Coding works as in section 2.
5. He selects **Finish test**, sees how many are unanswered, and confirms. If time runs out first, the test ends by itself with everything saved.
6. The report shows his score, time and attempts per question, and MCQ explanations. He adds a note: "Slow on sliding window."

Closing the browser doesn't stop the timer. He can return and continue until time runs out.

## 4. Register a contest or company account

**Covers:** ACC-1 to ACC-5, AUTH-4

```mermaid
flowchart TD
    A[Choose Contest or Company] --> B{Email verified?}
    B -- No --> B1[Verify email] --> C
    B -- Yes --> C{Public email such as Gmail?}
    C -- No --> D{Domain already registered for this type?}
    D -- Yes --> X[Refused: ask the owner for access]
    D -- No --> E[Account created]
    C -- Yes, company --> Y[Refused: use a work email]
    C -- Yes, contest --> F[Waits for admin approval] --> E
```

1. Anita signs in with her college email and selects **Create contest account** from the account switcher.
2. She enters the club's name, college and website.
3. No one from her college has registered, so the account opens with 3 free contests.
4. She can now switch between **Personal** and **Contest** at the top of any page.

If Anita's personal login uses Gmail, she adds her college email in settings and verifies it first. She still has one login.

A company owner can then invite teammates from the same company as Recruiters or Viewers. Teammates don't register the company again.

## 5. Transfer ownership

**Covers:** ACC-6

```mermaid
sequenceDiagram
    participant O as Current owner
    participant P as Platform
    participant N as New owner
    participant A as Platform admin
    O->>P: Start transfer to new email
    P->>O: Link to the registered owner email
    O->>P: Confirm
    P->>N: Invitation
    N->>P: Sign in and accept
    P->>A: Request for approval
    A->>P: Approve
    P->>O: Access removed
    P->>N: You are now the owner
```

If any step is refused or expires, the current owner keeps the account and both people are told.

## 6. Run a club contest

**Covers:** CON-1 to CON-11, BILL-1 to BILL-3, CHAT-2, CHAT-3

1. In her contest account, Anita creates "Friday Code Sprint", 18:00 to 20:00, and picks **Solved and penalty**.
2. She writes three questions. For each, she defines the function, adds samples, imports hidden tests from a ZIP and submits a reference solution, which must be accepted.
3. The publish checklist shows every check passing, 3 of 3 free questions and 30 places. She publishes, using one of her 3 free contests, and shares the link.
4. Students register. The page shows the time, format and number of questions, but no question titles.
5. The 31st student sees "This contest is full". Anita gets an email, buys 20 more places and registration opens again.
6. At 18:00 the questions open for everyone. The common chat room accepts only Anita's announcements until the end.
7. The leaderboard refreshes every 10 seconds.
8. At 20:00 submissions close. The table says "Provisional: 4 submissions left", then "Final". The chat room opens.
9. Anita downloads the CSV. Nobody's rating changes.

| If this happens | The platform does this |
| --- | --- |
| The venue loses power for 10 minutes | Anita moves the end to 20:10 and every countdown updates |
| She finds a wrong test during the contest | She asks an admin, who corrects it and rejudges. Original times are kept. |
| She cancels before 18:00 | Registered users are emailed and her free contest is returned |

## 7. Weekly contest and ratings

**Covers:** RANK-1 to RANK-4

1. An admin creates the weekly contest. It has no size limit or charge, and carries a **Rated** label.
2. It runs like any contest.
3. When standings are final, the admin checks them and selects **Apply ratings**.
4. Each participant sees the change: "1240 → 1296, 1 star". Profiles and the global ranking update.
5. The admin publishes the questions to the global list.

Someone who registers but never submits isn't rated.

## 8. Run a hiring test

**Covers:** HIRE-1 to HIRE-7, BILL-1 to BILL-3

**The company**

1. Meera, a recruiter, creates "Backend Intern", 60 minutes, open Monday to Friday.
2. She adds 2 MCQs and 1 coding question. If she picks a published global question, a note says candidates may have seen it.
3. She uploads 30 candidate emails and publishes. Each candidate gets a private link.

**The candidate**

4. Karan opens his link and signs in with the invited email.
5. The start page explains the length, the rules, and that tab switches and pastes are recorded and shared with the company. He must agree to continue.
6. He takes the test. If he loses connection, he can return, but the timer keeps running.
7. He finishes and sees "Your answers were sent to Acme". He doesn't see a score.

**The result**

8. Meera sees a ranked list. Karan's report has his score, code, answers, time per question, 2 tab switches and 1 paste.
9. The report says these signals aren't proof of cheating. The company decides what to do.

| If this happens | The platform does this |
| --- | --- |
| Someone else opens Karan's link | Refuses it, because the email doesn't match |
| He starts 10 minutes before the test closes | He still gets 60 minutes |
| Meera invites a 31st person | Offers to buy more places or remove an unused invite |

## 9. Pay for an event

**Covers:** BILL-2 to BILL-5

1. The publish page shows the price line by line, for example "2 extra questions" and "20 extra places".
2. The owner selects **Pay and publish** and pays through Razorpay.
3. The page shows "Confirming payment". The event is published when the payment provider confirms it to the server, not when the browser returns.
4. A receipt appears under **Billing**.

If payment fails, the event stays a draft and can be tried again. If the event can't be published after payment, for example because its start time has passed, the payment stays as credit for that event.

## 10. Chat

**Covers:** CHAT-1 to CHAT-4

- **Question chat:** a verified user opens the **Chat** tab on a global question. A note warns that messages may give away the answer.
- **Contest chat:** a registered participant opens **Chat** on the contest page. It's one room for the whole contest.
- **During a test:** if a user is being tested on a question, its chat, hints and solution are closed to them.
- **Report:** a message can be reported with a reason. An admin can dismiss the report, delete the message or mute the user.

## 11. Propose a question

**Covers:** REQ-1 to REQ-3

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Submitted: passes the checks
    Submitted --> Published: reviewer approves
    Submitted --> ChangesRequested: reviewer asks for changes
    ChangesRequested --> Submitted: author resubmits
    Submitted --> Rejected: reviewer rejects
    Published --> [*]
    Rejected --> [*]
```

The author confirms the question is their own work, or openly licensed with a source. They are credited when it's published.

## 12. Admin tasks

| Task | Covers |
| --- | --- |
| Approve contest accounts without a domain, and ownership transfers | ACC-5, ACC-6 |
| Create, publish and archive questions | ADMIN-1 |
| Change roles, ban users, suspend accounts | ADMIN-2 |
| Correct a test and rejudge | ADMIN-3 |
| Check the judge and queue | ADMIN-4 |
| Set prices | BILL-4 |
| Handle reported messages | CHAT-4 |
| Read the audit log | ADMIN-5 |

## 13. Sign-in tasks

| Task | Steps | Covers |
| --- | --- | --- |
| Register by email | Form → signed in → verification email → back to the same page | AUTH-1 |
| Use Google or GitHub | Provider → choose a username the first time → back to the same page | AUTH-2 |
| Sign in or out | Email and password, or provider. Signing out ends the session. | AUTH-3 |
| Reset password | Enter email → same message for every address → link → new password → all devices signed out | AUTH-5 |
| Delete account | Transfer or close owned accounts → confirm identity → removed | AUTH-6 |
| View a profile | Open a username from a leaderboard or ranking | PROF-1 |
