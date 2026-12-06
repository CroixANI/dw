'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseYaml, parseYamlSafe, parseFrontmatter } = require('../lib/yaml');
const wf = require('../lib/workflows');

const ROOT = path.resolve(__dirname, '../..');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-arch-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

// ---------- 1. hooks/lib/yaml.js unit tests ----------

test('yaml: comments, scalars, quoted strings, and escape sequences', () => {
  const doc = [
    '# Leading comment',
    'plain: hello world # inline comment',
    'url: https://example.com/a#anchor # trailing comment',
    'ado_ref: AB#12345',
    "single: 'quoted # not a comment''s value'",
    'double: "line1\\nline2\\t\\"quoted\\"\\\\end" # after double',
    'bool_t: true',
    'bool_f: false',
    'int_val: 42',
    'neg_int: -7',
    'float_val: 3.14',
    'null_word: null',
    'null_tilde: ~',
    'null_empty:',
    '',
    '  # indented comment',
  ].join('\n');

  assert.deepStrictEqual(parseYaml(doc), {
    plain: 'hello world',
    url: 'https://example.com/a#anchor',
    ado_ref: 'AB#12345',
    single: "quoted # not a comment's value",
    double: 'line1\nline2\t"quoted"\\end',
    bool_t: true,
    bool_f: false,
    int_val: 42,
    neg_int: -7,
    float_val: 3.14,
    null_word: null,
    null_tilde: null,
    null_empty: null,
  });
});

test('yaml: nested maps (ado.wiki), inline & block arrays, empty collections, JSON fast-path', () => {
  const doc = [
    'ado:',
    '  org: acme',
    '  wiki:',
    '    name: Engineering',
    '    root: /Architecture',
    'inline_arr: [a, "b, c", \'d\', 10, true, null]',
    'empty_arr: []',
    'empty_map: {}',
    'block_arr:',
    '  - alpha',
    '  - beta',
    'flush_arr:',
    '- one',
    '- two',
  ].join('\n');

  assert.deepStrictEqual(parseYaml(doc), {
    ado: {
      org: 'acme',
      wiki: {
        name: 'Engineering',
        root: '/Architecture',
      },
    },
    inline_arr: ['a', 'b, c', 'd', 10, true, null],
    empty_arr: [],
    empty_map: {},
    block_arr: ['alpha', 'beta'],
    flush_arr: ['one', 'two'],
  });

  assert.deepStrictEqual(parseYaml('{"a": 1, "b": [true, null]}'), { a: 1, b: [true, null] });
  assert.deepStrictEqual(parseYaml('[1, 2, 3]'), [1, 2, 3]);
  assert.strictEqual(parseYaml(''), null);
  assert.strictEqual(parseYaml('# only comment\n'), null);
});

test('yaml: list of objects (steps with nested loop)', () => {
  const doc = [
    'workflow: deliver',
    'summary: Full delivery pipeline',
    'steps:',
    '  - step: workspace-init',
    '  - step: plan',
    '    when: not_approved',
    '  - step: verify',
    '    loop:',
    '      max: 3',
    '      then: review',
    '      run:',
    '        - implement',
    '        - verify',
    '  - step: commit',
  ].join('\n');

  assert.deepStrictEqual(parseYaml(doc), {
    workflow: 'deliver',
    summary: 'Full delivery pipeline',
    steps: [
      { step: 'workspace-init' },
      { step: 'plan', when: 'not_approved' },
      {
        step: 'verify',
        loop: {
          max: 3,
          then: 'review',
          run: ['implement', 'verify'],
        },
      },
      { step: 'commit' },
    ],
  });
});

test('yaml: parseFrontmatter handles present, absent, empty, and CRLF frontmatter', () => {
  const md = '---\r\nstep: plan\r\nphase: null\r\nagents: [researcher]\r\n---\r\n\r\n## Preconditions\r\nReady.\r\n';
  const parsed = parseFrontmatter(md);
  assert.deepStrictEqual(parsed.frontmatter, { step: 'plan', phase: null, agents: ['researcher'] });
  assert.strictEqual(parsed.body, '\n## Preconditions\nReady.\n');

  const noFm = '# Just a heading\nBody text.\n';
  assert.deepStrictEqual(parseFrontmatter(noFm), { frontmatter: null, body: noFm });

  const emptyFm = '---\n---\nBody.\n';
  assert.deepStrictEqual(parseFrontmatter(emptyFm), { frontmatter: {}, body: 'Body.\n' });
});

