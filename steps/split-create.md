---
step: split-create
summary: Create the approved child items and parent links in the tracker, propagating settled parent decisions, and write the split outcomes.md
phase: done
agents: []
reads: [split-draft.md, spec.md, templates/item/outcomes-split.md]
writes: [outcomes.md, tracker child items]
---

## Preconditions
- `<item>/split-draft.md` was approved by the user. Never create anything from an unapproved draft.
- Each tracker write is Gate 4 (the user approves it).

## Execution
`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`. Read `S profile` once: use its `ado`, `github` and `gh_repo` values directly, without asking the user for anything configured there.

1. **Create the children**, passing each child's description plus the parent's settled decisions or context (from `spec.md` `## Decisions` and `Parent decisions:`) so child tasks do not need redundant re-grilling:
   - GitHub item, per `github-conventions`: `gh issue create` per child (`--repo <gh_repo>`, title, body with `Part of #<parent>`, the type label from `github.type_labels`, plus `github.default_labels`; `--project` when `github.project` is set). Then link every child to the parent as a **sub-issue** (`gh api` sub-issues endpoint, by the child's issue id). Never skip it. If the sub-issue API is unavailable (older GitHub Enterprise), fall back to a task list in the parent body (`- [ ] #<child>`, one `gh issue edit`) and say so.
   - ADO item, per `ado-conventions`: `wit_create_work_item` per child (in `ado.org` / `ado.project`; the work item type one level down per `ado.type_map`, title, HTML description; area and iteration from `ado.area_path` and `ado.iteration_path` when configured, else copied from the parent). Then link every child to the parent **in a separate call** (`wit_work_items_link`, `type: "parent"`). Never skip the link.
   - Local item: no tracker writes; the approved draft becomes a task list in `outcomes.md`, and each child is started later from its title as free text.
2. **Write `<item>/outcomes.md`** from `${CLAUDE_PLUGIN_ROOT}/templates/item/outcomes-split.md`: created child refs (`#<n>` or `AB#<n>`), link confirmation (sub-issue, parent link or task list), deviations from the draft.
3. **Report** the created numbers, titles and parent-link status.

## Exit Criteria
- Every approved child exists with its parent link (or the recorded fallback), and `outcomes.md` lists them.
- Exit outcomes:
  - `created` — all children created and linked.
  - `partial` — some writes were declined or failed; `outcomes.md` lists what exists.
  - `local-list` — local item: task list recorded, no tracker writes.
