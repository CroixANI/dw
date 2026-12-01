---
step: scope-research
summary: Research affected modules and contracts for a feature, classify its size and write the scope outcomes.md
phase: investigate
agents: [researcher]
reads: [spec.md, templates/item/outcomes-scope.md]
writes: [outcomes.md]
---

## Preconditions
- `<item>/spec.md` with `## Source` exists. No code edits and no tracker writes.

## Execution
1. **Research in a subagent.** One `researcher` call with numbered questions: which modules and entry points are touched, which existing patterns or similar features to follow (`path:line`), contract / persistence / migration impact, config or feature-flag needs, obvious unknowns. Split into 2–3 parallel researchers only when several areas or repos are involved.
2. **Judge size** from the answers:
   - `single-task` — one area, an existing pattern, one focused PR.
   - `multi-task` — several steps or PRs, still one design.
   - `large` — several areas or repos, a real design decision, or materially more than one task.
3. **Write `<item>/outcomes.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/item/outcomes-scope.md`. For `multi-task`, include the proposed child tasks as a draft.
4. **Report:** summary, size, `outcomes.md` path.

## Exit Criteria
- `<item>/outcomes.md` exists with the size classification.
- Exit outcomes:
  - `single-task` — deliverable as one task.
  - `multi-task` — decompose into child items.
  - `large` — a design document is recommended before decomposition.
