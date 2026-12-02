---
name: resume
description: 'Resume a dw item in a new session from its plan.md phase. Use for "resume <id>", "continue <id>", or when the SessionStart context says this worktree has an active dw item.'
argument-hint: <id>
---

# /dw:resume $ARGUMENTS

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`.

1. **Locate.** Run `S find --id <id>` (works from the main checkout or any worktree; `<id>` is `42`, `AB#12345`, or `local-3`).
   - One hit → use it (note its `workflow` and `worktree`). None → check `<research_root>/<id>-*/plan.md` (if present, resume via `dw:deliver` at `workspace-init`); if only `<research_root>/archive/<id>-*` exists, tell the user to move it back to `<research_root>/` (never move it yourself); if nothing exists, run `/dw:start <id>`.
2. **Enter.** If the item is in a linked worktree and the session is not already there: `EnterWorktree` with `path: <worktree>`, and print ``/rename <branch>`` once. On a branch in a main checkout, skip `EnterWorktree` and the rename hint.
3. **Other repos.** Run `S repos`. For each bound repo verify the path exists and has the item branch checked out; if not, offer to redo `${CLAUDE_PLUGIN_ROOT}/steps/bind-repos.md` (never edit unbound). Shell in a bound repo: `worktree` skill "Running commands in a bound repo".
4. **Resolve next step & minimal context.** Run `S next-step` (reads active `plan.md` `workflow:`, `phase:`, `test_mode:`, `repos:` and returns `workflow`, `current`, `next`, `loop`, `reset_after`). Load only: `history.md` (current iteration + previous Left out/next), `plan.md` frontmatter + `## Order of work` + `## Deviations` (and `## Files that change` + `## Proof` for `approved`/`tests`/`implement`/`simplify`), `spec.md` headings, plus `git status --short` and `git log --oneline <base>..HEAD` per bound repo.
5. **Report** in ≤ 5 lines: item, `workflow`, `phase`, `test_mode`, locked tests (`S status`), fix cycles, PR(s), per-repo branch + dirty/ahead counts, and `current.step` → `next.step` from `S next-step`.
6. **Continue the active workflow** (do not hardcode `deliver`): read `${CLAUDE_PLUGIN_ROOT}/workflows/<workflow>.md` and execute `current.file` (`${CLAUDE_PLUGIN_ROOT}/steps/<step>.md`), then continue lazily through the remaining steps (skip `iteration-init`'s resume check). Re-run the active step's subagent rather than trusting half-finished work. If `phase` is `commit` and every bound repo has a clean tree with commits ahead of `<base>`, run `S release-locks` (if locks remain) and `S set-phase pr`, then run `steps/pr.md`.

Phase `sweep` → `steps/pr-sweep.md` (`/dw:pr-sweep`). Phase `done` → offer `steps/close.md` (or a new iteration via `steps/iteration-init.md` if the user wants more changes).
