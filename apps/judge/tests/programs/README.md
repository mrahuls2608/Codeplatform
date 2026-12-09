# Reference programs

Small programs, each with the verdict it must get (docs/testing.md, section 4).
They need Linux with `isolate`, so they run on the judge server or in its
container with `pnpm test:programs`.

The programs arrive with the sandbox in phase 1. Until then the command finds
no tests and passes.
