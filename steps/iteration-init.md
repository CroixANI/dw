---
step: iteration-init
summary: Start a new iteration on an already delivered item - archive the previous plan and runs, record the scope delta in spec.md and history.md
phase: null
agents: []
reads: [plan.md, spec.md, history.md, runs/]
writes: [plan-iter<N-1>.md, runs-iter<N-1>/, spec.md, history.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the worktree once it exists).
`<item>/history.md` (template `${CLAUDE_PLUGIN_ROOT}/templates/item/history.md`) is an append-only ledger: one section per iteration with scope, plan file, PRs, delivered, spec decisions, left-out/next. plan.md and spec.md describe the **current** iteration only.

## Preconditions
- New iteration: the item folder has a `plan.md` with `phase: done` (or delivery is started on an item whose previous run is done / merged). Do not resume it.
- Otherwise (no `plan.md` yet, or `plan.md` with a phase other than `done`, including an unfinished iteration N ≥ 2): archive nothing and finish at once with `same-iteration`. When there is no `history.md`, the planning step creates it as `## Iteration 1 — <date> — in progress` once plan.md is written.

## Execution
1. Read `history.md` (create `## Iteration 1` from plan.md `pr:` and `git log` if it is missing), the spec.md headings and plan.md `## Deviations`.
2. Ask the user one question: what is the new scope (issue change, extra ask)? Default to the delta only.
3. Archive the old plan: `cp <item>/plan.md <item>/plan-iter<N-1>.md` (never `mv`). If `<item>/runs/` exists, move it: `mv <item>/runs <item>/runs-iter<N-1>` so the new iteration starts with a clean `runs/` folder.
4. spec.md: add a dated `## Update <date>` under `## Source` for the scope change; add or amend `## Decisions` lines tagged `(it<N>)`. Never delete earlier decisions; mark replaced ones `superseded in it<N>`.
5. history.md: close nothing old; add `## Iteration N — <date> — in progress` with why scope grew and the delta scope.
6. The previous `S clear` unbound every repo, so the new iteration needs its workspace and plan again, covering only the delta. Reference what iteration N-1 already delivered instead of repeating it.

## Exit Criteria
- For `new-iteration`: previous plan archived as `plan-iter<N-1>.md`, `runs-iter<N-1>/` moved (if `runs/` existed), spec.md and history.md updated. For `same-iteration`: nothing changed.
- Exit outcomes:
  - `new-iteration` — archive and ledger done; the caller plans the delta.
  - `same-iteration` — nothing to archive; the current iteration continues.
  - `cancelled` — the user gave no new scope.
