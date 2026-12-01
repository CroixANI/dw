Closes #{{ID}} {{· Part of #{{PARENT}} }}{{· Design: [{{DESIGN_TITLE}}]({{DESIGN_URL}}) }}{{· Also: {{repo}}#{{n}} }}
<!-- GitHub item: as above; keep "Closes #<id>" on a line of its own so GitHub closes the issue on merge.
     ADO item (tracker: ado): start the line with "[AB#{{ID}}]({{WORK_ITEM_URL}})" instead of "Closes #...", and "· Parent: [AB#{{PARENT}}]({{PARENT_URL}})" instead of "Part of #..."; never a bare #<id> for a work item.
     Local item: drop the tracker ref; keep the other segments that exist, or delete this line. -->

## Why

{{One short paragraph: what is wrong or missing today, the risk or invariant at stake, why this change now.}}

## What

- **{{Component or area}}:** {{specific behaviour - names, flags, config keys, ordering, failure behaviour}}
- **{{Component or area}}:** {{...}}
- **Not changed:** {{explicit non-goals a reviewer might wonder about; delete if none}}
- **Proof:** {{one line of what was observed: e.g. "repro test X red → green; tests passed; format clean"; UI: "ran the app and checked <flow>"}}

{{```mermaid block - only when /dw:pr rules say a diagram earns its place; else delete this line}}

{{Depends on: #{{PR_NUMBER}}   <- stacked PRs only; delete otherwise}}

🤖 Generated with [Claude Code](https://claude.com/claude-code)
