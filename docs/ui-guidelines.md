# UI Guidelines: CodePlatform

Last updated: 2026-12-08. How screens are laid out, worded and behave. Values are in [design-system.md](design-system.md) and parts in [components.md](components.md).

## 1. Principles

1. **The task gets the space.** On a coding screen, the statement and editor come first. Everything else is small or behind a tab.
2. **Say what happened and what to do.** "Wrong answer on test 7" is more useful than "Failed".
3. **Never lose work.** Code and answers survive reloads, sign-in, errors and lost connections.
4. **Be clear about time and money.** Show the time zone, the deadline and the full price before someone commits.
5. **Be calm under pressure.** People are being timed. No surprise pop-ups, sounds or moving layouts.

## 2. Navigation

**Top bar, personal account:** Questions · Mock tests · Contests · Rankings · streak · account menu

The account menu has the switcher:

```text
Personal      ravi
Contest       VIIT Coding Club
Company       Acme
─────────────
Settings
Sign out
```

Signed out, the right of the top bar has **Sign in** and **Sign up**. Both bring the person back to the page they were on (`?returnTo=`, site paths only).

In a contest or company account, the top bar shows that account's name and its own menu. This makes it clear which account is being used.

| Account | Menu |
| --- | --- |
| Contest | Contests · Questions · Billing · Account |
| Company | Hiring tests · Questions · Team · Billing · Account |
| Reviewer | Adds **Review** to the personal menu |
| Admin | A separate **Admin** area with a side menu |

On phones, personal navigation is a bottom bar with Questions, Mock tests, Contests and Profile. Rankings is inside Contests.

During a mock, contest or hiring question, the top bar is replaced by the test bar: title, question list, timer and finish or leave.

## 3. Main screens

### Question list (Site)

```text
Questions
[ Search titles            ]  Difficulty ▾  Topic ▾  Solved ▾
──────────────────────────────────────────────────────────────
✓  Two Sum Closest          Easy     Arrays, Two pointers
   Merge Busy Hours         Medium   Intervals
```

It's one table with no cards. Filters are in the URL. The whole row can be selected. On phones, topics move below the title.

### Coding screen (Code)

```text
┌ Two Sum Closest ───────────┬ Python ▾        Reset   Aa ┐
│ Question  Hints  Solution  │                            │
│ Submissions  Chat          │  def twoSumClosest(...):   │
│                            │                            │
│ Statement                  │                            │
│ Example 1                  ├────────────────────────────┤
│ Limits                     │ Result                     │
│                            │ Sample 1 ✓   Sample 2 ✕    │
│                            ├────────────────────────────┤
│                            │              Run   Submit  │
└────────────────────────────┴────────────────────────────┘
```

- The divider can be moved by mouse and keyboard, and its position is remembered.
- In a test, Hints, Solution and Chat aren't there.
- `Ctrl/⌘ + '` runs and `Ctrl/⌘ + Enter` submits. Both are shown in button tooltips.
- On phones, Question, Code and Result are tabs with Run and Submit fixed at the bottom. It works, but a computer is suggested before a timed test.

### Mock test setup and report (Site)

Setup is one short form: length, coding questions, MCQs, difficulty and topics. A line below updates: "42 questions match. Good to start."

The report starts with the score and time, then a table of questions. Selecting a row opens the code or the MCQ explanation. Notes are at the bottom.

### MCQ in a test (Code)

The question is above its options, with a large row for each option. One correct answer uses radio buttons. Several use checkboxes with the words "Choose all that apply". "Saved" appears after each change.

### Contest page (Arena)

```text
████████████████████████████████████████████████
  Friday Code Sprint
  Starts in 02:14:09              [ Register ]
  Fri 11 Dec, 18:00–20:00 IST · 24 of 30 places
████████████████████████████████████████████████
 Overview   Questions   Leaderboard   Chat

 About this contest
 How scoring works: Solved and penalty
```

- Weekly contests have a "Rated" badge. Club contests say "Doesn't change your rating".
- The scoring format has a two-line explanation and an example.

### Leaderboard (Arena)

Columns are rank, name, score, penalty or time, then one per question. Each question cell has a time and the number of wrong attempts, such as "20 min, 1 wrong". The user's own row is highlighted and has a **Go to my row** link. On phones, rank, name and score stay visible, and selecting a row shows the questions.

### Publish page for contests and hiring tests (Site)

Two parts: a checklist with links to fix each gap, and a summary of questions, places, free events left and price. The button says exactly what will happen: **Publish free contest (1 of 3)** or **Pay ₹… and publish**.

