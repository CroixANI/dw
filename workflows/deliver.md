---
workflow: deliver
summary: Full end-to-end delivery pipeline from design grill through gated plan, tests, implementation, review, commit, PR, and close
ado_types: []
github_labels: []
steps:
  - step: iteration-init
    when: plan_exists_or_done
  - step: grill
    skip_when: spec_status_agreed
  - step: workspace-init
  - step: plan
    gate: 1
  - step: bind-repos
    when: multi_repo
  - step: estimate
    reset_after: true
  - step: red-tests
    when: test-first
  - step: implement
  - step: simplify
  - step: code-first-tests
    when: code-first
  - step: verify
    loop:
      on: FAIL
      run: [implement]
      then: verify
      max: 2
  - step: code-review
    loop:
      on: FIX_NEEDED
      run: [implement, verify]
      then: code-review
      max: 1
  - step: security-review
    when: security_review != off
    loop:
      on: FIX_NEEDED
      run: [implement, verify]
      then: security-review
      max: 1
      on_exceed: escalate
  - step: commit
    gate: 2
    reset_after: true
  - step: pr
    gate: 3
  - step: pr-sweep
  - step: close
---

# Workflow: `deliver`

**Routing:** Default end-to-end delivery workflow (standalone draft task, single-task PBI handoff, or legacy `plan.md` without `workflow:`).

| Step | Condition / Gate / Loop | Reset | Procedure |
|---|---|---|---|
| `iteration-init` | `when: plan_exists_or_done` | — | `${CLAUDE_PLUGIN_ROOT}/steps/iteration-init.md` |
| `grill` | `skip_when: spec_status_agreed` | — | `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` |
| `workspace-init` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/workspace-init.md` |
| `plan` | Gate 1 (`ExitPlanMode`) | — | `${CLAUDE_PLUGIN_ROOT}/steps/plan.md` |
| `bind-repos` | `when: multi_repo` | — | `${CLAUDE_PLUGIN_ROOT}/steps/bind-repos.md` |
| `estimate` | always | reset point 1 | `${CLAUDE_PLUGIN_ROOT}/steps/estimate.md` |
| `red-tests` | `when: test-first` | — | `${CLAUDE_PLUGIN_ROOT}/steps/red-tests.md` |
| `implement` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/implement.md` |
| `simplify` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/simplify.md` |
| `code-first-tests` | `when: code-first` | — | `${CLAUDE_PLUGIN_ROOT}/steps/code-first-tests.md` |
| `verify` | `loop: FAIL → [implement] → verify (max 2)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/verify.md` |
| `code-review` | `loop: FIX_NEEDED → [implement, verify] → code-review (max 1)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/code-review.md` |
| `security-review` | `when: security_review != off` (`auto`: only when the diff touches auth/api/db/crypto/permissions/deps/hooks or high-risk files); `loop: FIX_NEEDED → [implement, verify] → security-review (max 1, on_exceed: escalate)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/security-review.md` |
| `commit` | Gate 2 | reset point 2 | `${CLAUDE_PLUGIN_ROOT}/steps/commit.md` |
| `pr` | Gate 3 | — | `${CLAUDE_PLUGIN_ROOT}/steps/pr.md` |
| `pr-sweep` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/pr-sweep.md` |
| `close` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/close.md` |

```mermaid
flowchart LR
  iteration-init["iteration-init?"] --> grill --> workspace-init --> plan["plan (Gate 1)"]
  plan --> bind-repos["bind-repos?"] --> estimate["estimate (reset)"]
  estimate --> red-tests["red-tests?"] --> implement --> simplify --> code-first-tests["code-first-tests?"]
  code-first-tests --> verify["verify (loop <=2)"] --> code-review["code-review (loop <=1)"] --> security-review["security-review (loop <=1)"]
  security-review --> commit["commit (Gate 2, reset)"] --> pr["pr (Gate 3)"] --> pr-sweep --> close
```
