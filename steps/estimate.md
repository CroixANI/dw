---
step: estimate
summary: Run the read-only complexity-estimator once per iteration and record estimate.json for /dw:usage
phase: null
agents: [complexity-estimator]
reads: [plan.md, spec.md, outcomes.md, history.md]
writes: [estimate.json, estimate-iter<N-1>.json]
---

## Preconditions
- `plan.md` is approved (`phase: approved`) and no code has been written yet for the current iteration `<N>`.
- If `<item>/estimate.json` already exists with `"iteration": <N>` matching the current iteration (for example after `/clear` + `/dw:resume`), skip this step and return `SKIPPED(existing)`.

## Execution
1. If this is a new iteration (`N > 1`) and an older `<item>/estimate.json` exists, archive it first: `cp <item>/estimate.json <item>/estimate-iter<N-1>.json` (never `mv`).
2. Invoke agent `complexity-estimator` with absolute paths to `plan.md`, `spec.md` (+ `outcomes.md`, `history.md` if present) and the worktree path. It returns JSON only.
3. If the agent fails or returns invalid JSON, skip it and return `SKIPPED(invalid_or_failed)` — do not retry.
4. **Not enough information:** when the JSON has `insufficient_info: true` or `confidence: low`, ask the user once with `AskUserQuestion` (header "Complexity") to pick the size: options `XS` / `S` / `M` / `L` (`XL` via "Other"), each with its one-line definition from `agents/complexity-estimator.md`, the estimator's guess first and marked `(Recommended)`. Store the user's pick as `size` and set `"size_source": "user"`; otherwise set `"size_source": "estimator"`. One question, no follow-ups.
5. Write `<item>/estimate.json` as `{"iteration": <N>, "estimated_at": "<ISO>", ...the JSON..., "size_source": "..."}`.
6. The estimate is never shown as a gate and never changes the plan. It exists only so `/dw:usage` can compare it with the actual cost.

## Exit Criteria
- `<item>/estimate.json` is recorded for iteration `<N>`, or the step skipped cleanly without blocking delivery.
- Exit outcomes:
  - `ESTIMATED(size, size_source)` — estimate written to `<item>/estimate.json`.
  - `SKIPPED(reason)` — already estimated for this iteration, or estimator failed / returned invalid JSON.