### Hiring test start (Site)

Company name, length, number of questions, open period, what is recorded, who sees it and for how long. Then one checkbox to agree and **Start test**. It says clearly that the timer can't be paused.

### Candidate report (Site)

The score comes first, then questions with code or answers, then activity. Activity has the note "These signals aren't proof of cheating" beside it.

## 4. States every screen needs

| State | Do this |
| --- | --- |
| Loading | Keep the layout and show plain placeholder blocks after 300 ms |
| Empty | Say what will be here and offer one next step |
| No matches | Say so and offer **Clear filters** |
| Error | Say what failed, keep what was typed, offer **Try again** |
| Offline | A bar: "You're offline. Your code is saved in this browser." |
| No access | Say what's needed, such as registering or verifying an email |
| Judging takes over 30 s | "Still in the queue. You can leave; the result will be in your submissions." |

Don't show a made-up number, such as a rating for an unrated user. Say "Unrated".

## 5. Forms

- Labels are above fields and always visible. Mark optional fields, not required ones.
- Check a field when the person leaves it, and everything when they submit. Move focus to the first error.
- Put the error under its field and say how to fix it.
- Save drafts of questions and events automatically, and show "Saved" with the time.
- Keep the submit button active. Disabled buttons don't explain themselves.

## 6. Confirming

| Action | Pattern |
| --- | --- |
| Can be undone, such as removing a draft test | Do it and offer **Undo** |
| Can't be undone, such as deleting a question | Dialog that names the item |
| Affects many people, such as cancelling a contest | Dialog with the number affected |
| Transfer or close an account | Dialog where they type the account's name |
| Finishing a test | Dialog with the number of unanswered questions |

Button labels name the action: **Cancel contest** and **Keep contest**, not "Yes" and "No".

## 7. Words

| Use | Avoid |
| --- | --- |
| Question | Problem, challenge, task |
| Run, Submit | Test, Execute |
| Mock test | Mock interview |
| Contest account, Company account | Workspace, organization type |
| Places | Seats, slots, capacity |
| Wrong answer on test 7 | WA #7 |

**Verdict messages**

| Verdict | Message |
| --- | --- |
| `ACCEPTED` | Accepted. All 12 tests passed. |
| `WRONG_ANSWER` | Wrong answer on test 7. |
| `TIME_LIMIT` | Too slow on test 9. The limit is 2 seconds. |
| `MEMORY_LIMIT` | Used too much memory on test 9. The limit is 256 MB. |
| `OUTPUT_LIMIT` | Printed too much on test 3. Remove debug output. |
| `RUNTIME_ERROR` | Your code crashed on test 4. |
| `COMPILE_ERROR` | Your code didn't compile. See the message below. |
| `JUDGE_ERROR` | Something went wrong on our side. This doesn't count against you. |

**Other messages**

| Situation | Message |
| --- | --- |
| Organization already registered | acme.in already has a company account. Ask its owner to add you. |
| Gmail used for a company | Use your work email to register a company. |
| Contest full | This contest is full. The organizer may add places. |
| Chat closed | Chat opens again when the contest ends. |
| Free events used | You've used your 3 free contests. This one costs ₹… |

Write to the person as "you". Don't blame, joke about failure or use exclamation marks for errors.

## 8. Numbers, dates and money

- Show times in the user's zone and name it: "Fri 11 Dec, 18:00 IST".
- Countdown: `02:14:09`. Over a day: "3 days 4 hours".
- The timer changes color and adds the words "5 minutes left" at 5 minutes. It's announced once to screen readers at 10, 5 and 1 minutes.
- Money in Indian format with the total and any tax on its own line: ₹1,499.

## 9. Accessibility

The target is WCAG 2.2 AA.

- Everything works with a keyboard. In the editor, `Esc` then `Tab` leaves it, and a visible hint says so.
- Status uses text or an icon as well as color.
- Verdicts are announced politely. Countdowns and leaderboard refreshes aren't announced.
- The page works at 400% zoom. Only code, wide tables and math may scroll sideways, inside their own area.
- After a dialog closes, focus returns to what opened it.
- Dragging always has another way, such as **Move up** and **Move down**.
- Some candidates need extra time because of a disability. Whether release 1 supports this is OPEN-8 in the [PRD](prd.md#9-open-questions).

## 10. Check before finishing a screen

- [ ] Phone, tablet and desktop
- [ ] Light and dark, or Code style
- [ ] Keyboard only
- [ ] Loading, empty, error and no access
- [ ] Long names, large numbers and no data
- [ ] Words match section 7
