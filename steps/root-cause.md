---
step: root-cause
summary: Dispatch researcher on code, git history and log analysis and write the bug outcomes.md with root cause, fix options and a repro test sketch
phase: investigate
agents: [researcher]
reads: [spec.md, documents/log-analysis.md, templates/item/outcomes-bug.md]
writes: [outcomes.md]
---

## Preconditions
- `<item>/spec.md` with `## Source` exists; `documents/log-analysis.md` is used when present.
- You synthesize; subagents read the heavy data. No code edits and no tracker writes.

## Execution
1. **Dispatch** one `researcher` with 3–6 numbered fact questions from the bug text: which module or handler owns this behaviour, recent changes in that area via `git log`, similar past issues, work items or PRs (read-only `gh` or ADO search). Pass `documents/log-analysis.md` when it exists, plus any non-log evidence (screenshots, configs, sample data) under `documents/`.
2. **Synthesize** only from the subagents' contracts. If evidence conflicts or is thin, run one more targeted researcher round rather than reading raw files.
3. **Write `<item>/outcomes.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/item/outcomes-bug.md`: what happens, likely root cause with `path:line`, affected modules, 1–3 fix options (each with risk), whether a design decision is needed, and a repro test sketch (the failing test that would prove each option), evidence links.
4. **Report** (≤ 10 lines): root cause in one sentence, confidence, recommended option, `outcomes.md` path.

## Exit Criteria
- `<item>/outcomes.md` exists with root cause, 1–3 fix options and the repro test sketch.
- Exit outcomes:
  - `root-cause-found` — a fix option is recommended, no design decision needed.
  - `design-decision-needed` — the options need a real design decision before delivery.
  - `inconclusive` — evidence is too thin; report what is missing.
