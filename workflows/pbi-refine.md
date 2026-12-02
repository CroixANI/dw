---
workflow: pbi-refine
summary: Scope a PBI/feature and either hand off a single-task item to deliver or grill once and split into child tasks
ado_types: [Product Backlog Item, User Story, Requirement, Issue]
github_labels: [feature, enhancement]
steps:
  - step: intake
  - step: scope-research
  - step: grill
    when: size_multi_task_or_large
    skip_when: size_single_task
  - step: design-doc
    when: size_large
    gate: 4
  - step: split-draft
    when: size_multi_task_or_large
  - step: split-create
    when: size_multi_task_or_large
    gate: 4
---

# Workflow: `pbi-refine`

**Routing:** ADO `Product Backlog Item`, `User Story`, `Requirement`, `Issue` · GitHub labels `feature`, `enhancement`.
**Size branch after `scope-research`:**
- `single-task` → hand off directly to **`deliver`** (1 PR).
- `multi-task` / `large` → run **`grill` ONCE on the PBI** (settling shared design decisions in PBI `spec.md`) → optional `design-doc` → `split-draft` → `split-create` (creates concrete technical child Tasks / sub-issues carrying settled parent decisions).

| Step | Condition / Gate | Purpose | Procedure |
|---|---|---|---|
| `intake` | always | Resolve item, create `<item>/spec.md`, inherit parent context | `${CLAUDE_PLUGIN_ROOT}/steps/intake.md` |
| `scope-research` | always | Research modules/patterns and judge size (`single-task`, `multi-task`, `large`) | `${CLAUDE_PLUGIN_ROOT}/steps/scope-research.md` |
| `grill` | `multi-task` / `large` (skip on `single-task` → `deliver`) | Run design interview ONCE on PBI; record shared decisions in `spec.md` | `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` |
| `design-doc` | `large` only, Gate 4 | Optional ADR / ADO Wiki design note | `${CLAUDE_PLUGIN_ROOT}/steps/design-doc.md` |
| `split-draft` | `multi-task` / `large` | Draft technical child Tasks / sub-issues carrying parent decisions | `${CLAUDE_PLUGIN_ROOT}/steps/split-draft.md` |
| `split-create` | `multi-task` / `large`, Gate 4 | Create & link approved child Tasks / sub-issues | `${CLAUDE_PLUGIN_ROOT}/steps/split-create.md` |

```mermaid
flowchart LR
  intake --> scope-research --> size{"Size?"}
  size -->|single-task| deliver["hand off to deliver (1 PR)"]
  size -->|multi-task / large| grill["grill ONCE (PBI spec.md)"] --> design-doc["design-doc? (Gate 4)"] --> split-draft --> split-create["split-create (Gate 4)"]
```
