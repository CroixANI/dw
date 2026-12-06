---
workflow: bug-fix
summary: Test-first bug delivery pipeline with a mandatory locked reproduction test
ado_types: []
github_labels: []
steps:
  - step: iteration-init
    when: plan_exists_or_done
  - step: grill
    skip_when: no_design_decision_in_outcomes
  - step: workspace-init
    prefix: fix
  - step: plan
    gate: 1
    test_mode: test-first
  - step: bind-repos
    when: multi_repo
  - step: estimate
    reset_after: true
  - step: red-tests
  - step: implement
  - step: simplify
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

# Workflow: `bug-fix`

**Routing:** Chained from `bug-investigate` once the user selects a fix option (e.g. "implement option A").
**Invariants:** `workspace-init` uses branch prefix `fix`, `plan` forces `test_mode: test-first` (Gate 1), and `red-tests` is **mandatory** (locked failing repro test before implementation).

| Step | Condition / Gate / Loop | Reset | Procedure |
|---|---|---|---|
| `iteration-init` | `when: plan_exists_or_done` | — | `${CLAUDE_PLUGIN_ROOT}/steps/iteration-init.md` |
| `grill` | `skip_when: no_design_decision_in_outcomes` | — | `${CLAUDE_PLUGIN_ROOT}/steps/grill.md` |
| `workspace-init` | `prefix: fix` | — | `${CLAUDE_PLUGIN_ROOT}/steps/workspace-init.md` |
| `plan` | Gate 1, forces `test_mode: test-first` | — | `${CLAUDE_PLUGIN_ROOT}/steps/plan.md` |
| `bind-repos` | `when: multi_repo` | — | `${CLAUDE_PLUGIN_ROOT}/steps/bind-repos.md` |
| `estimate` | always | reset point 1 | `${CLAUDE_PLUGIN_ROOT}/steps/estimate.md` |
| `red-tests` | **mandatory** locked repro test | — | `${CLAUDE_PLUGIN_ROOT}/steps/red-tests.md` |
| `implement` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/implement.md` |
| `simplify` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/simplify.md` |
| `verify` | `loop: FAIL → [implement] → verify (max 2)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/verify.md` |
| `code-review` | `loop: FIX_NEEDED → [implement, verify] → code-review (max 1)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/code-review.md` |
| `security-review` | `when: security_review != off` (`auto`: only when the diff touches auth/api/db/crypto/permissions/deps/hooks or high-risk files); `loop: FIX_NEEDED → [implement, verify] → security-review (max 1, on_exceed: escalate)` | — | `${CLAUDE_PLUGIN_ROOT}/steps/security-review.md` |
| `commit` | Gate 2 | reset point 2 | `${CLAUDE_PLUGIN_ROOT}/steps/commit.md` |
| `pr` | Gate 3 | — | `${CLAUDE_PLUGIN_ROOT}/steps/pr.md` |
| `pr-sweep` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/pr-sweep.md` |
| `close` | always | — | `${CLAUDE_PLUGIN_ROOT}/steps/close.md` |

```mermaid
flowchart LR
  iteration-init["iteration-init?"] --> grill["grill (skip if no design choice)"] --> workspace-init["workspace-init (fix/)"] --> plan["plan (Gate 1, test-first)"]
  plan --> bind-repos["bind-repos?"] --> estimate["estimate (reset)"]
  estimate --> red-tests["red-tests (mandatory)"] --> implement --> simplify
  simplify --> verify["verify (loop <=2)"] --> code-review["code-review (loop <=1)"] --> security-review["security-review (loop <=1)"]
  security-review --> commit["commit (Gate 2, reset)"] --> pr["pr (Gate 3)"] --> pr-sweep --> close
```
