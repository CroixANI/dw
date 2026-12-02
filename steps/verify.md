---
step: verify
summary: Run test-runner once across changed repos (or an affected-test subset) and write runs/verify-<n>.md
phase: verify
agents: [test-runner]
reads: [plan.md]
writes: [runs/verify-<n>.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).

## Preconditions
- Implementation and tests are in place and `S verify-locks` passed.
- Caller provides the run identifier `verify-<n>` (1 for the first run, +1 per re-run) and optionally `only:` (a narrowed list of affected tests, e.g. after a review fix).

## Execution
1. On a full pre-commit verification run (no `only:`), run `S set-phase verify`. When called with `only:` during a review fix re-check, keep the current phase.
2. Invoke agent `test-runner` **once** with:
   - `plan`: absolute path to `plan.md`
   - `item_dir`: absolute path to `<item>`
   - `run`: `verify-<n>`
   - `repos`: the `S repos` entries that have changes (`repo`, `path`, `base`, `build_cmd`, `test_cmd`, `test_filter_hint`, `lint_cmd`, `format_cmd`)
   - `only`: optional affected-test list when provided by the caller
3. `test-runner` builds, tests, and lint/format-checks each repo, writes the full contract to `<item>/runs/verify-<n>.md`, and returns only the short status (`result`, `per_repo`, `report`).
4. Do **not** loop into `implementer` or bump fix cycles here; return the typed outcome to the caller so the caller controls the bounded retry loop.

## Exit Criteria
- `<item>/runs/verify-<n>.md` is written and `test-runner` returned a short status.
- Exit outcomes:
  - `PASS(report)` — all repos passed tests and checks.
  - `FAIL(report)` — one or more tests or lint/format checks failed; `report` points to `<item>/runs/verify-<n>.md`.
  - `ERROR(reason, report)` — build or infrastructure failure (not a test-fix cycle); read the report if needed and escalate to the user.
