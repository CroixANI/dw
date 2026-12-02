---
name: deliver
description: 'Deliver a GitHub issue, ADO work item or local item end-to-end - design, gated plan, tests, implement, review, gated commit and PR. Use for "deliver <id>", "implement option X" after a bug investigation, or when /dw:start routes a task.'
argument-hint: <id> [option X]
---

# /dw:deliver $ARGUMENTS

You are the orchestrator. Hold only: the item, `spec.md`/`plan.md`, decisions, and subagent **contracts**. Never read whole diffs, raw logs or full test output — subagents do. Pass them paths, not contents.
`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`. Atomic step procedures live in `${CLAUDE_PLUGIN_ROOT}/steps/<name>.md`; read a step file only when you reach it, and `bind-repos.md` only when `plan.md` `repos:` lists more than one. Run state exists only after `workspace-init` (`S init`); do not call `S set-phase` before that.

**Repo-instruction precedence.** Invoking `/dw:deliver` (or `/dw:start` routing here) does *not* choose a worktree: `workspace-init` always asks "worktree + branch or branch only". If the user picks a worktree, that is the explicit request, even when the repo's `CLAUDE.md` says to create worktrees only on request. The command is also the explicit request for dw's own commit/PR flow (`/dw:commit`, `/dw:pr`) instead of any other commit or PR helper the repo documents. Outside a dw item the repo rules apply unchanged.

| Step | Phase (`S set-phase`) | Who | Reads → writes | Procedure |
|---|---|---|---|---|
| `iteration-init` | — | you | read `<item>/history.md` if it exists. Item folder has `plan.md` with `phase: done` → **new iteration** (automatic, no resume). Else `S find --id <id>`: if a worktree exists → `/dw:resume <id>` instead (skip this check when invoked by `/dw:resume`) | `${CLAUDE_PLUGIN_ROOT}/steps/iteration-init.md` |
| `grill` | (no state yet) design — task/feature; bug only if a real design choice | `/dw:grill` + researcher | `spec.md` Source (+ `outcomes.md`) → `spec.md` decisions (`status: agreed`) | `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` |
| `workspace-init` | — | you | **ask**: worktree + branch, or branch only (`worktree` skill) → create → `S init ...` (no `plan.md` yet, so the edit guard blocks code edits) | `${CLAUDE_PLUGIN_ROOT}/steps/workspace-init.md` |
| `plan` | `plan` → `approved` | you, **plan mode**; `ExitPlanMode` = **gate 1** | `spec.md` → plan → `plan.md` from `${CLAUDE_PLUGIN_ROOT}/templates/item/plan.md` (`phase: plan`) + `history.md` → `S set-phase approved` | `${CLAUDE_PLUGIN_ROOT}/steps/plan.md` |
| `bind-repos` | — | you | only when `plan.md` `repos:` lists more than one: find, create (ask worktree or branch per repo) and `S bind-repo` the other repos | `${CLAUDE_PLUGIN_ROOT}/steps/bind-repos.md` |
| `estimate` | — | complexity-estimator (haiku, read-only) | approved `plan.md` + `spec.md` → `<item>/estimate.json` (size, drivers, ambiguity; used only by `/dw:usage`). Context reset point 1 after this | `${CLAUDE_PLUGIN_ROOT}/steps/estimate.md` |
| `red-tests` | `tests` (`test-first` only) | test-author — **red step** | `plan.md` → failing tests → `S lock-tests <files>` | `${CLAUDE_PLUGIN_ROOT}/steps/red-tests.md` |
| `implement` | `implement` | implementer (build only) | `plan.md` (+locked tests) → diff → `S verify-locks` | `${CLAUDE_PLUGIN_ROOT}/steps/implement.md` |
| `simplify` | `simplify` | simplifier (fresh) | diff + `plan.md` → smaller diff → `S verify-locks` | `${CLAUDE_PLUGIN_ROOT}/steps/simplify.md` |
| `code-first-tests` | `tests` (`code-first` only) | test-author `code-first` | `plan.md` + diff → passing tests (on `PROD_BUG` → back to `implement`) | `${CLAUDE_PLUGIN_ROOT}/steps/code-first-tests.md` |
| `verify` | `verify` | test-runner — **the pre-commit run** | `plan.md` Proof → `<item>/runs/verify-<n>.md` + short status (`PASS` / `FAIL` / `ERROR`) | `${CLAUDE_PLUGIN_ROOT}/steps/verify.md` |
| `code-review` | `review` | code-reviewer (fresh) + researcher | diff + `plan.md`/`spec.md` + `REVIEW.md` → `<item>/runs/review-ledger.md` (`CLEAN` / `FIX_NEEDED` / `ESCALATE` / `NOT_REVIEWED`) | `${CLAUDE_PLUGIN_ROOT}/steps/code-review.md` |
| `commit` | `commit` → `pr` | `/dw:commit` — **gate 2**, then `S release-locks`, then `S set-phase pr` | → commit (context reset point 2 after this) | `${CLAUDE_PLUGIN_ROOT}/steps/commit.md` |
| `pr` | `pr` | `/dw:pr` — **gate 3** | → PR(s), `plan.md` `pr:`/`prs:`, `history.md` | `${CLAUDE_PLUGIN_ROOT}/steps/pr.md` |
| `pr-sweep` | `sweep` | `/dw:pr-sweep` | one cycle over failing checks & unresolved PR threads | `${CLAUDE_PLUGIN_ROOT}/steps/pr-sweep.md` |
| `close` | `done` | you | close `history.md`, `S set-phase done`, `S clear` (asks), `worktree` Close, `S archive --id <id>` | `${CLAUDE_PLUGIN_ROOT}/steps/close.md` |

