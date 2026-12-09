# 🌐 CodePlatform Web

Next.js app for CodePlatform: pages and, later, the code editor. It never touches the database; it calls the API over HTTP.

This app is **self-contained**: its own dependencies, lockfile, settings, Docker image and CI. It shares no code with `apps/api` or `apps/judge` ([D-19](../../docs/decisions.md#d-19-separate-apps-no-shared-code)). API types are **generated** from `../api/openapi.json`.

## 🚀 Quick start

Needs **Node.js 24+** and **pnpm** (via `corepack enable`).

```bash
cd apps/web
pnpm bootstrap   # .env and dependencies
pnpm dev         # http://localhost:3000
```

Open **http://localhost:3000/design** to see every token in the three styles. Pages that call the API need it running too ([API guide](../api/README.md)); `/api/*` is proxied to `API_INTERNAL_URL`.

## 🧰 Commands

| Command          | What it does                                                        |
| ---------------- | ------------------------------------------------------------------- |
| `pnpm bootstrap` | Creates `.env` and installs dependencies                            |
| `pnpm dev`       | Development server with reload                                      |
| `pnpm check`     | Route types, TypeScript, lint and formatting                        |
| `pnpm test`      | Unit tests: token contrast, API client, settings, CSP               |
| `pnpm build`     | Production build (standalone server, with static assets copied)     |
| `pnpm start`     | Runs the production build, exactly as the Docker image does         |
| `pnpm test:e2e`  | Browser tests against the production build (run `pnpm build` first) |
| `pnpm api-types` | Regenerates `src/lib/api-types.ts` from `../api/openapi.json`       |
| `pnpm audit`     | Must report no known vulnerabilities; CI fails otherwise            |

## 🎨 Three styles, one system

```mermaid
flowchart LR
    R[Root layout<br/>fonts · tokens · theme boot script] --> S["(site)<br/>data-style=site<br/>light or dark"]
    R --> A["(arena)<br/>data-style=arena<br/>navy band · Archivo"]
    R --> C["(code)<br/>data-style=code<br/>always dark · full width"]
```

- **Tokens** live in [`src/ui/tokens.css`](src/ui/tokens.css), with every value from [design-system.md](../../docs/design-system.md), and are mapped to Tailwind classes such as `bg-surface`, `text-muted` and `text-compact`.
- **Theme** follows the device until the user chooses one. An inline script with the CSP nonce applies the choice **before first paint**, so it never flashes.
- **Code style is always dark**, including status colors, even when the site is light.
- **Contrast is tested:** `tokens.test.ts` checks every pair in the design system against WCAG limits, straight from the CSS.
- **Fonts** (IBM Plex Sans and Mono, Archivo) are hosted with the app; only the documented weights are loaded.

## 🧩 Components

Phase 0 components live in [`src/ui`](src/ui). Open **/design/components** to see every state.

| Component             | Built on             | Keyboard                                                                         |
| --------------------- | -------------------- | -------------------------------------------------------------------------------- |
| `Button`              | `<button>`           | Enter and Space; `loading` keeps the width, sets `aria-busy`, ignores clicks     |
| `Field` + `TextInput` | `<label>`, `<input>` | Label, hint and error connected with `aria-describedby`; `aria-invalid` on error |
| `Badge`, `Notice`     | Plain elements       | Always text as well as color; Notice has at most one action                      |
| `Dialog`              | Radix Dialog         | Focus moves in, stays in, Esc closes, focus returns; full screen on phones       |
| `Menu`                | Radix Dropdown Menu  | Enter, Space or arrows open it; arrows move; Enter chooses; Esc closes           |
| `Tabs`                | Radix Tabs           | Arrow keys, Home and End                                                         |
| `Toast`               | Radix Toast          | `useToast()`; F8 reaches the newest toast and its Undo                           |

Each one has keyboard tests in `tests/e2e/components.spec.ts`, and axe checks the gallery and an open dialog in light and dark.

## 🔌 Calling the API

```ts
import { createApiClient, ApiError } from '@/lib/api-client';

const api = createApiClient(); // same origin in the browser
const health = await api.get('/readyz'); // typed from openapi.json
```

Errors arrive as `ApiError` with the API's `code`, `fields` and `requestId`; network failures use `NETWORK_ERROR`.

## 🔒 Security

- **Content Security Policy** with a fresh nonce per request (`src/proxy.ts`); scripts run only with the nonce, and framing is blocked.
- **Headers:** `nosniff`, a strict referrer policy, a permissions policy, COOP and HSTS; `X-Powered-By` is off.
- **Design pages** (`/design/*`) are hidden in production unless `SHOW_DESIGN_PAGES=true`.

## 🐳 Docker

```bash
docker build -f deploy/Dockerfile -t codeplatform-web .
docker run -d -p 3000:3000 -e API_INTERNAL_URL=http://api:4000 codeplatform-web
```

A standalone Next.js server on `node:24-alpine`, running as the non-root `node` user, with a `/healthz` health check.

## 🗂️ Layout

```text
src/
├── app/
│   ├── layout.tsx       Fonts, tokens, theme boot script with nonce
│   ├── (site)/          Site style: home, /design
│   ├── (arena)/         Arena style: /design/arena
│   ├── (code)/          Code style: /design/code
│   ├── healthz/         Liveness check
│   └── not-found.tsx
├── features/            One folder per area (design-preview today)
├── lib/                 API client, generated api-types.ts
├── ui/                  tokens.css, theme switcher and the shared components
├── styles/globals.css   Tailwind, tokens, focus ring, reduced motion
├── env.ts               Settings checked with Zod
└── proxy.ts             CSP nonce per request
tests/e2e/               Playwright with axe
deploy/                  Dockerfile; Caddy, compose and scripts for the app server
```

## 🚀 Staging

Every merge to `main` that changes this app is published to GHCR for amd64 and arm64 and deployed to the app server, with Caddy in front for HTTPS. See [deploy/README.md](deploy/README.md).
