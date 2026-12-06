---
step: implement
summary: Run the implementer agent in plan mode or fix mode (verify failures or triaged review fixes), record plan deviations, and verify test locks
phase: implement
agents: [implementer]
reads: [plan.md, spec.md, runs/verify-<n>.md, runs/review-ledger.md, runs/security-ledger.md]
writes: [source files, plan.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).

## Preconditions
- `plan.md` is approved (`phase: approved` or later) and all target repos in `repos:` are bound (`S repos`).
- For `test_mode: test-first` in initial plan mode, failing tests are already locked (`S lock-tests`).
- Caller specifies the mode:
  - **Plan mode** (default): implement `plan.md` across repos whose plan section lists files.
  - **Fix mode (`failures_file` or `prod_bug`):** fix failing verification tests from `<item>/runs/verify-<n>.md` for the failing repo(s), or fix a production defect reported via `PROD_BUG(details)` from `code-first-tests`.
  - **Fix mode (`review_fixes`):** apply only the triaged `fix` ids from `<item>/runs/review-ledger.md` or `<item>/runs/security-ledger.md` (whichever review step returned `FIX_NEEDED`).

## Execution
1. **Plan mode:**
   - Run `S set-phase implement`.
   - Invoke agent `implementer` with absolute `plan`, `spec`, `worktree`, locked test names, and that repo's `build_cmd` (build only — no tests).
   - With several repos: one call per repo whose plan section lists files, each with only its own repo's `path` as `worktree` and its own plan section (provider of a changed contract first, otherwise either order; parallel only when the plan shows no dependency between them).
2. **Fix mode (`failures_file` or `prod_bug`):**
   - For `failures_file`: make one `implementer` call per failing repo with `failures_file: <item>/runs/verify-<n>.md` and that repo's name (plus `plan`, `spec`, `worktree`, locked test names, `build_cmd`). Do not read or retell the failures yourself; pass the path.
   - For `prod_bug`: pass the `PROD_BUG(details)` defect summary from `code-first-tests` to `implementer` for the affected repo(s) (with `plan`, `spec`, `worktree`, `build_cmd`).
3. **Fix mode (`review_fixes`):**
   - **Smallest-fix size guard:** run `git diff --shortstat <base>` in each target repo first.
   - Pass `implementer` only the `fix` ids from triage, plus the constraint: delete or narrow code before adding a guard/helper/option, fix the case that happened, and add no test that `plan.md` `## Proof` does not need.
   - Run `git diff --shortstat <base>` again after `implementer` finishes; if the diff grew unnecessarily, cut first before moving on.
4. **Plan drift:** whenever an `implementer` contract reports `plan_deviations`, update `plan.md` `## Deviations` (and Files / Order) before finishing.
5. **Status check:** if any `implementer` contract returns `status: partial` or `status: blocked`, stop and return `PARTIAL(reason)` or `BLOCKED(reason)` so the caller decides with the user before continuing.
6. **Verify locks (always):** run `S verify-locks` (covers every bound repo). Non-zero exit → stop immediately and return `LOCK_VIOLATION(files)` so the user sees which locked tests changed.

## Exit Criteria
- `implementer` completed for every target repo, any `plan_deviations` are recorded in `plan.md`, and `S verify-locks` exited 0.
- Exit outcomes:
  - `DONE(files_changed, plan_deviations)` — implementation or fixes applied and locks verified.
  - `PARTIAL(reason)` — `implementer` returned `status: partial`.
  - `BLOCKED(reason)` — `implementer` returned `status: blocked`.
  - `LOCK_VIOLATION(files)` — `S verify-locks` failed; locked test files were modified.
