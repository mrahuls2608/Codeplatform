## What

<!-- One or two sentences: what this pull request changes. -->

## Why

<!-- The requirement IDs it covers (for example PRAC-1, JUDGE-3), or the problem it fixes. -->

## Apps touched

- [ ] web
- [ ] api
- [ ] judge
- [ ] docs only

## How it was tested

<!-- Commands run and their results. Add screenshots for screen changes, in both themes. -->

## Checklist

- [ ] One feature in this pull request, on a `feature/<short-name>` branch
- [ ] `pnpm check` and `pnpm test` pass in every app touched
- [ ] `pnpm audit` reports no known vulnerabilities in every app touched
- [ ] Permission and hidden-data tests added where the change touches them
- [ ] No app imports another app's files
- [ ] API changes: `openapi.json` regenerated, and the web app's types regenerated
- [ ] Documents in `docs/` updated if behavior changed
