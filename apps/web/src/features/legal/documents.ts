/**
 * The site's policies and guides, as Markdown. `{{support}}` becomes the
 * support address. Policies are drafts until reviewed (OPEN-7 in docs/prd.md).
 */
export const updated = '12 December 2026';

export const terms = `
These terms cover your use of CodePlatform: practice questions, mock tests,
contests, hiring tests and chat. By creating an account you agree to them.

## Your account

- You need to be at least 16, or have a parent's or guardian's permission.
- Keep your password to yourself. You are responsible for what happens under
  your account.
- One person, one account. Accounts made to get around a ban or to gain an
  advantage in rated contests are closed.

## Fair play

- In contests and hiring tests, the work you send must be your own. Don't
  share questions or solutions while an event is running.
- Don't try to break, overload or get around the code runner, the sandbox or
  anyone else's account. Report weaknesses to {{support}} instead; we
  welcome that.
- Organizers and admins can remove results, mute chat and ban accounts that
  break these rules. Bans and mutes are recorded with a reason.

## What you post

- You keep the rights to code you write. You let us store, run and show it
  as the feature needs: for example, showing your accepted code to you, or a
  candidate's code to the company that invited them.
- Chat messages, question proposals and reports must not be abusive,
  illegal or spam.

## Contest and company accounts

- The owner is responsible for the account, its team and its events, and
  for having a fair reason to invite candidates.
- Each account gets some events free. Paid events cost what the quote showed
  before payment. See the [refund policy](/refunds).
- Companies must use hiring results lawfully and only for the role the test
  was for.

## Availability

We work hard to keep the site running, especially during scheduled events,
but we can't promise it will never be down. If a fault on our side ruins a
paid event, write to {{support}}.

## Ending

You can delete your account in Settings at any time. We may close accounts
that break these terms. Sections that by their nature should last, such as
payments already made, continue after that.

## Changes

If these terms change in a way that matters, we'll say so on the site before
the change applies.

Questions: {{support}}.
`;

export const privacy = `
This policy says what CodePlatform keeps about you, why, and for how long.

## What we keep

| What | Why |
| --- | --- |
| Username, email address and a hash of your password | To sign you in and contact you about your account |
| Google or GitHub account number, if you sign in with one | To recognise you next time |
| Sessions and your IP address in short-lived limits | To keep you signed in and to slow down password guessing and spam |
| Code you send, results, ratings and streaks | To judge your work and show your progress |
| Chat messages and reports | To run the chat and handle abuse |
| In hiring tests: answers, code, time taken, and tab switches and pastes | So the company that invited you can review the attempt |
| Payments: amount, what was bought, and Razorpay's payment number | Receipts, refunds and the law. We never see card or bank details. |
| Admin actions, with the reason | So every ban, refund or change can be checked later |

We don't sell your data and we don't use advertising trackers.

## Who else handles it

- **Razorpay** takes payments.
- **Google** sends our email, and **Google** or **GitHub** sign you in if you
  choose that.
- Our servers and backups run on cloud hosting.
- Code from practice and mock tests may be run by a hosted code runner when
  our own is down. Contest and hiring code never leaves our servers.

## How long we keep it

| Data | Kept for |
| --- | --- |
| **Run** results (not submissions) | 30 days |
| Hiring attempts, code, signals and invites | 180 days after the test closes, or less if the company deletes them |
| Sessions, email links and limits | Until they expire |
| Deleted chat messages | The text is removed after 30 days |
| Payments and the admin log | As long as the law requires |

## Your choices

- **See and change** your details in Settings.
- **Delete your account** in Settings. We remove your emails, password,
  sign-in links, sessions and code, and hide your chat messages. Contest
  results stay under an anonymous name so leaderboards stay correct.
- **Candidates** can ask the company that invited them to delete their
  attempt sooner.
- For anything else, write to {{support}}.

## Cookies

We use one cookie to keep you signed in and a short-lived one while you sign
in with Google or GitHub. Your theme choice is kept in your browser. There
are no tracking cookies.
`;

