---
step: grill
summary: Frontier-based design interview that dispatches researcher for codebase facts and records agreed decisions in spec.md
phase: design
agents: [researcher]
reads: [spec.md, outcomes.md, skills/grill/references/checklists.md]
writes: [spec.md]
---

Interview the user relentlessly until you reach a shared understanding. Map it as a **design tree**: every decision branches into the decisions that hang off it. Supports standalone mode (no active dw item folder).

## Preconditions
- Mandatory item mode: `<item>/spec.md` has `## Source` (plus `outcomes.md` for a scoped feature). For a bug, the chosen fix option in `outcomes.md` is the design; grill only if it involves a real design decision (offer, don't force).
- Standalone mode: the argument is a plan path, an idea or free text; there is no item folder.
- Planning checklists to draw questions from: `${CLAUDE_PLUGIN_ROOT}/skills/grill/references/checklists.md`.

## Execution
### Rounds
The **frontier** = every decision whose prerequisites are settled — the questions you can ask now without guessing answers you have not heard. Ask the whole frontier in one round, then **wait**. Format:

```
❓ **Q1 - <title>**: <question; options if useful>

➡️ <your recommended answer>

---
```

Word every question so "yes" accepts your recommendation. A question that depends on another question still open in this round belongs to a later round. After each answer set, recompute the frontier.

### Facts vs decisions
Facts are your job, never the user's: dispatch a `researcher` subagent (codebase, issues, PRs) with numbered questions instead of asking the user what the code already answers. A running lookup is an unsettled prerequisite: only questions downstream of it wait; ask the rest now. Decisions are the user's: put each to them.

### Coverage (every branch must be visited in item mode)
Affected modules and contract boundaries (API, messaging, persistence) · reuse of existing patterns vs new abstractions · data and migration impact · backward compatibility · error handling and observability (logs, traces) · security · rollout (config, feature flags) · test strategy incl. **test-first vs code-first** and which test level (unit / integration / end-to-end, per the repo's conventions) · PR split strategy · explicitly out of scope. If `spec.md` records `Parent decisions:`, treat them as settled and do not re-ask them.

### Done
Only when the frontier is empty **and** the user confirms shared understanding.
- Item mode: update `<item>/spec.md` in place (create from `${CLAUDE_PLUGIN_ROOT}/templates/item/spec.md` if missing). Never edit `## Source`. Add the `## Decisions` headings from the template: each settled decision with a one-line rationale; anything unresolved goes to **Open questions** (never silently assumed); set `status: agreed`.
- Standalone mode: give the decision list in the reply and offer to save it.

Do not act on the design (no plan, no code) inside this step.

## Exit Criteria
- Item mode: `spec.md` has `## Decisions` and `status: agreed`. Standalone mode: the decision list was delivered.
- Exit outcomes:
  - `agreed` — shared understanding confirmed and recorded.
  - `open-questions` — the user stopped with unresolved questions recorded under Open questions; `spec.md` stays `status: draft`.
  - `skipped` — bug only: the chosen fix option is the design and the user declined grilling; `spec.md` stays `status: draft`.
  - `abandoned` — the user cancelled the interview; `spec.md` stays `status: draft`.
