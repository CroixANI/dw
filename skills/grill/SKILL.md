---
name: grill
description: 'Design interview that grills the user until shared understanding and records decisions in spec.md. Use for "grill me", "/grill", stress-testing a plan or idea, and in the dw design stage before plan.md.'
argument-hint: "[item id | path to plan/idea | free text]"
---

# /dw:grill $ARGUMENTS

Standalone wrapper. The interview procedure lives in one place: `${CLAUDE_PLUGIN_ROOT}/steps/grill.md`.

1. Read `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` and follow its Preconditions, Execution and Exit Criteria with `$ARGUMENTS` as the target (item id → item mode; plan path or free text → standalone mode).
2. Planning checklists to draw questions from: `references/checklists.md`.
3. Do not act on the design (no plan, no code) here.
