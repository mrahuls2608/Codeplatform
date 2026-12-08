# Acceptance Criteria: CodePlatform

Last updated: 2026-12-08. Criteria are numbered `AC-<requirement>.<number>`, using the IDs in [prd.md](prd.md). A requirement is done when all its criteria pass. "Section" means a section of the PRD.

## Sign-in

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-AUTH-1.1 | A guest registers with an unused username and email | They're signed in and a verification email is sent |
| AC-AUTH-1.2 | Someone registers with a used email in different letter case | Refused, with a message on the email field |
| AC-AUTH-2.1 | A new person signs in with Google | They choose a username, and their verified Google email counts as verified |
| AC-AUTH-2.2 | Google returns an email that matches an existing verified account | They enter that account; no second account is made |
| AC-AUTH-2.3 | The existing account's email isn't verified | The provider isn't linked; they must sign in to the account first |
| AC-AUTH-3.1 | A signed-out session cookie is used again | 401 |
| AC-AUTH-3.2 | Sign-in fails | The message is the same for a wrong password and an unknown email |
| AC-AUTH-4.1 | An unverified user tries to chat, propose a question or register an organization | Refused, with an option to resend the email |
| AC-AUTH-4.2 | A used or expired verification link is opened | It says so and offers a new one |
| AC-AUTH-5.1 | A reset is requested for any address | The response is the same whether or not an account exists |
| AC-AUTH-5.2 | A password is reset | All sessions end and the link can't be reused |
| AC-AUTH-6.1 | A user with contest results deletes their account | Personal data and code are removed; the leaderboard keeps the score under an anonymous name |
| AC-AUTH-6.2 | An owner tries to delete their login | Refused until they transfer or close the account |

## Contest and company accounts

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-ACC-1.1 | A user verified at an unregistered domain registers a company account | It opens with 3 free hiring tests |
| AC-ACC-1.2 | A Gmail user registers a company account | Refused and asked for a work email |
| AC-ACC-1.3 | A Gmail user registers a contest account | It's created but can't publish until an admin approves it |
| AC-ACC-2.1 | A user with all three accounts switches between them | No new sign-in, and each shows only its own data |
| AC-ACC-3.1 | A Viewer tries to create or change a test or invite | Refused |
| AC-ACC-3.2 | A team member is removed | Their next request to the company account is refused |
| AC-ACC-4.1 | A personal or company account tries to create a contest | Refused |
| AC-ACC-5.1 | A second email from `acme.in`, or from `tech.acme.in`, registers the same account type | Refused, without showing the owner's email |
| AC-ACC-5.2 | Two people from one domain register at the same moment | Exactly one succeeds |
| AC-ACC-5.3 | `acme.in` has a company account and registers a contest account | Allowed |
| AC-ACC-5.4 | A closed account's domain registers again | Refused; an admin can reopen the old account with its used allowance |
| AC-ACC-6.1 | A transfer is missing any one of: owner's email confirmation, new owner's acceptance, admin approval | Ownership doesn't change |
| AC-ACC-6.2 | A transfer is approved | Events, payments, team and allowance stay with the account, and the old owner's next request is refused |
| AC-ACC-6.3 | The new owner's email is on a different domain | Refused |
| AC-ACC-6.4 | An admin starts a transfer for a lost email | It can't complete for 7 days, and the registered email can object |

## Global questions

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-PRAC-1.1 | Anyone requests a draft, submitted, archived or private question | 404, and it's in no list |
| AC-PRAC-1.2 | Filters and search are combined | Only questions matching all of them appear, and the URL can be shared |
| AC-PRAC-2.1 | A question is opened in each of six languages | The starter function matches the signature and compiles |
| AC-PRAC-2.2 | A statement contains HTML or a script | Nothing runs and no HTML is rendered |
| AC-PRAC-3.1 | A page reloads with unsubmitted code in two languages | Both are restored |
| AC-PRAC-3.2 | A second user signs in on the same browser | They don't see the first user's code |
| AC-PRAC-4.1 | A question has three hints | They appear one at a time, in order |
| AC-PRAC-4.2 | A user being tested on the question requests its hints, solution or chat | The API refuses |

