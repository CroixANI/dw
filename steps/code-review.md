---
step: code-review
summary: Run fresh-context code-reviewer (initial, rereview, or standalone), enforce verdict check, and triage findings into runs/review-ledger.md
phase: review
agents: [code-reviewer, researcher]
reads: [plan.md, spec.md, REVIEW.md, runs/review-ledger.md]
writes: [runs/review-ledger.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout when running on a `dw` item).

## Preconditions
- **Item mode (initial):** verification passed (`verify` returned `PASS`), or the user explicitly accepted proceeding to review.
- **Item mode (`rereview: true`):** `implement` applied the triaged `fix` ids and `verify` ran with `only:` affected tests; caller supplies `base_sha`, `fix_files` (the implementer's `files_changed`), previous findings, and `<item>/runs/review-ledger.md`.
- **Standalone mode (no active `dw` item):** a diff or branch exists to review; skip `S set-phase` and write a ledger only if requested.

## Execution
1. **Set phase (item mode, initial):** run `S set-phase review`.
2. **Invoke `code-reviewer` (fresh context):**
   - **Initial mode:** pass `plan`, `spec`, `worktree`, `base` — one call per repo with changes (each reads that repo's own `REVIEW.md`). Merge findings into one ledger with a repo prefix (`R1 [web]`) when multiple repos changed.
   - **Rereview mode (`rereview: true`):** pass `rereview: true`, `base_sha`, `fix_files`, the previous findings, and the ledger path (`<item>/runs/review-ledger.md`). Work is still uncommitted, so the reviewer inspects only `git diff <base_sha> -- <fix_files>` plus the open ids and marks each `resolved` or `still open: <reason>`.
   - **Standalone mode:** pass `worktree`, `base` (and any user-provided context); omit `plan`/`spec` if absent.
3. **No verdict is no approval:** a reply without a `verdict:` line (maxTurns, crash, cut-off output) means *not reviewed*, never clean. Rerun `code-reviewer` once with a narrower scope (`--stat` plus the riskiest files). If still missing `verdict:`, stop and return `NOT_REVIEWED(reason)` — never treat it as clean and never proceed to commit.
4. **Triage every Important finding yourself before any fix:**
   - The reviewer is a fresh model: it can be wrong or over-reach, and each cheap-looking fix grows the diff.
   - Read the cited `path:line` yourself (or make one `researcher` call if you need more context) and record one outcome per R id in `<item>/runs/review-ledger.md` (per repo: `base_sha` from the contract; per id: outcome, evidence):
     - `fix` — a real defect in the intended case.
     - `disagree` — false positive or misread; evidence is `path:line`, a test, or command output.
     - `decline` — out of scope, a rare case, extra compatibility, or small perf cost (a Nit in `REVIEW.md` terms); name the follow-up in one line.
   - **Never dismiss on your own:** never `disagree` or `decline` a finding that is really a security issue (the dedicated `security-review` step owns those), or one about a topic listed under `## Never dismiss` in the repo's `REVIEW.md` (typical: authorization scope, persisted or wire formats, public API contracts, migrations). Show the user both sides in 2–3 lines and let them decide (`ESCALATE`). Do not agree with a finding just to end the loop.
5. **Budget and stuck rules:**
   - Round 1 is full, followed by at most one scoped re-review (controlled by the caller). A third round is allowed only for a still-open security / `## Never dismiss` Important finding with evidence, or when the user asks.
   - **No new round** when the only changes since the last review are nits, declined items, or comment, doc, or format-only fixes.
   - **End of budget is not approval:** any remaining open Important finding after the scoped re-review returns `ESCALATE` to the user with both sides; never commit past it on your own.
   - **Stuck:** a `disagree` still open after the reviewer's second reply returns `ESCALATE` (2–3 lines per side); do not continue the loop.
6. **Nits and declined items:** list nits for the user (fix only those the user picks) and list declined items as follow-ups in the report; do not auto-fix either.

## Exit Criteria
- Reviewer returned a valid `verdict:`, every Important finding is triaged in `<item>/runs/review-ledger.md` (in item mode), and no security / `## Never dismiss` finding was dismissed without the user.
- Exit outcomes:
  - `CLEAN(nits, declined)` — no open Important findings remain (`verdict: clean`, or all findings triaged as non-blocking `disagree`/`decline` and resolved).
  - `FIX_NEEDED(fix_ids, affected_tests, base_sha, ledger)` — one or more Important findings triaged as `fix`; caller runs `implement` (fix mode) → `verify` (`only: affected_tests`) → `code-review` (`rereview: true`).
  - `ESCALATE(open_findings, ledger)` — a security / `## Never dismiss` finding needs user decision, a `disagree` is stuck after re-review, or budget ended with open Important findings.
  - `NOT_REVIEWED(reason)` — missing `verdict:` even after narrower-scope rerun; caller must ask the user before proceeding.
