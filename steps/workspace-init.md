---
step: workspace-init
summary: Resolve worktree vs branch isolation (configured or asked), create the item branch or worktree, and bind run state with dw-state.js init
phase: null
agents: []
reads: [spec.md]
writes: [<git-dir>/dw/item.json]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the worktree once it exists).
Follow the `worktree` skill conventions for naming, isolation prompts, `copy_untracked`, and checkout creation.

## Preconditions
- `spec.md` exists in the item folder (`<item>`, outside the main checkout in the research root).
- The session is not already inside another item's worktree (if it is, stop and tell the user to start a new session).
- **Repo-instruction precedence:** invoking `/dw:deliver` (or `/dw:start` routing here) does *not* by itself choose a worktree. Only a configured `workflow_defaults.isolation: worktree` (the user's standing answer) or the user picking *worktree + branch* is that explicit request, even when the repo's `CLAUDE.md` says to create worktrees only on request.

## Execution
1. **Compute names** (never guess):
   - Branch from `${user_config.branch_template}` (default `{prefix}/{id}-{slug}`): `prefix` is `fix` for a bug (or a task whose parent issue is a bug), else `feature`.
   - Worktree folder: `<worktree root>/<id>-<slug>` outside the main checkout (`${user_config.worktree_root}`, or `<parent of main checkout>/<repo>-worktrees`).
2. **Isolation:** read `workflow_defaults.isolation` from `S profile`.
   - `worktree` or `branch`: use it directly with the computed names; no `AskUserQuestion`. Say so in one line.
   - `ask` (default): one `AskUserQuestion` with two questions, every item, never remembered:
     - Isolation: `Worktree + branch` or `Branch only`.
     - Names: computed branch (+ worktree folder when a worktree is chosen); "Other" overrides.
3. **Create or reuse the checkout** (one git command per Bash call; base branch and `copy_untracked` from `S profile`):
   - **Worktree + branch:** `git fetch origin <base>`; reuse an existing worktree for `<branch>` (reporting dirty/unpushed state) or `git worktree add "<path>" <branch>` (if branch exists) or `git worktree add -b <branch> "<path>" origin/<base>`. Copy each existing `copy_untracked` file from the main checkout into `<path>` (never commit them). Call `EnterWorktree` with `path: <path>`. Print without blocking: ``Rename this session for /resume: `/rename <branch>` ``. If `git worktree add` fails, stop and show the error — never silently fall back to the main checkout.
   - **Branch only:** verify `git status --short` is clean (never stash or discard for the user), `git fetch origin <base>`, `git switch -c <branch> origin/<base>` (or `git switch <branch>` if it already exists, reporting its state). Skip `EnterWorktree` and the `/rename` hint.
4. **Bind run state** inside the checkout:
   `S init --id <id> --type <type> --tracker <github|ado|local> [--workflow <workflow>] [--source-url <url>] --item-dir "<item>"`
   (tracker and source URL from `spec.md`; `<item>` stays in the research root and is accessed by absolute path).
5. The checkout is bound before planning so plan mode can run in it and approval can be recorded against the item. Until `phase: approved`, the edit guard blocks code edits there (no `plan.md` = not approved).

## Exit Criteria
- Checkout is on the item branch (in its own worktree or the main checkout) and `S init` succeeded.
- Exit outcomes:
  - `READY(worktree, branch, base)` — workspace created/reused and bound.
  - `CANCELLED` — user cancelled at the isolation prompt.
  - `ERROR(reason)` — dirty checkout, another item already bound, or git worktree/branch creation failed.
