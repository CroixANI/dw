---
name: pr
description: 'Push the dw item''s branch and open or update its pull request or gh stack; push and PR are gated by hooks. Use for "create PR", "open PR", "submit stack", or the PR step of /dw:deliver.'
argument-hint: "[--draft] [--stack]"
---

# /dw:pr $ARGUMENTS

Standalone wrapper. The PR procedure lives in one place: `${CLAUDE_PLUGIN_ROOT}/steps/pr.md`.

1. Read `${CLAUDE_PLUGIN_ROOT}/steps/pr.md` and follow its Preconditions, Execution and Exit Criteria with `$ARGUMENTS` (`--draft`, `--stack`).
2. PR body template: `${CLAUDE_PLUGIN_ROOT}/templates/git/pr-body.md`.
3. Stacked PR details (when `plan.md` `## PR split` says stack or `--stack` is passed): `${CLAUDE_PLUGIN_ROOT}/skills/pr/references/stacked.md`.
