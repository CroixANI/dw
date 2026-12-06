# Changelog

## 0.4.0 — 2026-12-06

- 4-layer modular architecture (`agents/` → `steps/` → `workflows/` → `skills/`), YAML configuration (`.claude/dw.yaml`) and standalone `/dw:usage` for ad-hoc sessions.
- New `security-reviewer` agent (read-only AppSec passes), atomic `steps/security-review.md` and standalone `/dw:security-review [base-branch | item id]`. The orchestrator never dismisses an Important security finding: each goes to `runs/security-ledger.md` and is fixed or escalated to the user.
- `security-review` wired after `code-review` in `deliver`, `task-implement` and `bug-fix` (`workflow_defaults.security_review`: `always` | `auto` | `off`).
- `code-reviewer` narrowed to Bugs and Compliance.
- Added with zero edits to `hooks/*.js` or `scripts/dw-state.js`.

## 0.3.0 — 2026-12-01

- Azure DevOps as a second tracker (`tracker` option: `github` | `ado`). Code and PRs stay on GitHub. New options `ado_org`, `ado_project`, `ado_type_map`, `ado_mcp_servers`.
- New knowledge skill `ado-conventions` (ADO MCP with `az` fallback, attachments via `az rest`, child work items with a separate parent link, `AB#<id>` linking).
- `/dw:start` takes `AB#<id>` and work item URLs; type from `ado_type_map`; `/dw:split` creates child work items; commits `AB#<id> <summary>`, PR header `[AB#<id>](url)`.
- Gates: ADO MCP work item/wiki writes and `az boards` / `az devops` / `az rest` / REST writes to `dev.azure.com` are gate 4; `az repos` / `az pipelines` and ADO MCP repo/pipeline writes are gate 3.
- `dw-state.js init --tracker github|ado|local --source-url`; refs print `AB#<id>` for ADO items; state from the older ADO-only build (`ado_id`) is read as an ADO item.
- New eval `route-start-ado`.

## 0.2.0 — 2026-11-30

- Usage stats v2: stages, thresholds, help page, session claims, sticky skill attribution.
- Cleanup archives the item folder (`dw-state.js archive`).
- Smaller orchestrator context: `/clear` + `/dw:resume` recommended after planning and after the commit; test-runner writes its report to `<item>/runs/`; per-step deliver reference files; code-reviewer runs on opus; SubagentStop hook removed.
- Shorter skill/agent descriptions; review budget (no verdict = not reviewed, scoped re-review, ledger file); PR "Proof" line and secrets check before gate 3.

## 0.1.0 — 2026-11-11
Initial public release, derived from a private workflow plugin.

- Pipeline: issue → grill → plan (gate 1) → test-first → implement → simplify → one test run → fresh review → gated commit (gate 2) and PR (gate 3) → PR sweep.
- GitHub as tracker and PR host: issues via `gh` (optionally the GitHub MCP server), sub-issues for splits, `Closes #n` linking, gate 4 for issue writes.
- Optional issue: free text at `/dw:start` asks to create a GitHub issue or work on a local item (`local-<n>`).
- Stack-agnostic repo profiles (`.claude/dw.json`, personal `dw-repos.json`, presets, generic fallback) and `/dw:setup-repo`; presets for Node/TypeScript and .NET.
- Multi-repo items, test locks with hashes, plan-approval hash, usage stats and dashboard.
