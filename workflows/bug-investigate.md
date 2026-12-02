---
workflow: bug-investigate
summary: Read-only bug triage that collects evidence, identifies root cause, and writes fix options to outcomes.md before chaining to bug-fix
ado_types: [Bug]
github_labels: [bug]
steps:
  - step: intake
  - step: evidence-collect
  - step: root-cause
---

# Workflow: `bug-investigate`

**Routing:** ADO `Bug` · GitHub label `bug`.
**Invariant:** Strictly read-only triage — no code edits, no worktrees, no tracker writes.
**Handoff:** Writes `outcomes.md` with 1–3 fix options. When the user selects an option (e.g. "implement option A"), chains into **`bug-fix`**.

| Step | Condition | Purpose | Procedure |
|---|---|---|---|
| `intake` | always | Resolve bug item, create `<item>/spec.md`, inherit parent context | `${CLAUDE_PLUGIN_ROOT}/steps/intake.md` |
| `evidence-collect` | always | Download attachments/logs/traces into `<item>/documents/` and classify | `${CLAUDE_PLUGIN_ROOT}/steps/evidence-collect.md` |
| `root-cause` | always | Fan out `log-analyst` + `researcher`, synthesize `outcomes.md` (1–3 fix options) | `${CLAUDE_PLUGIN_ROOT}/steps/root-cause.md` |

```mermaid
flowchart LR
  intake --> evidence-collect --> root-cause --> handoff["user picks option -> bug-fix"]
```
