---
step: bind-repos
summary: Locate, create, and bind secondary repo checkouts when plan.md lists more than one repo
phase: null
agents: []
reads: [plan.md]
writes: [<git-dir>/dw/item.json]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary checkout).

**Multi-repo items (for example `api` + `web`).** Each repo has its own profile (base branch, gh repo, test files and commands; `S repos` prints them). The checkout where `S init` ran is the primary; the others are bound here, and then every later build, verify, review, commit and PR action runs **once per repo that has changes**, with that repo's `path`, `base` and profile from `S repos` (shell commands in a bound repo: `worktree` skill "Running commands in a bound repo"). `plan.md` (so the phase) and `spec.md` are shared; test locks and the plan-approval record are per checkout. `plan.md` `worktree`/`branch`/`base` describe the primary repo only.

## Preconditions
- `plan.md` is approved (`phase: approved`) and has `repos:` in its frontmatter.
- If `repos:` lists only one repo (the normal case), do nothing and return `SINGLE_REPO`.

## Execution
### Bind the other repos
For each repo in `plan.md` `repos:` other than the primary (`S repos` shows the primary):
1. **Find its main checkout:** a sibling folder of the primary's main checkout (a main checkout, not a linked worktree) whose `git remote get-url origin` ends in that repo's name, case-insensitive; if none or ambiguous, ask once for the path.
2. **Isolation:** read `workflow_defaults.isolation` from `S profile --repo "<its main checkout>"`. `worktree` or `branch`: use it directly, no question. `ask` (default): run the worktree-or-branch `AskUserQuestion` for that repo (`worktree` skill, scoped to the repo; never reuse the primary's answer silently). Copy `branch` from `plan.md` frontmatter verbatim so both repos carry the same branch name; if that branch already exists in the other repo, reuse it only when it has no unrelated commits, else ask. Mixed modes are fine (for example `api` worktree, `web` branch only).
3. **Create the checkout** with plain git (`git worktree add -b` or `git switch -c` from `origin/<that repo's base branch>`). If that repo's `copy_untracked` (from `S profile --repo "<checkout>"`) lists files and a new worktree was created, copy each from its main checkout per the `worktree` skill (never commit them).
4. **Bind:** run `S bind-repo "<checkout>"` from the primary checkout. It refuses protected branches and checkouts bound to another item.
5. If any checkout cannot be created or bound, stop and tell the user — never edit that repo from the primary's worktree.
6. Report `S repos` as one line per repo. Hooks now treat all bound checkouts as part of the item (plan gate, protected branches, locks, per-repo test files).

## Exit Criteria
- Every secondary repo listed in `plan.md` `repos:` is created on the item branch and bound via `S bind-repo`.
- Exit outcomes:
  - `BOUND(repos)` — all secondary repos bound and reported via `S repos`.
  - `SINGLE_REPO` — `plan.md` lists only the primary repo; nothing to bind.
  - `ERROR(reason)` — a secondary repo could not be located, created, or bound.
