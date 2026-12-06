---
step: commit
summary: Create a scoped commit per changed repo (Gate 2) using the commit-message template and release test locks
phase: commit
agents: []
reads: [plan.md, spec.md, runs/verify-<n>.md, runs/review-ledger.md, runs/security-ledger.md]
writes: [git commit, <git-dir>/dw/tests-locked.json]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).
For a `dw` item this replaces any other commit helper the repo documents (the user chose the `dw` flow). If the repo's `CLAUDE.md` defines a commit-message convention (for example Conventional Commits), follow it and keep the issue ref.

## Preconditions
- You are in the item's worktree (or the bound repo's checkout you were given), not on a protected branch (`dw-state.js status` + `plan.md`).
- `test-runner`'s last result (this repo's block, with several repos) is `PASS` (or the user explicitly accepted otherwise in the conversation), and neither `code-review` nor `security-review` (when it ran) has an open Important finding. Exception: the optional red-test-only commit during `red-tests` does not require `PASS`/review preconditions and leaves test locks in place.
- If any precondition is missing, say what is missing and return `BLOCKED(reason)`.

## Execution
1. **Set phase:** run `S set-phase commit` only when the current phase is earlier than `commit` (skip at `phase: tests` for the optional red-test-only commit, and skip at `phase: pr` or `sweep` when committing PR fixes).
2. **Which repo:** one commit per repo. With a multi-repo item, run this procedure once for each checkout from `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" repos` that has changes (`git status --short` there), each on its own item branch; the message uses the same summary and ref, and the body names the repo's part. Shell in a bound repo: `worktree` skill "Running commands in a bound repo".
3. **Scope:** run `git status --short`. Stage only files that belong to the plan (`git add <paths>`, never `git add .` / `-A` blindly). Never stage the item folder, `.claude/settings.local.json`, `pr-body.md`, files from the profile's `copy_untracked`, or scratch/debug files. Unexpected files → ask the user.
4. **Message** from `${CLAUDE_PLUGIN_ROOT}/templates/git/commit-message.txt`:
   - Subject: `<imperative summary> (#<n>)` for a GitHub item, `AB#<n> <imperative summary>` for an ADO item (tracker from `spec.md`), no ref for a local item.
   - Body: 1–3 lines explaining what and why.
   - Trailer: `Co-Authored-By` with the current model.
   - Write the message to a temp file in the scratchpad and commit with `git commit -F <file>` (avoids quoting issues; one command).
5. **Gate 2:** the hook asks the user. Before committing, show in ≤ 6 lines: files, test line, review verdict, and subject.
   - If Gate 2 denied the commit because a locked test changed, stop and show the user the file (`LOCK_VIOLATION`); never restore or edit it yourself.
6. **Release the test lock** (`test-first` items; with several repos run once after the last repo's commit): `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" release-locks`. It succeeds only from phase `commit` on and only when locked tests are committed unchanged (a repo whose tests are not committed yet is listed as `pending` and keeps its lock; for the optional red-test-only commit at phase `tests`, refusal is expected — leave the lock). If it refuses unexpectedly, say why and leave the lock.
7. **Constraints:** one logical change per commit. Never amend or rewrite pushed history without explicit approval. Never use `--no-verify`. Do not push (pushing belongs to `pr`, Gate 3).
8. **Output:** report short SHA, subject, and file count per committed repo.

## Exit Criteria
- Every changed repo has a scoped commit and `S release-locks` succeeded (when applicable).
- Exit outcomes:
  - `COMMITTED(commits)` — commits created (and locks released for `test-first` items).
  - `LOCK_VIOLATION(files)` — Gate 2 denied the commit because a locked test was modified.
  - `BLOCKED(reason)` — missing preconditions, protected branch, unexpected files, or user declined Gate 2.