test('yaml: tab indentation and malformed input reject cleanly and safely via parseYamlSafe', () => {
  assert.throws(() => parseYaml('a:\n\tb: 1\n'), /tab/i);
  const tabRes = parseYamlSafe('a:\n\tb: 1\n');
  assert.strictEqual(tabRes.value, null);
  assert.ok(tabRes.error instanceof Error);
  assert.match(tabRes.error.message, /tab/i);

  const badQuote = parseYamlSafe('a: "unterminated');
  assert.strictEqual(badQuote.value, null);
  assert.ok(badQuote.error instanceof Error);

  const badJson = parseYamlSafe('{\n  "a": \n}');
  assert.strictEqual(badJson.value, null);
  assert.ok(badJson.error instanceof Error);

  const ok = parseYamlSafe('ok: true');
  assert.strictEqual(ok.error, null);
  assert.deepStrictEqual(ok.value, { ok: true });
});

test('yaml: edge cases (apostrophes, flow comments/trailing commas, compact flow maps, seq indent, __proto__)', () => {
  assert.deepStrictEqual(parseYaml("summary: Don't break # comment\narr: [don't, can't]\nsingle_arr: [don't]\n"), {
    summary: "Don't break",
    arr: ["don't", "can't"],
    single_arr: ["don't"],
  });
  assert.deepStrictEqual(parseYaml('[a, b] # trailing comment'), ['a', 'b']);
  assert.deepStrictEqual(parseYaml('arr: [a, b,]\nmeta: {"a":1,"b":"x:y"}\n'), {
    arr: ['a', 'b'],
    meta: { a: 1, b: 'x:y' },
  });

  // Strict sibling indentation in sequence-of-mappings
  assert.throws(() => parseYaml('steps:\n  - step: plan\n      wrong_indent: 1\n'), /indentation/i);
  assert.throws(() => parseYaml('steps:\n  - step: plan\n   wrong_indent: 1\n'), /indentation/i);

  // __proto__ must not mutate prototype chain
  const protoDoc = parseYaml('__proto__:\n  polluted: true\nsafe: 1\n');
  assert.strictEqual(Object.getPrototypeOf(protoDoc), Object.prototype);
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(protoDoc.safe, 1);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(protoDoc, '__proto__'), true);
});

// ---------- 2. steps/*.md contract rules ----------

test('steps: repo steps/*.md all satisfy step schema contracts (graceful when absent)', () => {
  const steps = wf.loadSteps(ROOT);
  const validPhases = wf.readValidPhases(ROOT);
  const agentsDir = path.join(ROOT, 'agents');
  for (const record of Object.values(steps)) {
    const errors = wf.validateStep(record, { rootDir: ROOT, agentsDir, validPhases });
    assert.deepStrictEqual(errors, [], errors.join('\n'));
  }
});

