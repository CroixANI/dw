---
step: code-first-tests
summary: Author passing tests after implementation in code-first mode (no test lock)
phase: tests
agents: [test-author]
reads: [plan.md]
writes: [tests]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).

## Preconditions
- `plan.md` specifies `test_mode: code-first`.
- Implementation (and optional simplification) is complete in the target repo(s).

## Execution
1. Run `S set-phase tests`.
2. Invoke agent `test-author` with `mode: code-first`, absolute `plan` path, `worktree`, and that repo's `S repos` entry as `repo` (`build_cmd`, `test_cmd`, `test_filter_hint`). With several repos, make one call per repo that needs tests.
3. Do **not** lock the tests (`code-first` has no test lock).
4. Tests must pass. If a failure is caused by production code rather than the test itself, stop and return `PROD_BUG(details)` so the caller routes back to `implement`.

## Exit Criteria
- New tests are written and pass for every target repo.
- Exit outcomes:
  - `PASS(test_files)` — tests written and passing.
  - `PROD_BUG(details)` — a test exposed a production-code defect that must be fixed in `implement`.
