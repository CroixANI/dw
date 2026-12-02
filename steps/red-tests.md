---
step: red-tests
summary: Author failing tests first (test-first mode), verify expected failures, and lock the test files
phase: tests
agents: [test-author]
reads: [plan.md]
writes: [tests, <git-dir>/dw/tests-locked.json]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).

## Preconditions
- `plan.md` is approved (`phase: approved`) with `test_mode: test-first`.
- All target repos in `plan.md` `repos:` are bound (`S repos`).

## Execution
1. Run `S set-phase tests`.
2. Invoke agent `test-author` with `mode: test-first`, absolute `plan` path, `worktree`, and that repo's `S repos` entry as `repo` (`build_cmd`, `test_cmd`, `test_filter_hint`). With several repos, make one call per repo that needs tests.
3. Accept the contract only if every new test **FAILs for the expected reason**. Otherwise send `test-author` back once with the contract's concerns.
4. Lock the new test files (stores a hash per file):
   - Primary repo: `S lock-tests <test_files...>`
   - Bound repo: `S lock-tests --repo "<that checkout>" <paths relative to it>` (locks are per checkout).
5. Optional: offer to commit the failing tests alone (`/dw:commit` — Gate 2) so the proof predates the fix. The test lock stays (`release-locks` only runs from phase `commit` on).
6. Note: this is the first of the two points where tests run (the second is `verify`).

## Exit Criteria
- All new tests failed for the expected reason and are locked with `S lock-tests`.
- Exit outcomes:
  - `LOCKED(test_files)` — failing tests written, verified red, and locked.
  - `FAILED(reason)` — `test-author` could not produce expected failing tests after retry.
