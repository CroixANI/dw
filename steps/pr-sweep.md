---
step: pr-sweep
summary: Run one cycle over a dw PR's failing CI checks and unresolved review threads - classify, fix as one batch, push, and reply
phase: sweep
agents: [test-author, implementer, test-runner, researcher]
reads: [plan.md]
writes: [source files, tests, git commit]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).
One cycle per invocation; the user can repeat it or run it under `/loop`. Never hand the PR to another tool that pushes or resolves threads on its own from here.

## Preconditions
- An open PR exists (passed via PR number argument, or listed in `plan.md` `prs:` / `pr:`).
- The session is in the item's worktree (`/dw:resume <id>` if not).

## Execution
1. **Set phase:** run `S set-phase sweep` (if not already `sweep`).
2. **Locate & sync:** resolve the target PR(s) from arguments or `plan.md` `prs:` (falling back to `pr:`); a multi-repo item sweeps each PR in turn. Each PR's repo and checkout come from `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" repos` (matching `gh_repo`). Run `git pull --ff-only` in that repo's checkout (`worktree` skill "Running commands in a bound repo"); if it fails (diverged branch), stop and return `BLOCKED(diverged)`.
3. **Collect** (compact, `--json` + `--jq` only):
   - Failing checks: `gh pr checks <n> --repo <gh_repo of that PR> --json name,state,link --jq '.[] | select(.state != "SUCCESS")'`
   - Unresolved review threads: run the GraphQL query from `${CLAUDE_PLUGIN_ROOT}/skills/pr-sweep/references/queries.md` (`reviewThreads` where `isResolved == false`: id, path, line, author, first comment body).
4. **Classify** each item and show the table to the user:
   - **Must fix** — correctness, reliability, security, failing tests/checks.
   - **Optional** — style, non-blocking refinement (fix only if the user picks it).
   - **Invalid** — misunderstanding / not applicable (draft a short, polite reply with the reason).
   - Mark each Must-fix/Optional item as **code** or **test** (the comment asks to add, change, or fix a test). Low confidence → ask the user before changing code.
5. **Fix as one batch** (skip if no Must-fix or chosen Optional items):
   - `test` items → agent `test-author` (`mode: code-first`, the comments as the fix list, and the PR's repo entry from `dw-state.js repos` as `repo`). If `dw-state.js status` still shows a test lock, run `S release-locks` first; if it refuses, ask the user to run `/dw:unlock-tests <reason>` — never work around a lock.
   - `code` items → agent `implementer` with the list (+ chosen Optional items). Skip `implementer` when the batch has only `test` items.
   - Failing CI check you cannot reproduce locally: summarize `gh run view <id> --repo <gh_repo> --log-failed` in one `researcher` call (never `log-analyst`); do not read it raw.
   - Run `test-runner` **once** for the batch (`only:` affected tests) → `/dw:commit` (Gate 2) → `git push` (Gate 3).
6. **Reply & resolve:** reply to each addressed thread (what changed + short SHA) and resolve **only** threads you fixed — GraphQL mutations are Gate 3. Never resolve a human reviewer's thread you only replied to; let them resolve.
7. **Report:** new items, classification counts, fixes + SHA, test line, replies posted, remaining blockers, and whether the PR is now waiting only on approval.
8. When the PR is merged (or the user says they are done), offer once: "Collect usage stats for <ref>? (`/dw:usage`)".

## Exit Criteria
- One full sweep cycle completed for every open PR of the item.
- Exit outcomes:
  - `CLEAN_WAITING` — no failing checks or unresolved items requiring fixes; PR is waiting on approval/merge.
  - `FIXED(sha, replies)` — fixes committed, verified, pushed, and replies posted.
  - `MERGED` — all PRs for the item are merged.
  - `BLOCKED(reason)` — diverged branch, locked tests needing unlock, unresolved question, or gate declined.
