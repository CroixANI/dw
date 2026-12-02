---
step: plan
summary: Draft the implementation plan in plan mode (Gate 1), write plan.md and history.md, and transition to phase approved
phase: plan
agents: [researcher]
reads: [spec.md, outcomes.md, history.md]
writes: [plan.md, history.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the item's bound checkout).

## Preconditions
- The item checkout is bound (`S init` has run) and `spec.md` exists (`status: agreed` for tasks/features, or a chosen fix option in `outcomes.md` for bugs).
- For a new iteration (N ≥ 2), `iteration-init` has already archived the previous plan and updated `spec.md` and `history.md`.

## Execution
1. Enter plan mode (`EnterPlanMode`, or ask the user to press Shift+Tab).
2. Build the plan from `spec.md` (or the chosen bug fix option) in the body structure of `${CLAUDE_PLUGIN_ROOT}/templates/item/plan.md`:
   - **Files that change** and **Order of work** (bar: an engineer who never saw the conversation could implement it from the plan alone).
   - **Risks:** what could break, riskiest change, rejected options.
   - **Proof:** exact test commands from the repo profile's `test_cmd` / `test_filter_hint` plus new tests and any manual check.
   - **Test mode** (recorded with a one-line reason): read `workflow_defaults.default_test_mode` from `S profile`. `test-first` or `code-first`: use it without asking (reason: configured default; the user can still change it at Gate 1). `ask` (default): bug → `test-first` (failing repro test); task/feature → `test-first` when acceptance criteria are concretely testable, else `code-first`. If unclear, ask the user one question.
   - **PR split** (single PR or stacked).
   - **`## Repos` (mandatory):** one line per repo the item edits (`api: ...`, `web: ...`) and `repos: [..]` in the frontmatter. Decide it before `ExitPlanMode` from the spec and one `researcher` lookup (run by you), never guess; one repo is the normal case. A repo that turns up later and is not in `repos:` needs a plan.md edit and a new gate-1 approval before any edit there. Group Files and Proof per repo, each with that repo's own commands.
3. Present the plan with `ExitPlanMode`. **That approval is Gate 1.** The `plan-approved` hook records it in `<git-dir>/dw/plan-approval.json`.
4. Write `<item>/plan.md`: the frontmatter from `${CLAUDE_PLUGIN_ROOT}/templates/item/plan.md` (`phase: plan`, `worktree`/`branch`/`base` filled for the primary repo) followed by **exactly the plan text approved** in plan mode. The hook compares the two (whitespace aside); any difference makes `set-phase approved` ask again.
5. **History:** on the first iteration (when `<item>/history.md` does not exist), create `<item>/history.md` from `${CLAUDE_PLUGIN_ROOT}/templates/item/history.md` with `## Iteration 1 — <date> — in progress` (scope, plan, PRs empty). Later iterations are already appended by `iteration-init`.
6. Run `S set-phase approved`. With a recorded approval it does not prompt; if plan mode was skipped, the hook asks the user to approve `plan.md` instead. Never move from `plan` to any later phase other than `approved` (the script refuses, the hook asks).

## Exit Criteria
- `<item>/plan.md` is written, `<item>/history.md` exists, and `S set-phase approved` succeeded.
- Exit outcomes:
  - `APPROVED(plan_path, repos, test_mode)` — plan approved (Gate 1) and phase is `approved`.
  - `CANCELLED` — user rejected the plan or cancelled before approval.
