---
step: evidence-collect
summary: Download item attachments and inline images into documents/ and dispatch log-analyst on logs and traces
phase: investigate
agents: [log-analyst]
reads: [spec.md, tracker attachments]
writes: [documents/, documents/log-analysis.md]
---

## Preconditions
- `<item>/spec.md` with `## Source` exists.
- Read-only toward the tracker: no comments, labels, tags or state changes. No code edits.

## Execution
1. **Download evidence.**
   - GitHub issue: find attachment links in the body and comments; download per `github-conventions` into `<item>/documents/attachment-<n>/` (extract archives, one folder per archive).
   - ADO work item: download the `AttachedFile` relations and images inlined in repro steps per `ado-conventions`, same layout.
   - Local item: ask the user for paths to any logs, traces or screenshots and copy them into `documents/`. Plain logs and traces go straight into `documents/`.
2. **Classify each evidence folder** by file names (do not read contents yourself):
   - logs, OpenTelemetry / Jaeger / Tempo trace exports, text crash dumps → `log-analyst`.
   - screenshots, small config or sample-data files → note them for the researcher.
3. **Dispatch** one `log-analyst` call per log/trace folder, in parallel: the files, the bug summary and the question "what failed, when, and where in code". Collect the results into `<item>/documents/log-analysis.md`.
4. If there are no attachments and no logs, skip cleanly: report that and write nothing.

## Exit Criteria
- Attachments are under `<item>/documents/`; `documents/log-analysis.md` exists when logs or traces were analysed.
- Exit outcomes:
  - `collected` — evidence downloaded; log analysis written when applicable.
  - `no-evidence` — nothing to download or analyse.
