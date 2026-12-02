---
name: investigate
description: 'Investigate a bug (GitHub issue, ADO work item or local item) into outcomes.md (root cause, fix options, evidence); no code changes, no tracker writes. Use for "investigate", "investigate bug <id>", or after /dw:start routes a bug.'
argument-hint: <id>
---

# /dw:investigate $ARGUMENTS

Workflow runner for `${CLAUDE_PLUGIN_ROOT}/workflows/bug-investigate.md`.
**Strictly read-only triage:** no code edits, no worktrees, no tracker writes (no comments, labels, tags, or state changes).

1. Read `${CLAUDE_PLUGIN_ROOT}/workflows/bug-investigate.md`.
2. Execute its steps lazily in order by reading `${CLAUDE_PLUGIN_ROOT}/steps/<step>.md` only when reached:
   - `intake` (skip if `<item>/spec.md` `## Source` already exists)
   - `evidence-collect`
   - `root-cause` (writes `<item>/outcomes.md` with 1–3 fix options)
3. Report in ≤ 10 lines: root cause, confidence, recommended option, `outcomes.md` path, and:
   "To fix it, say **implement option A** — I'll run `bug-fix` (test-first: failing repro test, then the fix) in an isolated branch or worktree via `/dw:deliver`."
4. When the user picks an option, invoke `dw:deliver` via the Skill tool (`<id> option X`, workflow `bug-fix`) yourself.
