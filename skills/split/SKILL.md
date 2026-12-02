---
name: split
description: 'Split an epic (GitHub issue, ADO Feature/Epic or local item) into child items after the user approves the draft. Use for "split <id>" or after /dw:start routes an epic.'
argument-hint: <id>
---

# /dw:split $ARGUMENTS

Workflow runner for `${CLAUDE_PLUGIN_ROOT}/workflows/feature-plan.md`. Never edits production code or creates worktrees.

1. Read `${CLAUDE_PLUGIN_ROOT}/workflows/feature-plan.md`.
2. Execute its steps lazily in order by reading `${CLAUDE_PLUGIN_ROOT}/steps/<step>.md` only when reached:
   - `intake` (skip if `<item>/spec.md` `## Source` already exists)
   - `scope-research`
   - `grill` (skip when a linked Wiki page or ADR already settles cross-repo architecture/contracts)
   - `design-doc` (optional, Gate 4)
   - `split-draft` (user approves draft before any tracker writes)
   - `split-create` (Gate 4 — creates and links child PBIs / sub-issues and writes `outcomes.md`)
3. Report created child refs/titles, parent-link status, and offer `/dw:start <first-child>`.