## Judging

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-JUDGE-1.1 | Run on 2 samples where the first fails | Both results show; nothing else about the user changes |
| AC-JUDGE-2.1 | Submit where test 7 of 12 fails | The result is for test 7; tests 8 to 12 don't run |
| AC-JUDGE-3.1 | The reference programs run in six languages | Each gets its expected verdict |
| AC-JUDGE-3.2 | Every supported parameter and return type is tested in six languages | Values arrive and return unchanged, including empty lists, limits, quotes, line breaks and Unicode |
| AC-JUDGE-3.3 | Code prints debug text and returns the right value | Accepted |
| AC-JUDGE-3.4 | Code exits early without returning | `RUNTIME_ERROR` |
| AC-JUDGE-4.1 | Code prints its hidden input to output and errors, then crashes | The response contains none of it |
| AC-JUDGE-4.2 | Code looks for other tests, expected values, judge files or a network | It finds none |
| AC-JUDGE-5.1 | The same 3-second C++ program runs under 1 s and 5 s limits | `TIME_LIMIT` under the first only |
| AC-JUDGE-5.2 | Code sleeps without using CPU | It's stopped with `TIME_LIMIT` |
| AC-JUDGE-5.3 | Code uses too much memory | `MEMORY_LIMIT`, or `RUNTIME_ERROR` if the language handles the failure itself |
| AC-JUDGE-6.1 | A judge dies while running a submission | It's retried and finishes once |
| AC-JUDGE-6.2 | A judge reports after losing its lease | The late result is refused |
| AC-JUDGE-6.3 | Three attempts fail | `JUDGE_ERROR`, with no penalty or rating effect |
| AC-JUDGE-7.1 | A user requests someone else's submission | 404 |
| AC-JUDGE-8.1 | One request is sent twice at once | One submission; both responses have the same ID |
| AC-JUDGE-8.2 | A seventh Submit within a minute | 429 with the wait time; the code stays in the editor |

## Mock tests

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-MOCK-1.1 | Too few questions match the choices | The test doesn't start, and the page says how many are available |
| AC-MOCK-2.1 | A user has solved some matching questions | Their test includes only unsolved coding questions |
| AC-MOCK-3.1 | The browser closes and reopens before time is up | Answers are there and the timer has kept running |
| AC-MOCK-3.2 | An answer arrives after the deadline | Refused; the test is marked from what was saved |
| AC-MOCK-3.3 | A submission arrives in time but is judged later | It counts |
| AC-MOCK-4.1 | One Medium coding question is accepted and 3 of 5 MCQs are right | 26 points out of 30 |
| AC-MOCK-4.2 | MCQ answers are requested during the test | The API never sends them |
| AC-MOCK-5.1 | A mock is finished | It's in the user's history and not on their public profile |

## Contests

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-CON-1.1 | Anyone outside the contest account opens its draft | 404 |
| AC-CON-2.1 | A contest account uses another account's question ID | 404 |
| AC-CON-2.2 | A ZIP has an unmatched file, an unsafe path or expands past the limit | Nothing is imported and the problem is named |
| AC-CON-3.1 | The example in section 6.2 uses points and time | Ravi is 1st and Priya 2nd |
| AC-CON-3.2 | The same example uses solved and penalty | Priya is 1st with 75, Ravi 2nd with 90 |
| AC-CON-4.1 | Any check in section 6.5 fails | It stays a draft and every failed check is listed |
| AC-CON-4.2 | A test or limit changes after the reference solution passed | The solution must be accepted again |
| AC-CON-5.1 | A running contest's questions, tests, scoring or start are changed | Refused |
| AC-CON-5.2 | The end moves later | Open pages show it within 15 s. Moving it earlier is refused. |
| AC-CON-6.1 | A contest is cancelled before the start | It never opens, participants are emailed and the free event is returned |
| AC-CON-7.1 | Someone who runs the contest, or an admin, registers for it | Refused with the reason |
| AC-CON-7.2 | Two people take the last place at the same moment | Exactly one gets it |
| AC-CON-8.1 | Any endpoint is called one second before the start | No question title, statement or test is returned |
| AC-CON-8.2 | The user's clock is 10 minutes wrong | The countdown still ends at the server's start time |
| AC-CON-9.1 | Submissions arrive at 19:59:59.999 and 20:00:00.000 for a 20:00 end | Only the first is accepted |
| AC-CON-10.1 | Two contestants tie, with one below | Ranks are 1, 1, 3 |
| AC-CON-10.2 | Compile errors, judge errors, and wrong attempts on unsolved questions | No penalty |
| AC-CON-10.3 | The contest has ended with submissions left | Provisional, with the number left; then Final |
| AC-CON-11.1 | The CSV is downloaded and opened in a spreadsheet | It matches the page, and names starting with a formula character show as text |

## Weekly contests, ratings and streaks

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-RANK-1.1 | A weekly contest has 10 questions and 200 people | No limit or charge applies |
| AC-RANK-2.1 | A club contest, mock test or hiring test ends | No rating changes, and no setting can make it rated |
| AC-RANK-3.1 | Three newcomers finish 1st, 2nd and 3rd | 1260, 1200 and 1140 |
| AC-RANK-3.2 | Ratings are applied twice, or two admins apply them at once | They change once |
| AC-RANK-3.3 | A registered user never submits | Their rating doesn't change |
| AC-RANK-3.4 | A rejudge changes an older rated contest | It and every later rated contest are recalculated in order |
| AC-RANK-4.1 | Weekly questions are published after the end | They appear in the global list; before the end it's refused |
| AC-STREAK-1.1 | First solves on Monday, Tuesday and Wednesday | The streak is 3, still 3 on Thursday, and 0 on Friday if nothing is solved |
| AC-STREAK-1.2 | An already solved question is solved again | The streak doesn't change |
| AC-STREAK-1.3 | A question is solved at 23:59 and another at 00:01 in the user's time zone | Two days count |