export const refunds = `
This policy covers payments by contest and company accounts. Practice, mock
tests and weekly contests are free.

## Before you pay

You see the full price, line by line, before paying. Nothing is charged until
you finish Razorpay's checkout. If you close it, nothing is charged.

## When you get a refund

- **We cancel or can't run the event** because of a fault on our side: a
  full refund.
- **You're charged but the event didn't update**, for example because it
  changed while you were paying: we refund it automatically within a few
  days, or you can ask {{support}}.
- **You paid twice** for the same thing: we refund the second payment.
- **You cancel** a paid event before it starts: an admin decides each case,
  usually a full refund if no one has registered or started.

After an event has started, payments are not refunded except for a fault on
our side.

## How refunds are paid

Refunds go back to the card, UPI or bank account you paid with, through
Razorpay. Banks usually take 5 to 7 working days. Your receipt shows the
refund once it is made.

## Asking for one

Write to {{support}} with the receipt number (it starts with **CP-**) and the
reason. We answer within 3 working days.
`;

export const contestGuide = `
A contest account lets a club, college or community run its own contests with
a live leaderboard.

## 1. Open the account

Open the account menu, choose **New contest or company account**, pick
**Contest**, and give the name and an email address the organization reads. An admin checks the
account before your first event can be published.

## 2. Add questions

Under **Questions** in your account, write your own coding and
multiple-choice questions. Each coding question needs a statement, starter
code and tests; the checklist shows what's missing. Your questions stay
private to your account.

## 3. Create a contest

In the **Contests** section of your account, give a title and times and choose
**Start a contest**. In the draft, set:

- the title and description,
- start and end times (15 minutes to 7 days),
- the number of places,
- **Points** (most points wins) or **Penalty** (solved count, then time plus
  20 minutes for each wrong try) scoring,
- the questions and their points.

## 4. Publish

The checklist on the right must be all green. Your first events are free;
after that the price shows before you pay. Publishing makes the contest page
public and opens registration.

## 5. During the contest

- Questions, tests, scoring and the start time lock when the contest starts,
  so everyone gets the same rules.
- The leaderboard updates live.
- You can **extend** the end time if something goes wrong; it can only move
  later.
- If you run out of places, buy more under **Places**.
- Use the contest chat room to answer questions; you can delete messages in
  your own room.

## 6. After the contest

Download the results as CSV. If something was wrong, you can cancel before
the start, which gives back the free event or lets you ask for a refund.

Need help? {{support}}.
`;

export const hiringGuide = `
A company account lets you send private coding tests to candidates and
compare the results.

## 1. Open the account and your team

Open the account menu, choose **New contest or company account**, pick
**Company**, and use your company email address. Then invite your team under **Team**:

| Role | Can |
| --- | --- |
| Owner | Everything, including payments and the team |
| Recruiter | Create tests, invite candidates, read reports |
| Viewer | Read reports |

## 2. Build a test

In the **Hiring tests** section of your account, give a title and the
dates it opens and closes, and choose **Start a hiring test**. Then pick a time limit (10 minutes to 4
hours), and the questions; a test is open for up to 30 days. You can mix
your own questions with CodePlatform's; the page warns you that public ones
may have known answers.

## 3. Invite candidates

Paste email addresses or upload a CSV. The list is checked before anything is
sent. Each candidate gets a private link that only works for their address.

## 4. What candidates see

Before starting, they read what is recorded (answers, code, time, tab
switches and pastes) and agree. They get one timed attempt and don't see
their score.

## 5. Read the results

The **Candidates** list ranks finished attempts. Open one to see each answer,
the code, the time taken and the recorded signals. Signals are hints, not
proof: a tab switch may just be a notification. Download everything as CSV.

## 6. Delete data

Candidate data is deleted automatically 180 days after the test closes. You
can delete an attempt sooner, for example when a candidate asks.

Need help? {{support}}.
`;
