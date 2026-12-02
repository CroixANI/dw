---
name: start
description: 'Start work on a GitHub issue, an Azure DevOps work item (number, AB#id or URL) or a free-text idea - creates the item folder and spec.md, then routes by type. Use when the user says "start", "work on", "pick up" or pastes an issue or work item.'
argument-hint: <number | #number | AB#id | issue or work item url | free text>
---

# /dw:start $ARGUMENTS

You are the orchestrator: keep your context small. Read the item yourself (one call); delegate anything big.
`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`.

1. **Repo profile.** Run `S profile`. Skip this step when `has_repo_profile` is `true` (the repo has `.claude/dw.yaml`, `.yml` or `.json`) or `workflow_defaults.prompt_setup_repo` is `false`. Otherwise say once that `/dw:setup-repo` can record its build/test/lint commands (built-in presets and the generic fallback work without it) and ask one `AskUserQuestion` (Set up now / Later). On "Set up now" invoke `dw:setup-repo` via the Skill tool, then continue here.
2. **Intake.** Read `${CLAUDE_PLUGIN_ROOT}/steps/intake.md` and execute it with `$ARGUMENTS` to resolve the item, map its type (`epic`, `feature`, `task`, `bug`), create the item folder, write `spec.md` (`## Source`), and inherit `Parent decisions:`. Intake applies the configured `workflow_defaults.free_text_tracking`, `ado.default_work_item_type`, `ado.parent_id` and `github.default_labels` without asking. Stop if intake exits with `cancelled` or `unreachable`.
3. **Already delivered or in progress?**
   - If `<item folder>/plan.md` has `phase: done`, this is a new iteration: skip the resume question and route as usual (task → `dw:deliver`, which runs `iteration-init`; bug/feature → read `history.md` first).
   - Otherwise, if `<item folder>/plan.md` exists, or `S find --id <id>` returns a worktree, ask one `AskUserQuestion` ("Resume `<ref>`?": Yes, resume (Recommended) / Not now); on Yes invoke `dw:resume` via the Skill tool instead of starting over.
4. **Route to workflow.** Check `S workflows` if needed, state the chosen workflow and why in one line, then **invoke the runner skill yourself with the Skill tool** (args = `<id>`). Never end the turn asking the user to type `/dw:...`.
   | Type (GitHub / ADO) | Workflow | Runner skill |
   |---|---|---|
   | `epic` (ADO `Feature`/`Epic`, GH `epic` or parent with sub-issues) | `feature-plan` | `dw:split` — chain immediately (read-only / Gate 4 creates) |
   | `feature` (ADO `PBI`/`User Story`/`Requirement`/`Issue`, GH `feature`/`enhancement`) | `pbi-refine` | `dw:scope` — chain immediately; hands off `single-task` to `deliver` |
   | `bug` (ADO `Bug`, GH `bug`) | `bug-investigate` | `dw:investigate` — chain immediately (read-only); option selection chains into `bug-fix` |
   | `task` (ADO `Task`, GH `task`) | `task-implement` (or `deliver` if standalone draft task without settled parent decisions) | `dw:deliver` — ask **one** `AskUserQuestion` first ("Start delivery of `<ref>`?": Yes, start (Recommended) / Not now); on Yes invoke `dw:deliver` |

Do not create worktrees or edit code in this skill itself; the routed workflow does that behind its own gates. Folder layout and file roles: `references/item-folder.md`.
