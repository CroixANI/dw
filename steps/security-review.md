---
step: security-review
summary: Run fresh-context security-reviewer (initial, rereview, or standalone), enforce verdict check, and record every Important finding in runs/security-ledger.md without silent dismissal
phase: review
agents: [security-reviewer, researcher]
reads: [plan.md, spec.md, REVIEW.md, diff]
writes: [runs/security-ledger.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"` (run from inside the primary bound checkout when running on a `dw` item).

## Preconditions
- **Item mode (initial):** `code-review` ended `CLEAN`, or its findings were resolved or accepted by the user.
- **Item mode (`rereview: true`):** `implement` applied the `fix` ids and `verify` ran with `only:` affected tests; caller supplies `base_sha`, `fix_files`, previous findings and `<item>/runs/security-ledger.md`.
- **Applicability (item mode):** read `workflow_defaults.security_review` from `S profile` (per repo from `S repos` when several are bound; run the step if any repo says to). `off` → skip the step. `auto` → run only when the diff touches auth, api, db, crypto, permissions, dependencies/lockfiles, `hooks/` or files `REVIEW.md` marks high-risk; otherwise skip and say so in one line. `always` (default) → run.
- **Standalone mode (no active `dw` item):** a git branch diff exists against the base or default branch; skip `S set-phase`, write the ledger only when asked.

## Execution
1. **Set phase (item mode, initial):** run `S set-phase review` (already `review` after `code-review`; keep it).
2. **Invoke `security-reviewer` (fresh context):**
   - **Initial mode:** pass `worktree`, `base`, and `plan`/`spec` when present — one call per repo with changes. Prefix ids with the repo (`S1 [web]`) when several repos changed.
   - **Rereview mode:** pass `rereview: true`, `base_sha`, `fix_files`, previous findings and the ledger path. The reviewer inspects only `git diff <base_sha> -- <fix_files>` plus the open ids.
   - **Standalone mode:** pass `worktree` and `base` only.
3. **No verdict is no approval:** a reply without a `verdict:` line (maxTurns, crash, cut-off output) means *not reviewed*, never clean. Rerun once with a narrower scope (`--stat` plus the riskiest files). If still missing, return `NOT_REVIEWED(reason)`; never treat it as clean and never proceed to commit.
4. **Record every Important finding; dismiss none yourself.** Read each cited `path:line` (one `researcher` call if you need more context), then write one row per S id in `<item>/runs/security-ledger.md` (per repo: `base_sha`; per id: category, outcome, evidence):
   - `fix` — a real vulnerability in the intended case: goes to `implement` (smallest change) → `verify`.
   - `escalated` — you doubt it or consider it out of scope. **Never `disagree` or `decline` on your own**, unlike `code-review`. Show the user both sides in 2–3 lines and ask `Fix now` / `Accept risk with reason` / `False positive`; record the user's choice and reason as the final outcome.
5. **Budget and stuck rules:**
   - Round 1 is full, followed by at most one scoped re-review (controlled by the caller). A third round only when a finding is still open with evidence, or the user asks.
   - **No new round** when the only changes since the last review are notes, accepted risks, or comment/doc/format-only fixes.
   - **End of budget is not approval:** an Important finding still open after the scoped re-review returns `ESCALATE`; never commit past it on your own.
6. **Notes** (`SN` ids): list them for the user as hardening follow-ups; do not auto-fix.
7. **Standalone report:** print findings and notes, change no code, and offer `/dw:deliver` or a manual fix.

## Exit Criteria
- Reviewer returned a valid `verdict:` and every Important finding is in the ledger with an outcome decided by a fix or by the user (item mode).
- Exit outcomes:
  - `CLEAN(notes)` — `verdict: clean`, or every finding resolved or accepted/ruled false positive by the user.
  - `FIX_NEEDED(fix_ids, affected_tests, base_sha, ledger)` — one or more findings are `fix`; caller runs `implement` (fix mode) → `verify` (`only: affected_tests`) → `security-review` (`rereview: true`).
  - `ESCALATE(open_findings, ledger)` — a finding awaits the user's decision, or budget ended with an open Important finding.
  - `NOT_REVIEWED(reason)` — missing `verdict:` even after the narrower rerun; caller must ask the user before proceeding.
  - `SKIPPED(reason)` — `security_review` is `off`, or `auto` and the diff is not security-relevant.
