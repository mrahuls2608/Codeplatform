# Components: CodePlatform

Last updated: 2026-12-08. The planned component library. Generic parts are in `apps/web/src/ui`. Parts that know about the product are in `apps/web/src/features`. Values come from [design-system.md](design-system.md).

## 1. Rules

1. Use a component from here before making a new one.
2. `src/ui` components don't fetch data or know about contests or users.
3. Components use tokens, so they work in all three styles without extra props.
4. Radix provides behavior for dialogs, menus, tabs, selects and tooltips. We provide the look.
5. Native elements come first: a link goes somewhere, a button does something.
6. Every component has a test for keyboard use and an example page with all its states.

## 2. Shared components

### Button

| Prop | Values | Default |
| --- | --- | --- |
| `variant` | `primary`, `secondary`, `quiet`, `danger` | `secondary` |
| `size` | `md`, `sm` | `md` |
| `loading` | boolean | `false` |
| `icon` | Lucide icon | — |

- One `primary` button per area of the screen.
- While loading, it keeps its width and label, adds a spinner, ignores clicks and sets `aria-busy`.
- `danger` is for the final step of something harmful, not for opening its dialog.

### Form parts

| Component | Use | Notes |
| --- | --- | --- |
| `Field` | Label, hint and error around a control | Connects them with `aria-describedby` |
| `TextInput`, `TextArea` | Text | `TextArea` can show a character count |
| `NumberInput` | Places, points, limits | Shows its unit; scrolling doesn't change it |
| `Select` | One of 5 to 15 choices | Use radio buttons for fewer |
| `TagInput` | Topics | Choose from a list; works by keyboard |
| `RadioGroup`, `CheckboxGroup` | MCQ options, scoring format | The whole row can be selected |
| `DateTimeInput` | Event times | Always shows the time zone |
| `FileInput` | ZIP and CSV | Drag or browse; shows limits |

### Display

| Component | Use | Notes |
| --- | --- | --- |
| `Badge` | Status, difficulty | `tone`: success, warning, danger, info, neutral. Always has text. |
| `Notice` | A message inside a page | `tone`, title, text, one action |
| `DataTable` | Lists | Real table; sort buttons in headers; chosen columns on phones |
| `Stat` | Rating, streak, score | Label and number; no decoration |
| `EmptyState` | Nothing here | One sentence and one action |
| `Placeholder` | Loading | Same size as the content; hidden from screen readers |
| `Markdown` | Statements, descriptions, solutions | Math and code; HTML off |
| `CodeBlock` | Code to read | Copy button; scrolls inside |

### Overlays and navigation

| Component | Use | Notes |
| --- | --- | --- |
| `Dialog` | Confirm or a short form | Focus moves in and returns; full screen on phones |
| `Menu` | Account switcher, row actions | Never the only way to reach a main action |
| `Tooltip` | Shortcut or icon name | Never holds needed information |
| `Toast` | Short confirmation, **Undo** | Not for errors that need action |
| `Tabs` | Parts of one page | Links if each tab has its own URL |
| `Pagination` | Long lists | **Load more**, with the number shown |
| `SplitPane` | Coding screen | Divider moves with arrow keys |

## 3. Product components

### AccountSwitcher

Lists Personal, Contest and Company. Accounts the user doesn't have show **Create contest account** or **Register company**. The current one has a check mark. States: one account, several, waiting for approval, suspended.

### QuestionView

Shows the title, difficulty, topics, statement, samples and limits. `mode` is `practice` or `test`; `test` leaves out hints, solution and chat, and the API refuses them too.

### CodeEditor

| Prop | Meaning |
| --- | --- |
| `language`, `onLanguageChange` | One of six languages |
| `value`, `onChange` | Code |
| `starterCode` | Used by **Reset**, after asking |
| `storageKey` | User, question, attempt and language |
| `readOnly` | For history and reports |

It's built on CodeMirror and loaded only on coding screens. `Tab` indents, and `Esc` then `Tab` leaves. Code saves in the browser 500 ms after typing stops. Pastes are reported only in hiring tests.

### RunBar

**Run** and **Submit**. One request at a time. It creates the idempotency key on click and reuses it for retries. After a rate limit, it counts down to when it can be used again.

### SubmissionResult

