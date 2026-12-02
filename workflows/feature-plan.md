---
workflow: feature-plan
summary: Plan and decompose a Feature/Epic into child PBIs or sub-issues without editing production code
ado_types: [Feature, Epic]
github_labels: [epic]
steps:
  - step: intake
  - step: scope-research
  - step: grill
    skip_when: linked_wiki_or_adr_settles_architecture
  - step: design-doc
    when: cross_repo_or_architecture_decision
    gate: 4
  - step: split-draft
  - step: split-create
    gate: 4
---

# Workflow: `feature-plan`

**Routing:** ADO `Feature`, `Epic` · GitHub label `epic`, or parent issue with sub-issues.
**Invariant:** Never edits production code or creates worktrees.

| Step | Condition / Gate | Purpose | Procedure |
|---|---|---|---|
| `intake` | always | Resolve item, create `<item>/spec.md`, inherit parent context | `${CLAUDE_PLUGIN_ROOT}/steps/intake.md` |
| `scope-research` | always | Parallel codebase research for affected areas and seams | `${CLAUDE_PLUGIN_ROOT}/steps/scope-research.md` |
| `grill` | skip if linked Wiki/ADR settles architecture | Settle cross-repo architecture & contracts in `spec.md` | `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` |
| `design-doc` | optional, Gate 4 | Publish ADR / ADO Wiki design note for major architectural choices | `${CLAUDE_PLUGIN_ROOT}/steps/design-doc.md` |
| `split-draft` | always | Draft child PBIs or sub-issues in `split-draft.md` for approval | `${CLAUDE_PLUGIN_ROOT}/steps/split-draft.md` |
| `split-create` | Gate 4 | Create & link approved child PBIs / sub-issues and record `outcomes.md` | `${CLAUDE_PLUGIN_ROOT}/steps/split-create.md` |

```mermaid
flowchart LR
  intake --> scope-research --> grill["grill (skip if Wiki/ADR settled)"]
  grill --> design-doc["design-doc? (Gate 4)"] --> split-draft --> split-create["split-create (Gate 4)"]
```