## Hiring tests

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-HIRE-1.1 | A test mixes own and published global questions | Both work, with a note that global questions are public |
| AC-HIRE-2.1 | A link is opened by a user without the invited, verified email | Refused, and the test isn't shown |
| AC-HIRE-2.2 | A CSV has repeated or invalid emails | They're listed before sending; repeats use one place |
| AC-HIRE-3.1 | A candidate starts just before the test closes | They get the full length |
| AC-HIRE-3.2 | A candidate who finished opens the link again | They can't start again |
| AC-HIRE-4.1 | A candidate hasn't agreed to the recording notice | The questions aren't sent |
| AC-HIRE-4.2 | A candidate switches tabs twice and pastes once | The report shows 2 and 1, with times. Pasted text isn't stored separately. |
| AC-HIRE-5.1 | The company opens results | Scores match section 6.3, and the CSV matches the page |
| AC-HIRE-6.1 | A candidate calls any endpoint after finishing | No score, correct answer or other candidate is returned |
| AC-HIRE-7.1 | 180 days pass after closing | Candidate answers, code, signals and invites are gone |

## Chat

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-CHAT-1.1 | A guest requests a question's messages | 401 |
| AC-CHAT-1.2 | A message contains HTML or a script | It shows as text |
| AC-CHAT-2.1 | An unregistered user opens a contest's room | Refused |
| AC-CHAT-3.1 | A participant posts during the contest | Refused; the organizer's announcement is delivered |
| AC-CHAT-4.1 | A muted user posts | Refused, with the end time of the mute |
| AC-CHAT-4.2 | A message is deleted | Every open page removes the text within 10 s |

## Question requests

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-REQ-1.1 | A question without an accepted reference solution is submitted | Refused with the missing checks |
| AC-REQ-2.1 | A reviewer opens their own question | They can't decide on it |
| AC-REQ-2.2 | Two reviewers decide at the same moment | One decision is saved |
| AC-REQ-2.3 | A question is approved | It's published with credit, and the author is told |
| AC-REQ-3.1 | An account proposes a question from an event that hasn't ended | Refused |

## Billing

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-BILL-1.1 | An account publishes three events of 3 questions and 30 people | All free; the fourth shows a price |
| AC-BILL-1.2 | Two events are published at once with one free event left | One uses it; the other shows a price |
| AC-BILL-1.3 | A hiring test has 2 MCQs and 2 coding questions | It counts as 4 questions |
| AC-BILL-2.1 | With a free event left: 5 questions and 50 people | The price is 2 extra questions plus 20 extra people, with no base fee |
| AC-BILL-2.2 | The browser claims success but no valid provider confirmation arrives | The event isn't published |
| AC-BILL-2.3 | The provider sends the same confirmation three times | It's applied once |
| AC-BILL-2.4 | The event is changed while payment is in progress | It can't become larger than what was paid for |
| AC-BILL-3.1 | A full event buys 20 places | Only the 20 are charged and registration reopens |
| AC-BILL-4.1 | No prices are set | Free events publish; others say paid events aren't available yet |
| AC-BILL-5.1 | The owner opens billing | Payments, receipts and free events left are correct |

## Profile and administration

| ID | Situation | Expected result |
| --- | --- | --- |
| AC-PROF-1.1 | Another user opens a profile | No email, code, mock test, hiring test or company is shown |
| AC-PROF-1.2 | Two accepted submissions to one question finish at once | One solved question |
| AC-ADMIN-1.1 | A solved question is archived | It leaves the list; solved counts stay |
| AC-ADMIN-2.1 | A user is banned | Their next request gets 401 |
| AC-ADMIN-2.2 | The only admin removes their own role | Refused |
| AC-ADMIN-3.1 | A wrong test is corrected and rejudged | Verdicts, scores and ranks update using original times |
| AC-ADMIN-4.1 | A judge stops responding for 60 s | The system page shows it offline |
| AC-ADMIN-5.1 | An admin or reviewer acts | The log has who, what, when and why |

## Quality

| ID | Check | Passes when |
| --- | --- | --- |
| AC-NFR-1 | Submission load test | p95 under 300 ms |
| AC-NFR-2 | 30 active people on one judge slot | p95 time to verdict under 15 s |
| AC-NFR-3 | Leaderboard with 500 people and 10 questions | p95 under 500 ms |
| AC-NFR-4 | The judge is restarted during the load test | Every submission gets exactly one verdict |
| AC-NFR-5 | Uptime checks during events | At least 99.5% pass |
| AC-NFR-6 | Automated scan, then keyboard and screen reader checks | No WCAG 2.2 A or AA failures in the main flows |
| AC-NFR-7 | Main flows in Chromium, Firefox and WebKit | All pass |
| AC-NFR-8 | Restore drill | At most 15 minutes of data lost, restored within 4 hours |