| State | Shows |
| --- | --- |
| Queued | "In the queue" |
| Running | "Running test 5 of 12" |
| Done, Run | A tab per sample: arguments, expected, returned, printed |
| Done, Submit | Verdict message, tests passed, time and memory |
| Compile error | Compiler output in a `CodeBlock` |
| Judge error | Apology and **Submit again** |

The verdict is in an `aria-live="polite"` area. Hidden tests show only a number and verdict.

### VerdictBadge, DifficultyBadge, PhaseBadge

Small wrappers that choose a `Badge` tone and label from a value. No other code turns these values into colors.

| Component | Tones |
| --- | --- |
| `VerdictBadge` | Accepted: success. Queued and running: warning. Judge error: neutral. The rest: danger. |
| `DifficultyBadge` | Easy: success. Medium: warning. Hard: danger. |
| `PhaseBadge` | Upcoming: info. Running: success. Ended and cancelled: neutral. |

### Countdown and TestTimer

Both use the server's time difference and take an end time. `Countdown` is for contest pages. `TestTimer` is in the test bar, adds words at 5 minutes, announces at 10, 5 and 1 minutes, and calls `onEnd` once.

### TestBar and QuestionNavigator

The bar at the top of a test. The navigator lists questions with their state: not opened, saved, accepted, or not accepted yet. State uses an icon and text as well as color.

### McqQuestion

| Prop | Meaning |
| --- | --- |
| `multiple` | Checkboxes instead of radio buttons |
| `chosen`, `onChange` | Selected options |
| `saveState` | Saving, saved or failed, with a retry |
| `review` | Shows correct options and explanation, for mock reports and authors only |

### Leaderboard

Takes ranked rows; it never calculates ranks. `scoring` chooses the columns. It shows Provisional or Final, the user's row and changed rows. States: not started, no submissions yet, running, provisional, final.

### RatingSummary and RatingChart

Rating, stars and rank, or "Unrated". The chart is a line of rating after each weekly contest, with a table as another way to read it.

### StreakSummary

Current and best streak, and the last 30 days as small squares, each with a text label. If today isn't counted yet, it says "Solve a new question today to continue".

### ChatRoom

Messages, a text box and a connection state. `access` is `open`, `announcements`, `muted` or `closed`, and each has its own message instead of the text box. New messages don't move the view when the user has scrolled up; a **New messages** button appears.

### QuestionEditor

Steps as tabs: Details, Function or Options, Tests, Solution, Check. `SignatureBuilder` edits names and types and shows the starter code live. `TestTable` edits and imports tests. `ReferenceCheck` runs the reference solution and shows whether it's current.

### PublishChecklist and PriceSummary

The checklist lists each check with its state and a link to fix it. The price summary shows lines from the API and never calculates a price itself.

### InviteList

Adds emails by typing, pasting or CSV. Shows valid, repeated and invalid ones before sending, and places left. States per invite: sent, started, finished, removed.

### CandidateReport

Score, questions with `CodeBlock` or `McqQuestion` in review, time, and `ActivityList` with its note.

### TransferStatus

The steps of an ownership transfer: confirmed by owner, accepted by new owner, approved by admin. Shows what's next, who must act and when it expires.

## 4. Build order

| Phase | Components |
| --- | --- |
| 0 ✅ | Button, Field, TextInput, Badge, Notice, Dialog, Menu, Tabs, Toast. Built in `apps/web/src/ui`; every state is on `/design/components`. |
| 2 ✅ | Account parts in `apps/web/src/features/auth`: SignInForm, SignUpForm, PasswordInput, AccountArea (Sign in and Sign up, or the account menu), ForgotPasswordForm, ResetPasswordForm, VerifyEmail, VerifyBanner, ResendButton, OAuthButtons and FinishSignupForm. Select and TextArea in `apps/web/src/ui`. Admin parts in `apps/web/src/features/admin`: AdminNav and ManageUserDialog (role, ban, mute and a reason). Settings parts in `apps/web/src/features/settings`: ProfileForm, EmailsPanel, PasswordForm and DeleteAccount. |
| 3 | DataTable, Markdown, CodeEditor, SplitPane, QuestionView, RunBar, SubmissionResult, QuestionEditor, StreakSummary |
| 4 | TestBar, TestTimer, McqQuestion, QuestionNavigator |
| 5 | AccountSwitcher, Countdown, Leaderboard, PublishChecklist, RatingSummary, TransferStatus |
| 6 | ChatRoom |
| 7 | InviteList, CandidateReport |
| 8 | PriceSummary |
