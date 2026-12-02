---
name: commit
description: 'Scoped commit for the current dw item (<summary> (#<n>) or AB#<n> <summary>) after tests and review; gated by a hook. Use for "commit", "create commit", or the commit step of /dw:deliver.'
argument-hint: "[short summary override]"
---

# /dw:commit $ARGUMENTS

Standalone wrapper. The commit procedure lives in one place: `${CLAUDE_PLUGIN_ROOT}/steps/commit.md`.

1. Read `${CLAUDE_PLUGIN_ROOT}/steps/commit.md` and follow its Preconditions, Execution and Exit Criteria (using `$ARGUMENTS` as the short summary override if given).
2. Commit message template: `${CLAUDE_PLUGIN_ROOT}/templates/git/commit-message.txt`.
3. Do not push here (pushing belongs to `/dw:pr`, Gate 3).
