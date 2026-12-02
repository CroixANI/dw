---
step: intake
summary: Resolve the work item (GitHub issue, ADO work item, free text), classify its type, create the item folder and spec.md Source, inherit parent context
phase: intake
agents: [researcher]
reads: [tracker item, templates/item/spec.md, parent spec.md, parent outcomes.md]
writes: [spec.md]
---

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`.
**Config** = the `S profile` JSON (run it first; it resolves `.claude/dw.yaml`, `dw-repos.yaml`, `~/.claude/dw.yaml` and the plugin options; never parse those files yourself). Relay its `warnings` in one line.
**Tracker** = its `tracker` (`github`, default, or `ado`). It decides which conventions skill applies: `github-conventions` (GitHub issues via `gh`) or `ado-conventions` (ADO work items via the ADO MCP server or `az`). Code and PRs are on GitHub either way.

## Preconditions
- An argument is available: an issue or work item number, `#<n>`, `AB#<n>`, a tracker URL, or free text.
- Only reads and the optional item creation (Gate 4) happen here. No worktree, no code edits.

## Execution
1. **Resolve the item** from the argument:
   - `42`, `#42` or a GitHub issue URL with tracker `github` → GitHub issue (`tracker: github`). Read it per `github-conventions`: title, state, body, labels, comments, sub-issues, milestone, attachments.
   - `12345`, `AB#12345` or an ADO work item URL with tracker `ado` → ADO work item (`tracker: ado`). Read it per `ado-conventions`: type, title, state, description / repro steps / acceptance criteria, tags, parent, children, attachments.
   - An explicit form of the **other** tracker → one `AskUserQuestion`: use it as that tracker's item for this run (Recommended only if that tracker is set up) / cancel and change `tracker` in `.claude/dw.yaml`, `~/.claude/dw.yaml` or with `/config`. Never switch silently.
   - Free text → by `workflow_defaults.free_text_tracking`: `tracker` takes the **Create** option below and `local` the **Local item** option, both without this question; `ask` (default) → one `AskUserQuestion` ("How should '<text>' be tracked?"):
     - **Create GitHub issue** / **Create ADO work item** (by tracker): draft title + body (+ type label or ADO work item type), show it, create it per the conventions skill (Gate 4), then continue as that item. Apply the config without asking: GitHub adds `github.default_labels` (and `github.project` when set); ADO uses `ado.default_work_item_type` as the work item type when set, `ado.area_path` / `ado.iteration_path`, and links the new item under `ado.parent_id` (separate call) when set. Name labels, type and parent in the draft.
     - **Local item, no tracker**: `S next-local-id --root "${user_config.research_root}"` → `local-<n>` (`tracker: local`); the free text is the Source. Ask the type (bug / feature / task) in one `AskUserQuestion`.
   - Nothing given → ask for it.
2. **Map the type.**
   - GitHub: map labels with `github.type_labels` from the config. An issue with sub-issues counts as `epic`.
   - ADO: map `System.WorkItemType` with `ado.type_map` from the config.
   - No match or several matches → one question (bug / feature / task / epic).
3. **Item folder.** `S item-path --id <id> --title "<title>" --slug "<short description>" --root "${user_config.research_root}"` (an empty root means `<parent of main checkout>/<family>-research`). It reuses an existing folder for the same id. Write `<short description>` yourself: 3–5 plain words saying what the item is about. Folder layout and file roles: `${CLAUDE_PLUGIN_ROOT}/skills/start/references/item-folder.md`.
4. **spec.md `## Source`.** If new, create `spec.md` from `${CLAUDE_PLUGIN_ROOT}/templates/item/spec.md`, filling the frontmatter (`item_id`, `tracker`, `status: draft`) and the `## Source` section only; delete the `## Decisions` headings (the design step adds them). If it exists, append a dated `## Update <date>` section to Source only when the item changed. Never rewrite history.
5. **Parent context inheritance.** If the resolved item has a parent:
   - ADO: the `System.LinkTypes.Hierarchy-Reverse` relation (see `ado-conventions`).
   - GitHub: the parent issue via the GraphQL / sub-issues query (see `github-conventions`).
   - Look locally first in the effective research root (the folder holding `<item>`, also when `${user_config.research_root}` is empty): `<parentId>-*/spec.md` (and its `outcomes.md`), then `archive/<parentId>-*/`. If found, record `Parent decisions: <path>` under `## Source`.
   - If no local folder exists, read the parent's summary and acceptance criteria (read-only, one call) and record `Parent decisions: <short summary>` under `## Source`.
   - No parent → leave the line as `none`. Never write to the parent.
6. Report the item ref, type, item folder path and spec.md status.

## Exit Criteria
- `<item>/spec.md` exists with a filled `## Source` (type, tracker, URL, parent, `Parent decisions:`).
- Exit outcomes (the caller decides what follows):
  - `resolved` — item resolved, folder and spec.md ready; the item type is reported.
  - `cancelled` — the user declined to pick a tracker or item.
  - `unreachable` — the item could not be read; stop and report, never guess content.
