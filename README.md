# CodePlatform

A web app to practice coding questions, take timed mock tests and compete in contests. Clubs run contests on it, and companies run hiring tests.

**Status:** planned, not built. "CodePlatform" is a working name. Last updated 2026-12-08.

## What release 1 includes

| Area | In short |
| --- | --- |
| Global questions | Complete-a-function questions in six languages, with hints, solutions and streaks |
| Mock tests | Timed, with coding and MCQ questions and a report |
| Contests | Two scoring formats and a live leaderboard |
| Weekly contests | Run by admins; the only contests that change ratings |
| Hiring tests | MCQ and coding, private invites, candidate reports |
| Chat | A room per question and one common room per contest |
| Question requests | Users propose, reviewers approve |
| Billing | 3 free events per organization, up to 3 questions and 30 people each; then pay per event |

AI features, study plans and live interviews aren't in release 1.

## Documents

| Read this | To learn |
| --- | --- |
| [prd.md](docs/prd.md) | What to build, the rules and the open questions. **Start here.** |
| [user-flows.md](docs/user-flows.md) | How people move through it, step by step |
| [acceptance-criteria.md](docs/acceptance-criteria.md) | How to tell that each requirement works |
| [decisions.md](docs/decisions.md) | What was chosen, by whom and why |
| [architecture.md](docs/architecture.md) | How the parts work together |
| [tech-stack.md](docs/tech-stack.md) | Tools, versions and settings |
| [project-structure.md](docs/project-structure.md) | Where code goes |
| [data-model.md](docs/data-model.md) | Tables and database rules |
| [api-spec.md](docs/api-spec.md) | Endpoints and errors |
| [security.md](docs/security.md) | Threats and protections |
| [design-system.md](docs/design-system.md) | Colors, type and spacing |
| [ui-guidelines.md](docs/ui-guidelines.md) | Screens, wording and behavior |
| [components.md](docs/components.md) | Interface parts |
| [testing.md](docs/testing.md) | What to test and when |
| [implementation-plan.md](docs/implementation-plan.md) | What to build first |

## Technology

TypeScript, Next.js, Express and PostgreSQL, with our own code judge on a separate server. See [tech-stack.md](docs/tech-stack.md).

## Getting started

Each app runs on its own. Inside its folder, run `pnpm bootstrap` once, then `pnpm dev`.

| App | Status | Guide |
| --- | --- | --- |
| ⚙️ API | Foundation ready | [apps/api/README.md](apps/api/README.md) |
| 🌐 Web | Foundation ready | [apps/web/README.md](apps/web/README.md) |
| 🧪 Judge | Foundation ready | [apps/judge/README.md](apps/judge/README.md) |

## Contributing

One branch and one pull request per feature. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Keeping documents correct

- Each fact has one home. Rules are in the PRD, tables in the data model, endpoints in the API specification and colors in the design system. Other documents link to them.
- If documents disagree, the PRD wins. Fix the other one.
- Change documents in the same pull request as the behavior.
- Keep requirement IDs. Don't reuse the ID of a removed requirement.

## Still to decide

See [section 9 of the PRD](docs/prd.md#9-open-questions). The most important are the name, the prices, and legal and tax advice before taking payments or testing real candidates.
