# 2026-12-17 — Workshops tests in 5 parts (pointer)

No app code changed. The work is in the hub `starlabs-e2e-tests`; the reasons are in its journals
`2026-12-17-workshops-suite-in-parts.md` and `2026-12-17-spec-file-that-cannot-run.md`.

- **Why it concerns this repo:** `branch-suites.yml` and the other e2e workflows here call the hub's `web-e2e.yml@main`, so every
  branch got the split without a commit here.
- **Constraint (operator):** pipeline changes are for the workshops suite only. Do not change, split or run other suites without
  asking.
- **Surprise:** a full run needs 19 of the organisation's 20 GitHub jobs. Two full runs at once have to queue.
- **Surprise:** hub specs for another branch's fix can fail here until that fix arrives (journey DPS-01, fix on `charan-release`).
