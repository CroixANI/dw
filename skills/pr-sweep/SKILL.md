---
name: pr-sweep
description: 'Handle a dw PR''s unresolved review threads and failing checks - classify, fix, push and reply (gated). Use for "sweep PR", "address review comments", "fix failing checks", or when the PR is waiting on feedback.'
argument-hint: "[pr-number]"
---

# /dw:pr-sweep $ARGUMENTS

Standalone wrapper. The PR sweep procedure lives in one place: `${CLAUDE_PLUGIN_ROOT}/steps/pr-sweep.md`.

1. Read `${CLAUDE_PLUGIN_ROOT}/steps/pr-sweep.md` and follow its Preconditions, Execution and Exit Criteria with `$ARGUMENTS` as the optional PR number.
2. Unresolved-threads GraphQL query: `${CLAUDE_PLUGIN_ROOT}/skills/pr-sweep/references/queries.md`.
3. One cycle per invocation; never hand the PR to another tool that pushes or resolves threads on its own.
