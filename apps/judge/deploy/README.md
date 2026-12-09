# 🖥️ Judge server

Task 1.1 in the plan: prove that `isolate` and all six toolchains work on the real Arm server **before** building more of the judge. If the trial fails and can't be fixed, switch to the fallback in [D-05](../../../docs/decisions.md#d-05-own-judge): Docker with gVisor behind the same interface.

## 🚀 On the server

You need a fresh **Ubuntu 24.04** server (arm64 or amd64) with swap turned off.

```bash
git clone https://github.com/mrahuls2608/Codeplatform.git
cd Codeplatform/apps/judge
sudo bash deploy/judge-setup.sh       # about 5 minutes
bash deploy/judge-trial.sh            # writes judge-trial-report.md
```

Send back `judge-trial-report.md`. It lists the server, the exact versions and every check.

## 📦 What the setup installs

| Tool             | Version | From                                    | Checked by                 |
| ---------------- | ------- | --------------------------------------- | -------------------------- |
| `isolate`        | 2.7     | GitHub `ioi/isolate`, built from source | Pinned commit              |
| GCC (C17, C++20) | 14      | Ubuntu                                  | Ubuntu's signed repository |
| Java (Temurin)   | 21      | Adoptium apt repository                 | Signing key fingerprint    |
| Python           | 3.13    | deadsnakes apt repository               | Signing key fingerprint    |
| Node.js          | 24.23.0 | nodejs.org                              | Pinned SHA-256             |
| esbuild          | 0.28.2  | npm registry                            | Pinned SHA-512             |

Exact versions go to `/etc/codeplatform-judge/versions.txt`, and paths to `/etc/codeplatform-judge/toolchains.env` for the judge to read. `isolate.service` keeps isolate's control group alive. The setup is safe to run again.

## 🧪 What the trial checks

```mermaid
flowchart LR
  S[Source] -->|"compile box<br/>15 s · 512 MB"| B[Program]
  B -->|"read-only at /prog"| R["run box<br/>new for every run"]
  I[stdin] --> R
  R --> M[meta file:<br/>time · memory · status]
```

| Group     | Check                                                            | Must happen                                          |
| --------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| Languages | C, C++, Java, Python, JavaScript, TypeScript                     | Compile in one box, print `hello world` in a new box |
| Limits    | Busy loop                                                        | Stopped at 1 s CPU                                   |
|           | Sleep 30 s                                                       | Stopped at the wall clock limit (2 × CPU + 1 s)      |
|           | Touch 1 GB                                                       | Killed at 256 MB by the control group                |
|           | Fork 1000 processes                                              | None start                                           |
|           | Print 4 MB                                                       | Stopped at 1 MB                                      |
| Isolation | Connect to 1.1.1.1                                               | No network                                           |
|           | Read `/etc/shadow`, `/etc/passwd`, the judge's settings, `/root` | Nothing visible                                      |
| Speed     | New box, run, clean up                                           | Under 250 ms on average                              |

The run settings per language (process limits, JVM and Node flags) are the starting values from [architecture.md](../../../docs/architecture.md#languages). Phase 1.4 moves them into `src/languages/`.

## 📝 Notes

- `isolate-check-environment` warns that address space randomisation is on. We keep it on: it's a security feature for a server that runs hostile code, and it costs only a little timing noise.
- Memory limits don't count swapped-out pages, so keep swap off. isolate also sets `memory.swap.max` to 0 for each box.
- CI runs both scripts on a fresh Ubuntu 24.04 amd64 machine whenever they change (`judge-sandbox.yml`). Only the real server can confirm arm64.
