---
name: scope
description: 'Scope a feature (GitHub issue, ADO PBI/User Story or local item) into outcomes.md before implementation. Use for "scope <id>" or after /dw:start routes a feature.'
argument-hint: <id>
---

# /dw:scope $ARGUMENTS

Workflow runner for `${CLAUDE_PLUGIN_ROOT}/workflows/pbi-refine.md`.

1. Read `${CLAUDE_PLUGIN_ROOT}/workflows/pbi-refine.md`.
2. Execute its steps lazily in order by reading `${CLAUDE_PLUGIN_ROOT}/steps/<step>.md` only when reached:
   - `intake` (skip if `<item>/spec.md` `## Source` already exists)
   - `scope-research` (writes `<item>/outcomes.md` and classifies size: `single-task`, `multi-task`, or `large`)
3. Follow the workflow's size branch:
   - `single-task` → ask "Deliver `<ref>` now?" (`AskUserQuestion`); on Yes invoke `dw:deliver` via the Skill tool (`<id>`).
   - `multi-task` / `large` → run `grill` **once** on the PBI (settling shared decisions in PBI `spec.md`) → optional `design-doc` (`large`, Gate 4) → `split-draft` → `split-create` (Gate 4, creating child Tasks/sub-issues carrying parent decisions).
4. Report summary, size, `outcomes.md` path, and the next step.