test('steps: synthetic fixtures validate all required keys, heading order, step-number ban, and agent existence', () => {
  withTempDir((dir) => {
    writeFile(path.join(dir, 'agents', 'researcher.md'), '---\nname: researcher\n---\n');
    const validStep = [
      '---',
      'step: plan',
      'summary: Create an implementation plan',
      'phase: plan',
      'agents: [researcher]',
      'reads: [spec.md]',
      'writes: [plan.md]',
      '---',
      '',
      '## Preconditions',
      'Spec exists.',
      '',
      '## Execution',
      'Draft the plan.',
      '',
      '```markdown',
      '## Ignored heading inside fenced code',
      '```',
      '',
      '## Exit Criteria',
      'Plan is written.',
    ].join('\n');
    writeFile(path.join(dir, 'steps', 'plan.md'), validStep);

    const nullPhaseStep = [
      '---',
      'step: workspace-init',
      'summary: Initialize worktree',
      'phase: null',
      'agents: []',
      'reads: []',
      'writes: []',
      '---',
      '## Preconditions',
      '## Execution',
      '## Exit Criteria',
    ].join('\n');
    writeFile(path.join(dir, 'steps', 'workspace-init.md'), nullPhaseStep);

    const steps = wf.loadSteps(dir);
    assert.deepStrictEqual(wf.validateStep(steps.plan, { rootDir: dir }), []);
    assert.deepStrictEqual(wf.validateStep(steps['workspace-init'], { rootDir: dir }), []);

    // Invalid step: mismatched name, empty summary, bad phase, unknown agent, wrong heading order, hardcoded step number, legacy ref
    const badStep = [
      '---',
      'step: wrong-name',
      'summary: ""',
      'phase: nonexistent',
      'agents: [ghost-agent]',
      'reads: not-an-array',
      'writes: not-an-array',
      '---',
      '## Execution',
      'See Step 3a and skills/deliver/references/step-1.md for details.',
      '## Preconditions',
    ].join('\n');
    writeFile(path.join(dir, 'steps', 'broken.md'), badStep);

    const badRecord = wf.loadSteps(dir).broken;
    const errors = wf.validateStep(badRecord, { rootDir: dir });
    assert.ok(errors.some((e) => e.includes("must match filename 'broken'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes("'summary'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes("'phase'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes("agent 'ghost-agent'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes("'reads'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes("'writes'")), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes('## Exit Criteria')), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes('Step 3a')), errors.join('\n'));
    assert.ok(errors.some((e) => e.includes('skills/deliver/references/step-')), errors.join('\n'));

    // Out-of-order headings specifically
    const reordered = [
      '---',
      'step: reordered',
      'summary: Out of order',
      'phase: null',
      'agents: []',
      'reads: []',
      'writes: []',
      '---',
      '## Execution',
      '## Preconditions',
      '## Exit Criteria',
    ].join('\n');
    writeFile(path.join(dir, 'steps', 'reordered.md'), reordered);
    const orderErrors = wf.validateStep(wf.loadSteps(dir).reordered, { rootDir: dir });
    assert.ok(orderErrors.some((e) => e.includes('must appear in order')), orderErrors.join('\n'));

    // Path traversal in agents: and malformed YAML frontmatter captured safely by loader
    writeFile(path.join(dir, 'README.md'), '# root readme\n');
    writeFile(
      path.join(dir, 'steps', 'traversal.md'),
      '---\nstep: traversal\nsummary: bad agent\nphase: null\nagents: [../README]\nreads: []\nwrites: []\n---\n## Preconditions\n## Execution\n## Exit Criteria\n'
    );
    writeFile(path.join(dir, 'steps', 'bad-yaml.md'), '---\nstep: bad-yaml\n\tphase: null\n---\n');

    const loadedWithBad = wf.loadSteps(dir);
    const traversalErrors = wf.validateStep(loadedWithBad.traversal, { rootDir: dir });
    assert.ok(traversalErrors.some((e) => e.includes("invalid agent name '../README'")), traversalErrors.join('\n'));

    assert.ok(loadedWithBad['bad-yaml'].parseError);
    const badYamlErrors = wf.validateStep(loadedWithBad['bad-yaml'], { rootDir: dir });
    assert.ok(badYamlErrors.some((e) => e.includes("step 'bad-yaml'") && /tab/i.test(e)), badYamlErrors.join('\n'));
  });
});

// ---------- 3. workflows/*.md contract rules ----------

test('workflows: repo workflows/*.md all satisfy workflow schema contracts (graceful when absent)', () => {
  const steps = wf.loadSteps(ROOT);
  const workflows = wf.loadWorkflows(ROOT);
  for (const record of Object.values(workflows)) {
    const errors = wf.validateWorkflow(record, { steps });
    assert.deepStrictEqual(errors, [], errors.join('\n'));
  }
});

test('workflows: synthetic fixtures validate step refs, loop.max, and code-editing safety invariant', () => {
  withTempDir((dir) => {
    for (const name of ['workspace-init', 'plan', 'implement', 'verify', 'review']) {
      writeFile(
        path.join(dir, 'steps', `${name}.md`),
        `---\nstep: ${name}\nsummary: ${name}\nphase: null\nagents: []\nreads: []\nwrites: []\n---\n## Preconditions\n## Execution\n## Exit Criteria\n`
      );
    }

    const validWorkflow = [
      '---',
      'workflow: deliver',
      'summary: Standard delivery',
      'steps:',
      '  - step: workspace-init',
      '  - step: plan',
      '  - step: implement',
      '  - step: verify',
      '    loop:',
      '      max: 3',
      '      then: review',
      '      run:',
      '        - implement',
      '        - verify',
      '---',
      'Body.',
    ].join('\n');
    writeFile(path.join(dir, 'workflows', 'deliver.md'), validWorkflow);

    const invalidRefsAndLoop = [
      '---',
      'workflow: wrong-id',
      'summary: ""',
      'steps:',
      '  - step: missing-step',
      '    loop:',
      '      max: 0',
      '      then: missing-then',
      '      run:',
      '        - missing-run',
      '---',
    ].join('\n');
    writeFile(path.join(dir, 'workflows', 'bad-refs.md'), invalidRefsAndLoop);

    const unsafeOrder = [
      '---',
      'workflow: unsafe',
      'summary: Edits code before plan and workspace-init',
      'steps:',
      '  - step: implement',
      '  - step: plan',
      '---',
    ].join('\n');
    writeFile(path.join(dir, 'workflows', 'unsafe.md'), unsafeOrder);

    const steps = wf.loadSteps(dir);
    const workflows = wf.loadWorkflows(dir);

    assert.deepStrictEqual(wf.validateWorkflow(workflows.deliver, { steps }), []);

    const badErrors = wf.validateWorkflow(workflows['bad-refs'], { steps });
    assert.ok(badErrors.some((e) => e.includes("must match filename 'bad-refs'")), badErrors.join('\n'));
    assert.ok(badErrors.some((e) => e.includes("'summary'")), badErrors.join('\n'));
    assert.ok(badErrors.some((e) => e.includes('missing-step')), badErrors.join('\n'));
    assert.ok(badErrors.some((e) => e.includes('loop.max')), badErrors.join('\n'));
    assert.ok(badErrors.some((e) => e.includes('missing-then')), badErrors.join('\n'));
    assert.ok(badErrors.some((e) => e.includes('missing-run')), badErrors.join('\n'));

    const unsafeErrors = wf.validateWorkflow(workflows.unsafe, { steps });
    assert.ok(unsafeErrors.some((e) => e.includes('workspace-init')), unsafeErrors.join('\n'));
    assert.ok(unsafeErrors.some((e) => e.includes('plan')), unsafeErrors.join('\n'));

    // Empty loop: / loop.run: / loop.then: (parsed as null) must fail validation, and rootDir auto-loads steps
    writeFile(
      path.join(dir, 'workflows', 'null-loop.md'),
      '---\nworkflow: null-loop\nsummary: Null loop fields\nsteps:\n  - step: workspace-init\n    loop:\n  - step: plan\n    loop:\n      max: 2\n      then:\n      run:\n---\n'
    );
    const nullLoopErrors = wf.validateWorkflow(wf.loadWorkflows(dir)['null-loop'], { rootDir: dir });
    assert.ok(nullLoopErrors.some((e) => e.includes('steps[0].loop must be a mapping')), nullLoopErrors.join('\n'));
    assert.ok(nullLoopErrors.some((e) => e.includes('steps[1].loop.then')), nullLoopErrors.join('\n'));
    assert.ok(nullLoopErrors.some((e) => e.includes('steps[1].loop.run must be an array')), nullLoopErrors.join('\n'));
  });
});

// ---------- 4. Plugin-wide invariants ----------

test('invariants: read-only agents must not include Edit or Write in tools', () => {
  const agentsDir = path.join(ROOT, 'agents');
  const readOnlyFixed = new Set(['researcher', 'complexity-estimator', 'code-reviewer']);
  const agentFiles = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).sort();
  let checked = 0;

  for (const file of agentFiles) {
    const name = file.slice(0, -3);
    if (!readOnlyFixed.has(name) && !name.endsWith('-reviewer')) continue;
    checked++;
    const raw = fs.readFileSync(path.join(agentsDir, file), 'utf8');
    const { frontmatter } = parseFrontmatter(raw);
    assert.ok(frontmatter, `missing frontmatter in agents/${file}`);
    const toolsRaw = frontmatter.tools;
    const tools = Array.isArray(toolsRaw)
      ? toolsRaw.map((t) => String(t).trim())
      : typeof toolsRaw === 'string'
        ? toolsRaw.split(',').map((t) => t.trim()).filter(Boolean)
        : [];
    assert.ok(tools.length > 0, `read-only agent '${name}' must explicitly declare tools`);
    assert.ok(!tools.includes('Edit'), `read-only agent '${name}' must not have Edit tool`);
    assert.ok(!tools.includes('Write'), `read-only agent '${name}' must not have Write tool`);
  }
  assert.ok(checked >= 3, `expected at least 3 read-only agents, checked ${checked}`);
});

test('invariants: version sync across package.json, plugin.json, and marketplace.json', () => {
  const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const pluginVer = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const marketVer = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins[0].version;
  assert.strictEqual(pkgVer, pluginVer, 'package.json and plugin.json versions must match');
  assert.strictEqual(pkgVer, marketVer, 'package.json and marketplace.json versions must match');
});

test('invariants: description byte budget across skills/*/SKILL.md and agents/*.md is under 6000 bytes', () => {
  const skillDirs = fs.readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory());
  const skillFiles = skillDirs.map((d) => path.join(ROOT, 'skills', d.name, 'SKILL.md'));
  const agentFiles = fs
    .readdirSync(path.join(ROOT, 'agents'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => path.join(ROOT, 'agents', f));

  let totalBytes = 0;
  for (const file of [...skillFiles, ...agentFiles]) {
    const raw = fs.readFileSync(file, 'utf8');
    const m = raw.match(/^description:.*$/m);
    assert.ok(m, `missing description line in ${file}`);
    totalBytes += Buffer.byteLength(m[0] + '\n', 'utf8');
  }
  assert.ok(totalBytes < 6000, `description budget exceeded: ${totalBytes} >= 6000 bytes`);
});

test('invariants: every agent and user-invocable skill is mapped to a usage stage', () => {
  const { loadConfig } = require('../../scripts/dw-usage');
  const mapped = new Set(Object.values(loadConfig(null).stages || {}).flat());
  const agents = fs
    .readdirSync(path.join(ROOT, 'agents'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => 'dw:' + f.slice(0, -3));
  const skills = fs
    .readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .filter((d) => {
      const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(ROOT, 'skills', d.name, 'SKILL.md'), 'utf8'));
      return !frontmatter || frontmatter['user-invocable'] !== false;
    })
    .map((d) => 'dw:' + d.name);
  assert.ok(agents.length && skills.length);
  const missing = [...agents, ...skills].filter((n) => !mapped.has(n));
  assert.deepStrictEqual(missing, [], 'add these under "stages" in scripts/usage-config.{json,yaml}, or they count as "other"');
});

test('invariants: workflows.readValidPhases stays in sync with scripts/dw-state.js PHASES', () => {
  const phases = wf.readValidPhases(ROOT);
  assert.deepStrictEqual(phases, wf.DEFAULT_PHASES);
});

test('steps: discovery, design and split atomic steps exist with expected phases and agents', () => {
  const steps = wf.loadSteps(ROOT);
  const expected = {
    intake: ['intake', ['researcher']],
    'iteration-init': [null, []],
    'evidence-collect': ['investigate', ['log-analyst']],
    'root-cause': ['investigate', ['researcher']],
    'scope-research': ['investigate', ['researcher']],
    grill: ['design', ['researcher']],
    'design-doc': ['design', ['researcher']],
    'split-draft': ['design', ['researcher']],
    'split-create': ['done', []],
  };
  for (const [name, [phase, agents]] of Object.entries(expected)) {
    assert.ok(steps[name], `missing steps/${name}.md`);
    assert.strictEqual(steps[name].frontmatter.phase, phase, `${name} phase`);
    assert.deepStrictEqual(steps[name].frontmatter.agents, agents, `${name} agents`);
  }
  const grillSkill = fs.readFileSync(path.join(ROOT, 'skills', 'grill', 'SKILL.md'), 'utf8');
  assert.ok(grillSkill.includes('steps/grill.md'));
  assert.ok(grillSkill.split('\n').length <= 20, 'grill SKILL.md must stay a thin wrapper');
  assert.match(fs.readFileSync(path.join(ROOT, 'skills', 'ado-conventions', 'SKILL.md'), 'utf8'), /^## Wiki/m);
  assert.ok(fs.readFileSync(path.join(ROOT, 'templates', 'item', 'spec.md'), 'utf8').includes('Parent decisions'));
});

test('steps: deliver build/review/ship atomic steps exist with expected phases, agents, thin wrappers, and no legacy references', () => {
  const steps = wf.loadSteps(ROOT);
  const expected = {
    'workspace-init': [null, []],
    plan: ['plan', ['researcher']],
    'bind-repos': [null, []],
    estimate: [null, ['complexity-estimator']],
    'red-tests': ['tests', ['test-author']],
    implement: ['implement', ['implementer']],
    simplify: ['simplify', ['simplifier']],
    'code-first-tests': ['tests', ['test-author']],
    verify: ['verify', ['test-runner']],
    'code-review': ['review', ['code-reviewer', 'researcher']],
    'security-review': ['review', ['security-reviewer', 'researcher']],
    commit: ['commit', []],
    pr: ['pr', ['researcher']],
    'pr-sweep': ['sweep', ['test-author', 'implementer', 'test-runner', 'researcher']],
    close: ['done', []],
  };
  for (const [name, [phase, agents]] of Object.entries(expected)) {
    assert.ok(steps[name], `missing steps/${name}.md`);
    assert.strictEqual(steps[name].frontmatter.phase, phase, `${name} phase`);
    assert.deepStrictEqual(steps[name].frontmatter.agents, agents, `${name} agents`);
  }
  assert.strictEqual(Object.keys(steps).length, 24, 'expected all 24 atomic steps in steps/');

  for (const name of ['commit', 'pr', 'pr-sweep', 'security-review']) {
    const skill = fs.readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes(`steps/${name}.md`), `skills/${name}/SKILL.md must point to steps/${name}.md`);
    assert.ok(skill.split('\n').length <= 20, `skills/${name}/SKILL.md must stay a thin wrapper`);
  }

  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'deliver', 'references')), 'skills/deliver/references/ must be removed');
});

