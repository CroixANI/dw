---
item_id: {{ID}}          # 42 (GitHub issue) | 12345 (ADO work item) | local-3 (local item)
tracker: {{github|ado|local}}
status: draft            # draft | agreed (user confirmed shared understanding)
---
# Spec — {{REF}} {{TITLE}}

## Source
- **Type:** {{bug|feature|task|epic}}   **State:** {{open|closed|local}}   **Labels / Tags:** {{LABELS}}   **Milestone / Iteration:** {{MILESTONE or ITERATION or "none"}}
- **Issue / Work item:** {{ISSUE_URL or WORK_ITEM_URL or "local item, no tracker"}}
- **Parent:** {{#PARENT or AB#PARENT and title, or "none"}}
- **Parent decisions:** {{optional: path to the parent's spec.md / outcomes.md or a short summary of settled parent decisions, or "none"}}
- **Links:** {{design docs and other URLs from the body or comments, or "none" - /dw:pr puts them in the PR header}}
- **Fetched:** {{UTC_TIMESTAMP}}

### Description
{{DESCRIPTION — issue body or work item description (markdown, trimmed), or the user's words for a local item}}

### Repro steps / Acceptance criteria
{{REPRO_STEPS or ACCEPTANCE_CRITERIA}}

### Attachments
- {{name}} ({{size}}) — {{downloaded to documents/... | not downloaded}}

### Goal of this run
{{one line: "root-cause investigation, no code, no tracker writes" | "deliver: design → plan → code → PR" | "split into child items" | "scope investigation"}}

<!-- Source is append-only. If the issue or work item changes later, add a dated "## Update <date>" section instead of rewriting. The tracker stays the source of truth. /dw:start writes everything above this line; /dw:grill adds everything below. -->

## Decisions
Design decisions from the /dw:grill session. Facts came from lookups; decisions are the user's.
Each line: decision — one-line rationale. plan.md is built from this file.

### Affected modules and contract boundaries (public API, messages/events, persistence)
- ...
### Reuse vs new abstractions
- ...
### Data and migration impact
- ...
### Backward compatibility
- ...
### Error handling and observability (logs / traces / metrics)
- ...
### Security
- ...
### Rollout (feature flags, config)
- ...
### Test strategy (test-first vs code-first, which test levels)
- ...
### PR split strategy
- ...
### Out of scope
- ...
### Open questions (carried forward, never silently assumed)
- ...
