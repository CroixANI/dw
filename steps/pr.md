---
step: pr
summary: Push the item branch and open or update a pull request or gh stack (Gate 3), cross-link multi-repo PRs, and record URLs in plan.md and history.md
phase: pr
agents: [researcher]
reads: [spec.md, plan.md, history.md, runs/verify-<n>.md]
writes: [plan.md, history.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout).
Repo and base per checkout: `gh_repo` and `base` from `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" repos` (derived from `origin`, so github.com and GitHub Enterprise both work). **With several bound repos, run the inspect/body/push/PR sequence once per repo that has commits** (from that repo's checkout, its own `--repo` and base), then cross-link the PRs: open the primary repo's PR first, then the other, then `gh pr edit` the first body to add the sibling link. Shell in a bound repo: `worktree` skill "Running commands in a bound repo". Run `gh` from the **Bash** tool so any repo hook that reacts to `gh` output sees it.

## Preconditions
- Commits exist ahead of `origin/<base>` in at least one bound repo and the working tree is clean (or user explicitly accepted dirty files).
- For stacked PRs (`plan.md` `## PR split` says stack, or `--stack` is given), follow `${CLAUDE_PLUGIN_ROOT}/skills/pr/references/stacked.md` for the push and PR creation sequence.

## Execution
1. **Set phase:** run `S set-phase pr` (if the current phase is earlier than `pr`; keep `sweep` if already sweeping).
2. **Inspect** (one command each):
   - `git status --short`
   - `git branch --show-current`
   - `git log --oneline origin/<base>..HEAD`
   - `gh pr list --repo <gh_repo> --head <branch> --json number,url,state --jq ".[]"`
   - If `plan.md` `## PR split` says stack or `--stack` is passed, follow `${CLAUDE_PLUGIN_ROOT}/skills/pr/references/stacked.md` instead of the single-PR body/push flow below.
3. **Draft body** from `${CLAUDE_PLUGIN_ROOT}/templates/git/pr-body.md`, written to the scratchpad (not the repo). Match the style of recent merged PRs in the repo if there are any (`gh pr list --state merged --limit 3`):
   - **Sources:** `spec.md` (`## Source`: issue URL, parent, links; `## Decisions`: motivation), `plan.md` (scope, Proof, `## Deviations`), `git diff origin/<base>...HEAD --stat` plus a skim of the diff for concrete names. If parent or design links are missing from `spec.md`, invoke `researcher` for one read-only lookup. Never invent links.
   - **Header line:** `Closes #<n>` for a GitHub item (`Refs #<n>` when this PR is only one of several for the issue); `[AB#<n>](<work item url>)` for an ADO item (never a bare `#<n>`, and `Fixes AB#<n>` only when the user asks to close on merge), per `ado-conventions`; no tracker line for a local item. Append parent and design-note links (drop segments that do not exist). If the repo's `CLAUDE.md` or a companion plugin requires the ref in the PR title too, put it there as well.
   - **Title:** `<Area>: <summary>` where the summary says why it matters, not what was touched (`BAD Routing: add fallback branch to RouteResolver` · `GOOD Routing: calls no longer drop when the preferred queue is full`).
   - **Why** (before What): one short paragraph starting from the problem in plain words, then the risk or invariant, then why now. Not bullets, never an inventory of edits.
   - **What:** bullets leading with a bold component and concrete identifiers/names/ordering/failure behaviour. Add `Not changed:` when a reviewer might wonder, and a `Proof:` bullet with one line of what was **observed in this run** (repro test red → green, test-runner result per repo, format/lint, manual UI check), never "should work". Sources: `test-author` contract, `runs/verify-*.md`, `plan.md` `## Proof`. Describe the final state of the branch, not the history of the work. No files-changed list, no separate test-plan checklist.
   - **Mermaid diagram** at the end of What (no caption) only when the change has routing/decision logic, several interacting components, a changed sequence/lifecycle, or a state machine. Skip for refactors, renames, test-only, config-only, and single-function fixes. Use `flowchart LR` / `sequenceDiagram` / `stateDiagram-v2`, ≤ 10 nodes, quoted labels (`A["text"]`), `<br/>` line breaks, no parentheses/brackets/colons outside quotes; parse-check with `mmdc` if installed.
   - **Footer:** `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
   - On a body edit, regenerate the whole body from the same sources instead of patching it.
4. **Gate 3.** First re-read title, body, and any attachment for secrets and private data (tokens, keys, connection strings, internal URLs, customer or personal data); remove them. Show title, body summary, whether a diagram is included, and commit list (≤ 8 lines). Then:
   - `git push -u origin <branch>`
   - New PR: `gh pr create --repo <gh_repo> --base <base> --head <branch> --title "<Area>: <summary>" --body-file <tmp> [--draft]`
   - Existing PR: `gh pr edit <n> --repo <gh_repo> --body-file <tmp>` only if the description must change.
   - Verify URL: `gh pr view <n> --repo <gh_repo> --json url,number --jq .url`.
5. **Record & cross-link:**
   - Save the primary repo's PR URL in `plan.md` `pr:`, every PR as `<repo>#<n> <url>` in `plan.md` `prs:`, and append each (repo/layer, state) to the current iteration's `PRs:` in `<item>/history.md`.
   - With a second repo, put the sibling PR in the body header (`Also: <repo>#<n>`) and back-fill the first PR once the second exists (`gh pr edit <n> --repo <gh_repo> --body-file <tmp>`, regenerated from sources).
   - The header ref (`Closes #<n>` / `AB#<n>`) is the only tracker linkage — do **not** post a comment on the issue or work item.
6. **Output:** PR URL(s), base/head, draft or not, stack position if any. Ask before enabling auto-merge (`gh pr merge --squash --auto`, gated).

## Exit Criteria
- Branch(es) pushed, PR(s) created or updated (and cross-linked for multi-repo), and URLs recorded in `plan.md` and `history.md`.
- Exit outcomes:
  - `PR_READY(prs)` — all PRs created/updated and recorded.
  - `BLOCKED(reason)` — missing commits, secrets/data issue unresolved, or user declined Gate 3.
