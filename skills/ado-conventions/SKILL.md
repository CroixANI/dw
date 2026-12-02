---
name: ado-conventions
description: 'Azure DevOps facts and gotchas for dw when tracker=ado (work items, attachments, child items, comments, AB# linking to GitHub commits and PRs). Use whenever a dw skill reads from or writes to ADO work items.'
user-invocable: false
---

# Azure DevOps conventions (tracker = `ado`)

**Settings** come from `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" profile` → `ado` (resolved from `.claude/dw.yaml`, `dw-repos.yaml`, `~/.claude/dw.yaml` and the plugin options). Use `ado.org`, `ado.project`, `ado.team`, `ado.area_path`, `ado.iteration_path`, `ado.default_work_item_type`, `ado.parent_id`, `ado.wiki.identifier` and `ado.wiki.root_path` directly, without asking the user for anything configured. If org or project is neither configured nor given by a work item URL, stop and ask the user to set it in `.claude/dw.yaml` (`/dw:setup-repo`) or with `/config`; never guess. `<org>`, `<project>` below are these values; quote them in shell commands.
ADO is the source of truth for work items; the item folder holds working copies that carry the id. Code and pull requests stay on GitHub (see `github-conventions` for `gh`, `pr` for PRs).
Reads are free. **Every ADO write (work items, links, comments, wiki) is gate 4** (a hook asks the user); show what you are about to write in ≤ 5 lines before the call.

## Tools
- Prefer the Azure DevOps MCP server (`mcp__azure-devops__*`, or the names in `${user_config.ado_mcp_servers}`): `wit_get_work_item`, `wit_get_work_items_batch_by_ids`, `search_workitem`, `wit_create_work_item`, `wit_update_work_item`, `wit_work_items_link`, `wit_add_work_item_comment`.
- Fallback: the `az` CLI with the devops extension (`az boards work-item show --id <id> --org https://dev.azure.com/<org>`), logged in with `az login`. Keep output compact: `--query` / `-o json` and read only the fields you need.
- Neither available: stop and say what to install (ADO MCP server, or `az extension add --name azure-devops`). Never fall back to scraping the web UI.

## Read a work item
- Ids: `12345`, `AB#12345` or `https://dev.azure.com/<org>/<project>/_workitems/edit/12345` (also `<org>.visualstudio.com`). A URL gives org and project; if they differ from the options, use the URL's and record it in `spec.md`.
- Fields: `System.WorkItemType`, `System.Title`, `System.State`, `System.Description`, `Microsoft.VSTS.TCM.ReproSteps` (bugs), `Microsoft.VSTS.Common.AcceptanceCriteria`, `System.Tags`, `System.AreaPath`, `System.IterationPath`. Expand `relations` for parent (`System.LinkTypes.Hierarchy-Reverse`), children (`…-Forward`), attachments and links.
- Description, repro steps and acceptance criteria are HTML: convert to markdown for `spec.md` `## Source`, trimmed.
- Comments: `wit_list_work_item_comments` (MCP) — read the latest few only.
- Unreachable item: stop and report. Never guess a type or content.

## Types
Map `System.WorkItemType` with `ado.type_map` (`{type: [Work Item Types]}`). No match → ask the user; never guess. When dw creates a child, the child type is the first ADO type of the next level down that exists in the project (Feature/Epic → the `feature` types, e.g. Product Backlog Item; PBI/User Story → `task`).

## Attachments
1. From `relations`, take `rel == "AttachedFile"`; the attachment id is the last segment of `url`, the name is `attributes.name`.
2. Create `<item>/documents/attachment-<n>/` first, URL-encode `<name>` in the query string (spaces, etc.), and download with the existing `az login` (no PAT prompt, never print a token):
   `az rest --method get --resource 499b84ac-1321-427f-aa17-267ca6975798 --uri "https://dev.azure.com/<org>/_apis/wit/attachments/<id>?fileName=<url-encoded-name>&api-version=7.1" --output-file "<item>/documents/attachment-<n>/<name>"`
3. Extract archives into the same folder (`tar -xf` / `unzip -q`, or `Expand-Archive` in PowerShell). Images inlined in the HTML description (`<img src=".../_apis/wit/attachments/...">`) download the same way. Reading is not a write, so no gate.

