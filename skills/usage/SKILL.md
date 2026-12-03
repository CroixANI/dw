---
name: usage
description: 'Token and estimated-dollar usage of a dw item, or of ad-hoc work without one, into usage.md/json plus the dashboard. Use for "usage stats", "what did this cost", "collect usage", or after the PR is merged.'
argument-hint: "[item id]"
---

# /dw:usage $ARGUMENTS

Read-only on transcripts; writes only inside the research root. Costs are list-price **estimates** (a subscription is not billed per token); prices live in `${CLAUDE_PLUGIN_ROOT}/scripts/usage-prices.json`; areas, stages and thresholds live in `${CLAUDE_PLUGIN_ROOT}/scripts/usage-config.json` (a `usage-config.yaml` beside it is optional; override any key in `<research root>/usage-config.local.json` or `.local.yaml`).

Pick the mode: with an argument, or when `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" status` shows an active item, follow **Item**. With no argument and `{ "active": false }`, follow **Standalone**; do not stop or ask for an id.

## Item

1. Id: the argument (`42`, `AB#12345` or `local-3`), else the active item (`node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js" status`).
2. `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-usage.js" item --id <id> [--root "${user_config.research_root}"]` — writes `<item>/usage.json` + `usage.md` and prints one JSON line including `signals`. Omit `--root` when empty.
   - Work done in the main checkout on the default branch has no id in `cwd`/branch and is guessed from the dominant id of its session; `--session <session id[,id]>` stores an explicit session claim in `usage.json` (wins over the guess).
   - A folder without an item id: `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-usage.js" item --item-dir <folder> --session <session id[,id]>`.
3. `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-usage.js" report [--root ...]` — rebuilds `<research root>/usage-dashboard.html` and `usage-help.html`, scanning transcripts for coverage (`--no-scan` skips the coverage scan).
4. Reply in ≤ 6 lines: est. $, active time, top two stages, signals that fired (by label), dashboard path. Do not paste the tables.

## Standalone (ad-hoc work, no dw item)

1. Ask **one** `AskUserQuestion` call with these two questions, and nothing else:
   - **Task**: the work in plain words. First option: your own 3-6 word summary of this conversation, marked `(Recommended)`; second: another plausible wording. Custom text goes through *Other*.
   - **Category / size**: `adhoc - no size (Recommended)`, `task (S)`, `task (M)`, `bug (S)`. Other combinations, such as `feature (M)`, go through *Other*.
2. Run once. `<type>` is `adhoc|task|bug|feature`; add `--size XS|S|M|L|XL` only when a size was chosen; omit `--root` when empty. The title is user text: pass it in single quotes, writing each `'` inside it as `'\''`.
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-usage.js" adhoc --title '<title>' --type <type> [--size <size>] --session auto --root "${user_config.research_root}"
   ```
   It stores `<research root>/archive/adhoc-<date>-<slug>/usage.json` + `usage.md` and rebuilds the dashboard; no separate `report` run. Running it again in the same session updates that folder (a size stored earlier is kept). A session in which any work ran in an item's worktree or branch counts for that item and is refused: suggest `/dw:usage <id>`.
3. Reply in ≤ 6 lines: est. $, calls, signals that fired, folder, path to `usage-dashboard.html`. If the command fails, report its message.

## Both modes

Safe to re-run at any time. When no transcript matches, the command fails and the old `usage.json` is kept. Transcripts are deleted after `cleanupPeriodDays` (default 30): collect before they expire.
