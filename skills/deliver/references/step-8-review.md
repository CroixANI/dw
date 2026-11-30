# /dw:deliver — step 8: review

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the worktree once it exists).

## 8. Review (fresh context)
- `S set-phase review`. Agent `code-reviewer`: `plan`, `spec`, `worktree`, `base`; one call per repo with changes (it reads that repo's own `REVIEW.md`). Merge the findings into one ledger with a repo prefix (`R1 [web]`).
- **No verdict is no approval.** A reply without a `verdict:` line (maxTurns, crash, cut-off output) means *not reviewed*, never clean: rerun once with a narrower scope (`--stat` plus the riskiest files), then ask the user. Never move to step 9 on a missing verdict.
- **Triage every Important finding yourself before any fix.** The reviewer is a fresh model: it can be wrong or over-reach, and each cheap-looking fix grows the diff. Read the cited `path:line` (one `researcher` call if you need more) and record one outcome per R id in the ledger `<item>/runs/review-ledger.md` (per repo: `base_sha` from the contract; per id: outcome, evidence), passed on by path:
  - `fix` — a real defect in the intended case.
  - `disagree` — false positive or misread; evidence is `path:line`, a test or output.
  - `decline` — out of scope, a rare case, extra compatibility or small perf cost (a Nit in REVIEW.md terms); name the follow-up, one line.
  - Never `disagree`/`decline` on your own a finding tagged Security, or one about a topic listed under `## Never dismiss` in the repo's `REVIEW.md` (typical: authorization scope, persisted or wire formats, public API contracts, migrations). Show the user both sides in 2-3 lines and let them decide. Do not agree with a finding just to end the loop.
- **Smallest fix.** Run `git diff --shortstat <base>` first. Implementer gets only the `fix` ids, plus: delete or narrow code before adding a guard/helper/option, fix the case that happened, add no test the plan's Proof does not need. Run `git diff --shortstat <base>` again; if the diff grew, cut first.
- Then `S verify-locks` → test-runner with `only:` the reviewer's `affected tests` (with `item_dir` and the next `run` number; its report lands in `runs/`) → code-reviewer `rereview: true` with `base_sha`, `fix_files` (the implementer's `files_changed` from the fix), the previous findings **and the ledger path**. Work is still uncommitted at this point, so the scope is files, not commits: it reviews only `git diff <base_sha> -- <fix_files>` plus the open ids and marks each `resolved` or `still open: <reason>`.
- **Budget.** Round 1 is full, then one scoped re-review. A third round only for a still-open Security / `## Never dismiss` Important with evidence, or when the user asks. **No new round** when the only changes since the last review are nits, declined items, or comment, doc or format-only fixes. If a re-review reports no Important finding, stop.
- **End of budget is not approval.** Any remaining Important finding goes to the user with both sides; never commit past it on your own.
- **Stuck.** A `disagree` still open after the reviewer's second reply goes to the user (2-3 lines per side); do not continue the loop.
- Nits: show the list; fix only those the user picks. Declined items are listed as follow-ups in the report, not fixed.
