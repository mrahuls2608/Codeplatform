# 🚀 Staging: the app server

Task 0.6: every merge to `main` appears on staging over HTTPS. One small Linux server runs **Caddy, web, API, scheduled tasks and PostgreSQL** ([architecture.md §11](../../../docs/architecture.md#11-deployment)). The judge has its own server ([apps/judge/deploy](../../judge/deploy/README.md)).

## 🗺️ What runs where

```mermaid
flowchart LR
  U[🌍 Browser] -->|"HTTPS :443"| C
  subgraph server["🖥️ App server · Docker Compose"]
    subgraph webapp["apps/web/deploy"]
      C[🔒 Caddy] -->|"/"| W[🌐 web :3000]
    end
    subgraph apiapp["apps/api/deploy"]
      A[⚙️ api :4000] --> P[(🐘 PostgreSQL)]
      T[⏰ tasks] --> P
    end
    C -->|"/api/*"| A
    C -.->|"/internal/* → 404"| X[🚫]
  end
  J[⚖️ Judge server] -.->|"private network, later"| A
```

|                 | Web app (`apps/web/deploy`)      | API (`apps/api/deploy`)                                       |
| --------------- | -------------------------------- | ------------------------------------------------------------- |
| Compose project | `codeplatform-server-web`        | `codeplatform-server-api`                                     |
| Containers      | `caddy`, `web`                   | `postgres`, `api`, `tasks`, `migrate` (once per deploy)       |
| Server folder   | `/srv/codeplatform/web`          | `/srv/codeplatform/api`                                       |
| Public ports    | 80, 443 (Caddy only)             | None. The API binds to `API_PRIVATE_BIND` (127.0.0.1 for now) |
| Settings        | `.env` from `server.env.example` | `.env` from `.env.example`, with a random database password   |

The two projects meet only on the `codeplatform-edge` Docker network (172.30.0.0/24). The API trusts `X-Forwarded-For` from that range only.

## 🔁 What happens after a merge

```mermaid
sequenceDiagram
  participant G as 🐙 GitHub Actions
  participant R as 📦 GHCR
  participant S as 🖥️ App server
  G->>G: Check, test, build, smoke test
  par amd64 and arm64 runners
    G->>R: push sha-1a2b3c4-amd64 / -arm64
  end
  G->>R: sha-1a2b3c4 and main (both architectures)
  G->>S: scp compose.yml, deploy.sh (and Caddyfile)
  G->>S: ssh: bash deploy.sh sha-1a2b3c4
  S->>R: pull
  S->>S: API: migrate, then restart · Web: restart, reload Caddy
  G->>S: check /readyz (API) or https://…/healthz (web)
```

Each app publishes and deploys only when its own files change. Deploys never run two at a time.

## 🧰 One-time setup

**1. A server.** Ubuntu 24.04, arm64 or amd64, about 1 core and 6 GB. Open ports 22, 80 and 443 in the provider's firewall too (on Oracle: the subnet's security list).

**2. DNS.** Point an A record (for example `staging.example.com`) at the server's public IP.

**3. A deploy key.** On your computer:

```bash
ssh-keygen -t ed25519 -N '' -C github-actions -f codeplatform-deploy
```

**4. Prepare the server.** On the server:

```bash
git clone https://github.com/mrahuls2608/Codeplatform.git
cd Codeplatform
sudo bash apps/web/deploy/app-server-setup.sh \
  --domain staging.example.com --email you@example.com \
  --ssh-key "$(cat codeplatform-deploy.pub)"      # paste the .pub contents
sudo bash apps/api/deploy/server-setup.sh --app-url https://staging.example.com
```

This installs Docker from its signed repository, turns on security updates and a firewall (SSH, HTTP, HTTPS), creates the `deploy` user with your key, and writes both `.env` files.

**5. GitHub settings** (Settings → Secrets and variables → Actions):

| Kind     | Name                  | Value                                               |
| -------- | --------------------- | --------------------------------------------------- |
| Variable | `STAGING_HOST`        | The server's IP or domain                           |
| Variable | `STAGING_URL`         | `https://staging.example.com`                       |
| Variable | `STAGING_USER`        | `deploy` (the default, so optional)                 |
| Secret   | `STAGING_SSH_KEY`     | Contents of `codeplatform-deploy` (the private key) |
| Secret   | `STAGING_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <server>`         |

Set them at repository level: a job's `if` can't see environment-level variables.

**6. Images.** After the first merge publishes them, make the `codeplatform-web` and `codeplatform-api` packages public (your GitHub profile → Packages → Package settings → Change visibility). Or run `docker login ghcr.io` as `deploy` with a token that can only read packages.

**7. Deploy.** Rerun the latest `Web` and `API` workflows on `main`, or merge anything. The deploy jobs stay skipped until `STAGING_HOST` exists.

## 🩺 Day to day

```bash
ssh deploy@staging.example.com
cd /srv/codeplatform/api && docker compose ps          # or /srv/codeplatform/web
docker compose logs -f api                             # caddy, web, tasks, postgres
bash deploy.sh sha-1a2b3c4                             # roll back to an earlier image
```

## 📝 Not yet

- 💾 **Backups**: daily full backup and WAL every 15 minutes to outside storage ([architecture.md §11](../../../docs/architecture.md#11-deployment)).
- ⛔ **Event freeze**: no deploys from 1 hour before an event until it's final. Needs events first.
- ⚖️ **Judge on staging**: the judge server connects over the private network once phase 1 works on it.
