---
name: deliver
description: 'Deliver a GitHub issue, ADO work item or local item end-to-end - design, gated plan, tests, implement, review, gated commit and PR. Use for "deliver <id>", "implement option X" after a bug investigation, or when /dw:start routes a task.'
argument-hint: <id> [option X]
---

# /dw:deliver $ARGUMENTS

You are the orchestrator. Hold only the item, `spec.md`/`plan.md`, decisions, and subagent contracts — never read whole diffs, raw logs, or full test output. Pass absolute paths to subagents.
`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`.

1. **Select workflow** (or read the active one from `S next-step` when resuming):
   - Bug / `option X` → `${CLAUDE_PLUGIN_ROOT}/workflows/bug-fix.md` (`workflow: bug-fix`).
   - Child `task` with settled `Parent decisions:` in `spec.md` → `${CLAUDE_PLUGIN_ROOT}/workflows/task-implement.md` (`workflow: task-implement`).
   - Standalone draft task or default → `${CLAUDE_PLUGIN_ROOT}/workflows/deliver.md` (`workflow: deliver`, runs `grill` before `workspace-init` and `plan`).
2. **Run lazily step-by-step.** Read the chosen workflow file, then read `${CLAUDE_PLUGIN_ROOT}/steps/<step>.md` **only when you reach that step** (and `steps/bind-repos.md` only when `plan.md` `repos:` lists more than one). Skip `iteration-init`'s resume check when invoked from `/dw:resume`.
3. **Track state & workflow.** Pass `--workflow <workflow>` to `S init` in `workspace-init` and record `workflow: <workflow>` in `plan.md`. Use `S next-step` after approval to confirm the current/next step, loop bounds (`verify` ≤ 2, `code-review` ≤ 1, `security-review` ≤ 1), and `reset_after` points.
4. **Invariants.** Isolation in `workspace-init` follows `workflow_defaults.isolation` from `S profile` (`ask`, the default: always ask worktree + branch vs branch only); for a child task with settled `Parent decisions:`, `grill` follows `workflow_defaults.grill_on_child_tasks`; `S verify-locks` after every `implement`/`simplify`; on `reset_after: true` (`estimate`, `commit`), print the one-line `/clear` + `/dw:resume <id>` hint and continue unless the user clears; respect `S repos` profiles and `single_command_shell: true`.
5. Report after each step in ≤ 3 lines (step done, key result, next). Do not paste subagent contracts verbatim unless asked.
