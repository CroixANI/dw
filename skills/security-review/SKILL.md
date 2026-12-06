---
name: security-review
description: 'Fresh AppSec review of a dw item or any git branch diff, findings only. Use for "security review" or "audit this branch".'
argument-hint: "[base-branch | item id]"
---

# /dw:security-review $ARGUMENTS

Standalone wrapper. The procedure lives in one place: `${CLAUDE_PLUGIN_ROOT}/steps/security-review.md`.

1. Resolve the target: an item id in `$ARGUMENTS`, else the active item (`node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" status`). With no active item, `$ARGUMENTS` is the base branch; when empty, use the repo's default branch and diff the current branch against it.
2. Read `${CLAUDE_PLUGIN_ROOT}/steps/security-review.md` and follow its Preconditions, Execution and Exit Criteria (item mode with an item, standalone mode without).
3. Reply with the verdict, the Important findings (`S` id, `path:line`, fix) and the notes. Fix nothing unless the user asks.