test('workflows: all 6 canonical ADO/GitHub workflows exist with valid routing, invariants, and thin skill runners', () => {
  const workflows = wf.loadWorkflows(ROOT);
  const expectedNames = ['bug-fix', 'bug-investigate', 'deliver', 'feature-plan', 'pbi-refine', 'task-implement'];
  assert.deepStrictEqual(Object.keys(workflows).sort(), expectedNames, 'expected exactly the 6 canonical workflows');

  const steps = wf.loadSteps(ROOT);
  for (const name of expectedNames) {
    const errors = wf.validateWorkflow(workflows[name], { steps });
    assert.deepStrictEqual(errors, [], `${name}: ${errors.join('; ')}`);
    assert.ok(Array.isArray(workflows[name].frontmatter.ado_types), `${name} must declare ado_types`);
    assert.ok(Array.isArray(workflows[name].frontmatter.github_labels), `${name} must declare github_labels`);
  }

  // Routing metadata checks
  assert.ok(workflows['feature-plan'].frontmatter.ado_types.includes('Feature'));
  assert.ok(workflows['feature-plan'].frontmatter.github_labels.includes('epic'));
  assert.ok(workflows['pbi-refine'].frontmatter.ado_types.includes('Product Backlog Item'));
  assert.ok(workflows['pbi-refine'].frontmatter.github_labels.includes('feature'));
  assert.ok(workflows['task-implement'].frontmatter.ado_types.includes('Task'));
  assert.ok(workflows['task-implement'].frontmatter.github_labels.includes('task'));
  assert.ok(workflows['bug-investigate'].frontmatter.ado_types.includes('Bug'));
  assert.ok(workflows['bug-investigate'].frontmatter.github_labels.includes('bug'));

  // Non-code-editing workflows must never contain code-editing steps
  for (const ro of ['feature-plan', 'pbi-refine', 'bug-investigate']) {
    const stepNames = workflows[ro].frontmatter.steps.map((s) => s.step);
    for (const ce of wf.CODE_EDITING_STEPS) {
      assert.ok(!stepNames.includes(ce), `${ro} must not include code-editing step '${ce}'`);
    }
  }

  // bug-fix forces mandatory red-tests and omits code-first-tests
  const bugFixSteps = workflows['bug-fix'].frontmatter.steps;
  const bugFixRed = bugFixSteps.find((s) => s.step === 'red-tests');
  assert.ok(bugFixRed, 'bug-fix must include red-tests');
  assert.strictEqual(bugFixRed.when, undefined, 'bug-fix red-tests must be unconditional (mandatory)');
  assert.ok(!bugFixSteps.some((s) => s.step === 'code-first-tests'), 'bug-fix must not include code-first-tests');

  // task-implement skips grill when parent decisions are settled
  const taskGrill = workflows['task-implement'].frontmatter.steps.find((s) => s.step === 'grill');
  assert.strictEqual(taskGrill && taskGrill.skip_when, 'parent_decisions_settled_and_criteria_clear');

  // Thin workflow-runner skills <= 25 lines and referencing workflows/*.md
  const skillToWorkflow = {
    deliver: 'workflows/deliver.md',
    investigate: 'workflows/bug-investigate.md',
    scope: 'workflows/pbi-refine.md',
    split: 'workflows/feature-plan.md',
  };
  for (const [skillName, wfRef] of Object.entries(skillToWorkflow)) {
    const raw = fs.readFileSync(path.join(ROOT, 'skills', skillName, 'SKILL.md'), 'utf8');
    const lines = raw.trimEnd().split('\n').length;
    assert.ok(lines <= 25, `skills/${skillName}/SKILL.md must be <= 25 lines (got ${lines})`);
    assert.ok(raw.includes(wfRef), `skills/${skillName}/SKILL.md must reference ${wfRef}`);
  }

  // plan.md template includes workflow:
  const planTmpl = fs.readFileSync(path.join(ROOT, 'templates', 'item', 'plan.md'), 'utf8');
  assert.match(planTmpl, /^workflow:/m, 'templates/item/plan.md must declare workflow: in frontmatter');
});

// ---------- example YAML configs ----------

test('templates: dw.example.yaml and dw-repos.example.yaml parse cleanly with no cleanProfile warnings', () => {
  const { cleanProfile } = require('../lib/profiles');
  const load = (name) => {
    const { value, error } = parseYamlSafe(fs.readFileSync(path.join(ROOT, 'templates', 'repo', name), 'utf8'));
    assert.strictEqual(error, null, name);
    return value;
  };
  const check = (raw, name) => {
    const warnings = [];
    const out = cleanProfile(raw, name, warnings);
    assert.deepStrictEqual(warnings, [], name);
    assert.deepStrictEqual(Object.keys(raw).filter((k) => !(k in out)), [], name + ': every field is kept');
    return out;
  };
  const repo = check(load('dw.example.yaml'), 'dw.example.yaml');
  assert.strictEqual(repo.ado.area_path, 'MyProject\\Backend');
  assert.strictEqual(repo.ado.parent_id, 12345);
  assert.ok(new RegExp(repo.test_command_pattern).test('npx playwright test'));
  const entries = Object.entries(load('dw-repos.example.yaml'));
  assert.ok(entries.length);
  for (const [name, entry] of entries) check(entry, 'dw-repos.example.yaml:' + name);
});