## Create and edit (gate 4)
- Create: `wit_create_work_item` (project, type, `System.Title`, `System.Description` as HTML, `System.AreaPath`/`System.IterationPath` from `ado.area_path`/`ado.iteration_path` when configured, else optionally copied from the parent). It returns the id.
- `@CurrentIteration` is a query macro, not a storable path: resolve it first (read-only: `az boards iteration team list --team "<ado.team>" --timeframe current --org https://dev.azure.com/<org> --project "<project>"`). Without a team or a result, copy the parent's iteration (or omit it) and say so.
- Parent link **in a separate call**: `wit_work_items_link` with `type: "parent"` (or `az boards work-item relation add --id <child> --relation-type parent --target-id <parent>`). Setting `System.Parent` at creation does not reliably show on boards. `az boards work-item create` has no `--parent`.
- State: `az boards work-item update --id <id> --state <state>` (or `wit_update_work_item` on `System.State`). State names differ per process template: read the item's current state and the allowed values; never invent one.
- Comments: HTML via `wit_add_work_item_comment` (`format: "html"`) or `System.History`, ending with `<p>🤖 Written by <a href="https://claude.ai/code">Claude Code</a></p>`.
- dw never changes state, assignee, iteration or fields the user did not ask for.

## Wiki
Wiki pages hold design documents and ADR-style notes. Org and project as above; the wiki is `ado.wiki.identifier` and new pages go under `ado.wiki.root_path` when configured; otherwise the project wiki unless the repo's `CLAUDE.md` or a companion plugin names another wiki or root path.
- **Read (free):** MCP `wiki_get_page` (by wiki identifier + path, or page URL; `includeContent`), `wiki_get_page_content`, `wiki_list_pages`, `wiki_list_wikis`, and `search_wiki` for full-text lookups. CLI fallback: `az devops wiki page show --wiki <name> --path "/Parent/Page" --org https://dev.azure.com/<org> --project "<project>"`.
- **Write (gate 4):** MCP `wiki_create_or_update_page` (wiki, path, markdown content; updating an existing page needs its current ETag/version, so read it first). CLI fallback: `az devops wiki page create --wiki <name> --path "/Parent/Page" --file-path <md file> --org https://dev.azure.com/<org> --project "<project>"` and `az devops wiki page update` (same flags plus `--version <etag>`). Show the target path and a ≤ 5-line summary before the call; never overwrite a page you have not just read.
- Paths use `/` and the page title is the last segment; spaces in titles are stored as `-` in the URL. Keep content markdown, no raw HTML, and end with `🤖 Written by [Claude Code](https://claude.ai/code)`.
- Never delete or move pages.

## Linking with GitHub
- Commit subject: `AB#<id> <imperative summary>`. PR body first line: `[AB#<id>](<work item url>)` (plus `· Parent: [AB#<parent>](<url>)` when there is one). With the Azure Boards GitHub app installed, `AB#<id>` in a commit or PR links them to the work item; `Fixes AB#<id>` in the PR body also moves the item to done on merge — use it only when the user asks.
- A bare `#<n>` means a GitHub issue or PR, never an ADO item.
- Do not post PR link or commit SHA comments on the work item unless the user asks: `AB#<id>` is the linkage.
- Local items (`local-<n>`) have no work item: no ref in commits or PRs. If the user later wants one, create it (gate 4) and add its URL to `spec.md` `## Source`; the item id stays `local-<n>`.

## Gotchas
- MCP responses for work items with many relations or long HTML are large: ask for the fields you need, and never paste raw HTML into chat.
- `az boards query --wiql` needs `--org` and `--project` (or `az devops configure --defaults`).
- `api-version=7.1` works for cloud ADO; an on-premises Azure DevOps Server may need an older version (`6.0`).
- Rate limits: one batched read (`wit_get_work_items_batch_by_ids`) beats many single reads; never poll in a loop.

A companion plugin or the repo's `CLAUDE.md` may add organisation rules (state names, required fields, PR checks, wiki). Follow them on top of this skill.
