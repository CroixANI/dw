---
step: close
summary: Close the current iteration in history.md, transition to phase done, clear bindings, remove worktrees/branches, and archive the item folder as configured
phase: done
agents: []
reads: [plan.md, history.md]
writes: [history.md, plan.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout until `S clear`).

## Preconditions
- Every PR for the item is merged, or the user explicitly confirmed they are done with the item.
- Never call `ExitWorktree` with `remove` before merge (it deletes the branch).

## Execution
1. **Close the iteration in `<item>/history.md`:** fill in `Delivered`, `PRs` (final state), and `Left out / next` in the current iteration's section.
2. **Mark done:** run `S set-phase done`.
3. **Clear bindings:** run `S clear` (asks the user; unbinds the primary item checkout and every bound repo, and drops every per-item guard).
4. **Close each repo** per the `worktree` skill's Close procedure:
   - **Worktree:** call `ExitWorktree` (`keep`), then from the main checkout run `git worktree remove "<path>"` (refuse `--force` when it has uncommitted or unpushed work unless the user explicitly says so), then `git branch -d <branch>` once merged.
   - **Branch only:** run `git switch <base>`, `git pull --ff-only`, then `git branch -d <branch>` once merged.
5. **Archive the item folder** as `workflow_defaults.auto_archive` from `S profile` says: `true` → archive; `false` → keep the folder and report its path; `ask` (default) → one `AskUserQuestion` (Archive (Recommended) / Keep). To archive, run from the main checkout (not from inside the item folder or a removed worktree):
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" archive --id <id> --root "${user_config.research_root}"` (omit `--root` when `research_root` is empty).
   It moves `<research_root>/<id>-<slug>` to `<research_root>/archive/<id>-<slug>`, refuses while any checkout is still bound, never overwrites an existing archived folder, and is a no-op (`already: true`) if already archived. On a "cannot move" error, tell the user which folder is held open so they can close it and retry.

## Exit Criteria
- Iteration closed in `history.md`, phase set to `done`, all checkouts unbound and cleaned up, and item folder archived or deliberately kept.
- Exit outcomes:
  - `CLOSED(path)` — item closed and cleaned up; `path` is the archived folder, or the kept item folder.
  - `CANCELLED` — user declined `S clear` or cleanup.
  - `ERROR(reason)` — worktree removal, branch deletion, or archiving failed (e.g. open file handle or uncommitted work).