## Rules that matter most
- **Test mode** (record in `plan.md` with a one-line reason): bug → `test-first` (failing repro test). Task/feature → `test-first` when acceptance criteria are concretely testable, else `code-first`. If unclear, ask the user one question.
- **Tests run at two points only.** (a) The red step (`red-tests` / `code-first-tests`): `test-author` runs its new tests once. (b) Before the commit: `test-runner` runs the plan's Proof once (`verify`), and once per fix batch. Implementer and simplifier only build; hooks deny test commands (the repo profile's `test_command_pattern`) for them.
- **Locks hold.** After every `implement` / `simplify` run, `S verify-locks` runs. Non-zero exit → stop and show the user; gate 2 also refuses to commit until the locked tests are restored or the user unlocks them.
- **Context resets:**
  - After `estimate`: tell the user in one line: "Plan approved and recorded. Recommended: `/clear`, then `/dw:resume <id>`; the run continues from plan.md with a fresh context." Continue unless the user clears; never wait for an answer.
  - After `commit` (and `S release-locks` + `S set-phase pr`): tell the user in one line: "Committed. Recommended: `/clear`, then `/dw:resume <id>` for the PR." Continue unless the user clears.
  - Anything a later step needs must be in `spec.md`/`plan.md`/`history.md`, never only in the chat.
- **Fix loop (`verify → implement`, max 2 cycles):** `verify` returns `PASS`, `FAIL(report)`, or `ERROR(reason)`. On `FAIL`: run `S bump-fix-cycles`; if > 2 → stop and escalate to the user with the `runs/verify-*.md` reports (read them only now). Else run `implement` in fix mode (`failures_file` = that report; tests stay locked; do not read or retell failures) → `verify` again. One `verify` run bumps the counter at most once regardless of repo count. `ERROR` (build/infra) is not a fix cycle — escalate directly.
- **Review loop (`code-review → implement → verify(only) → rereview`, max 1 cycle):** `code-review` triages every Important finding into `<item>/runs/review-ledger.md`. On `FIX_NEEDED(fix_ids, affected_tests, base_sha, ledger)`: run `implement` in `review_fixes` mode (smallest fix + `git diff --shortstat` check) → `verify` with `only: affected_tests` → `code-review` with `rereview: true` once. On `ESCALATE` or `NOT_REVIEWED`: stop and involve the user; never commit past an open Important finding or missing `verdict:`.
- **Repo profile:** `S repos` lists primary + bound repos with base branch, gh repo, stacks and profile commands (`build_cmd`, `test_cmd`, `test_filter_hint`, `lint_cmd`, `format_cmd`, `copy_untracked`, `single_command_shell`). Hand subagents their repo's entry; never assume a stack.
- **Several repos:** run `implementer`, `simplifier`, `test-author` and `code-reviewer` once per repo with changes and hand each only its own repo's `path`, `base` and profile; `test-runner` takes all repos; `commit` and `pr` are per repo. Never edit a repo that is not bound.
- **Plan drift:** when an `implementer` contract reports `plan_deviations`, update `plan.md` `## Deviations` (and Files/Order) before moving on.
- **Gates** are hook-enforced; when a prompt appears, give the user the one-line context they need to decide (what, why, evidence). Plan approval happens **once**, at `ExitPlanMode`; a hook records it, so `S set-phase approved` asks again only if plan mode was skipped or `plan.md` differs from the approved plan text.
- **Subagent paths are absolute.** Always pass `item_dir` (outside the worktree when one is used) plus `plan`/`spec` as absolute paths. Subagents read the item folder in place; never copy it into the worktree.
- **Shell shape:** when the repo profile has `single_command_shell: true`, keep every Bash command single (no `&&`, `||`, pipes, redirects, `git -C`) and pass that rule to subagents.

Report after each phase in ≤ 3 lines (phase done, key result, next). Do not paste contracts verbatim unless asked.
