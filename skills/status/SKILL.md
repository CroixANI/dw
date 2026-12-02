---
name: status
description: 'Show where the current dw item stands - phase, worktree, test lock, fix cycles, PR. Use for "dw status", "where are we", or before deciding the next pipeline step.'
---

# /dw:status

`S` = `node "${CLAUDE_PLUGIN_ROOT}/scripts/dw-state.js"`.

1. Run `S status` (in a worktree) — or, in the main checkout, `S find` to list all bound worktrees (each entry includes `workflow` and `phase`).
2. When an item is active, run `S next-step` to get the active `workflow`, `current` step (`steps/<name>.md`), `next` step, `loop`, and `reset_after` flag; with bound repos also run `S repos`. Read only `plan.md` frontmatter (`workflow`, `test_mode`, `fix_cycles`, `pr`, `prs`, `repos`) and `history.md` headings + `PRs:` lines.
3. Reply in ≤ 6 lines: `<ref> <type>` (`#42`, `AB#12345`, or `local-3`) · workflow · phase · branch/worktree · test mode · locked tests · fix cycles · iteration N and PRs (one line per repo when several are bound), then the active/next step from `S next-step`.
