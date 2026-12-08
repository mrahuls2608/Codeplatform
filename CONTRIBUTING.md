# Contributing to CodePlatform

## How the repository is laid out

Web, API and judge are hosted separately, so each is a self-contained project in `apps/` with its own dependencies, lockfile, settings, Dockerfile and CI. There is no shared code between them. See [docs/project-structure.md](docs/project-structure.md) and decision [D-19](docs/decisions.md#d-19-separate-apps-no-shared-code).

## Workflow

1. **One feature, one branch.** Branch from the latest `main` and name it `feature/<short-name>`, for example `feature/api-foundation` or `feature/mock-report`.
2. **Small, focused commits** using [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `build`. The scope is the app or module, for example `feat(api): add health checks` or `docs(decisions): add D-19`.
3. **Open a pull request into `main`** using the template. Fill in what, why, the requirement IDs and how it was tested.
4. **Wait for review.** A pull request is merged only after the owner approves it. The next feature starts from `main` once the previous one is merged.
5. **Delete the branch** after merging.

## Before opening a pull request

Run these in every app you changed:

```bash
pnpm check   # types, lint, formatting
pnpm test    # unit and API tests
pnpm build   # production build
pnpm audit   # must report no known vulnerabilities
```

## Dependencies

- Pin exact versions (`pnpm add -E`), and commit the app's `pnpm-lock.yaml`.
- `pnpm audit` must report **no known vulnerabilities**, including development tools. CI fails otherwise.
- If a vulnerable package comes in through another package, upgrade that package first. If no fixed release exists, add a pinned override in the app's `pnpm-workspace.yaml` with the advisory ID, and run the app's tests to prove nothing broke.

CI runs the same commands, only for the apps that changed. A failing check blocks merging.

## Documents

- Each fact has one home in `docs/`. If documents disagree, [the PRD](docs/prd.md) wins.
- Change documents in the same pull request as the behavior.
- Keep requirement IDs; never reuse a removed one.
- Record a new technical choice as the next decision in [docs/decisions.md](docs/decisions.md).
