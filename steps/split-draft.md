---
step: split-draft
summary: Research delivery seams, draft split-draft.md with child items and get user approval before any tracker writes
phase: design
agents: [researcher]
reads: [spec.md, outcomes.md, templates/item/split-draft.md]
writes: [split-draft.md]
---

Light split only: one child per independently shippable piece. Design decisions for each child happen later in its own design step.

## Preconditions
- `<item>/spec.md` with `## Source` exists (and `outcomes.md` when scoped).
- No tracker writes here.

## Execution
1. **Research** with `researcher` (parallel per area if several): affected modules, similar existing features, constraints and natural seams for independent delivery.
2. **Draft** `<item>/split-draft.md` from `${CLAUDE_PLUGIN_ROOT}/templates/item/split-draft.md`: one child per independently shippable piece; each with description, expected outcome, type (`feature` or `task` — GitHub label or ADO work item type) and a rough PR budget of ~400 changed lines per PR. Note any parent decisions each child inherits.
3. **Approval.** Show the draft (titles + outcomes inline, path to the file). Nothing is created before the user approves it as a whole or with edits; apply requested edits to the file.

## Exit Criteria
- `<item>/split-draft.md` exists and reflects the user's approval.
- Exit outcomes:
  - `approved` — the draft was approved (as is or with edits).
  - `rejected` — the user declined the split.
