---
step: simplify
summary: Run fresh-context diff cleanup via simplifier per changed repo and verify test locks
phase: simplify
agents: [simplifier]
reads: [plan.md]
writes: [source files]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).

## Preconditions
- Implementation is complete for the target repo(s) and `S verify-locks` passed.

## Execution
1. Run `S set-phase simplify`.
2. For each repo with changes, invoke agent `simplifier` with a **fresh context**: pass only absolute `plan`, that repo's `path` as `worktree`, and that repo's own `base` from `S repos`. Pass nothing else — no implementer history.
3. Run `S verify-locks` (covers every bound repo). Non-zero exit → stop and return `LOCK_VIOLATION(files)`.

## Exit Criteria
- `simplifier` finished across all changed repos and `S verify-locks` exited 0.
- Exit outcomes:
  - `DONE(files_changed)` — diff simplified and locks verified.
  - `LOCK_VIOLATION(files)` — `S verify-locks` failed; locked test files were modified.
