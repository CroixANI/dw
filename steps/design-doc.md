---
step: design-doc
summary: Optionally write an architecture or design document to an ADO Wiki page, a repo ADR or a tracker comment
phase: design
agents: [researcher]
reads: [spec.md, outcomes.md]
writes: [spec.md, design-doc.md, docs/design/<id>-<slug>.md, wiki page, tracker comment]
---

## Preconditions
- `spec.md` (and `outcomes.md`) exist. Only run when the size is `large`, a real design decision was made, or the user asks; otherwise skip without asking.
- Every remote write (wiki page or tracker comment) is Gate 4: show what you are about to write in ≤ 5 lines first.

## Execution
1. Dispatch `researcher` for the facts the document needs (current modules, contracts, `path:line` references).
2. Draft the document: context, decision, alternatives considered, consequences, rollout. Keep it short; link to `spec.md` decisions instead of copying them.
3. Choose where it goes. Read `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" profile`: with tracker `ado` and `ado.wiki.identifier` configured, it is an ADO Wiki page in that wiki under `ado.wiki.root_path` (org and project from `ado.org`, `ado.project`) — no question; Gate 4 still shows the path and the user can decline (`skipped`). Otherwise ask one `AskUserQuestion` (recommend by tracker), including **Skip — no design document**:
   - **ADO Wiki page** (tracker `ado`): per the Wiki section of `ado-conventions` (`wiki_create_or_update_page`, or `az devops wiki page create/update` as fallback). Gate 4.
   - **Repo ADR** `docs/design/<id>-<slug>.md`: committed with the first PR; no remote write. The edit guard blocks repo writes on protected branches and before plan approval, so unless you already work on the item's approved branch, stage the draft as `<item>/design-doc.md` (the item folder is always writable) and move it to `docs/design/<id>-<slug>.md` in the first PR.
   - **Tracker comment**: GitHub issue comment per `github-conventions`, or ADO work item comment per `ado-conventions`. Gate 4.
4. Write it, then record the location (path or URL) by appending a dated `## Update <date>` section under `## Source` in `spec.md` (never rewrite existing Source text).

## Exit Criteria
- The document exists at the chosen location and its link is recorded in `spec.md`.
- Exit outcomes:
  - `written` — document produced and linked.
  - `skipped` — not needed or the user declined.
