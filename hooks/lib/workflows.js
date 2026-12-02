'use strict';
// Loader and schema validator for top-level steps/*.md and workflows/*.md.
// Shared by runtime scripts (dw-state.js) and architecture tests. Node built-ins only.
const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./yaml');

const PLUGIN_ROOT = path.resolve(__dirname, '../..');

const DEFAULT_WORKFLOW = 'deliver';
const DEFAULT_PHASES = [
  'intake', 'investigate', 'design', 'plan', 'approved',
  'tests', 'implement', 'simplify', 'verify', 'review',
  'commit', 'pr', 'sweep', 'done',
];

const REQUIRED_STEP_HEADINGS = ['Preconditions', 'Execution', 'Exit Criteria'];
const CODE_EDITING_STEPS = ['red-tests', 'implement', 'simplify', 'code-first-tests'];
const STEP_NUMBER_RE = /\bstep\s+\d+[a-z]?\b/i;
const LEGACY_STEP_REF = 'skills/deliver/references/step-';

// Read valid phase names from scripts/dw-state.js when available so it stays the single source of truth.
function readValidPhases(rootDir = PLUGIN_ROOT) {
  const statePath = path.join(rootDir, 'scripts', 'dw-state.js');
  try {
    const src = fs.readFileSync(statePath, 'utf8');
    const match = src.match(/const\s+PHASES\s*=\s*\[([^\]]+)\]/);
    if (match) {
      const phases = [];
      const itemRe = /['"]([^'"]+)['"]/g;
      let m;
      while ((m = itemRe.exec(match[1])) !== null) phases.push(m[1]);
      if (phases.length) return phases;
    }
  } catch (_) {
    // Fallback when running against a synthetic fixture directory without scripts/dw-state.js.
  }
  return DEFAULT_PHASES.slice();
}

// Extract H2 headings ('## Heading') from Markdown body, ignoring fenced code blocks.
function extractH2Headings(body) {
  const headings = [];
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) headings.push(m[1]);
  }
  return headings;
}

function loadMarkdownDir(dir, includeHeadings) {
  if (!fs.existsSync(dir)) return {};
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => d.name)
    .sort();
  const out = {};
  for (const fileName of entries) {
    const name = fileName.slice(0, -3);
    const fullPath = path.join(dir, fileName);
    const raw = fs.readFileSync(fullPath, 'utf8');
    let frontmatter = null;
    let body = raw;
    let parseError = null;
    try {
      const parsed = parseFrontmatter(raw);
      frontmatter = parsed.frontmatter;
      body = parsed.body;
    } catch (err) {
      parseError = err && err.message ? err.message : String(err);
    }
    const record = { name, file: fullPath, frontmatter, body };
    if (parseError) record.parseError = parseError;
    if (includeHeadings) record.headings = parseError ? [] : extractH2Headings(body);
    out[name] = record;
  }
  return out;
}

function loadSteps(rootDir = PLUGIN_ROOT) {
  return loadMarkdownDir(path.join(rootDir, 'steps'), true);
}

function loadWorkflows(rootDir = PLUGIN_ROOT) {
  return loadMarkdownDir(path.join(rootDir, 'workflows'), false);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validateStep(stepRecord, opts = {}) {
  const errors = [];
  const rootDir = opts.rootDir || PLUGIN_ROOT;
  const agentsDir = opts.agentsDir !== undefined ? opts.agentsDir : path.join(rootDir, 'agents');
  const validPhases = opts.validPhases || readValidPhases(rootDir);
  const label = stepRecord.name || path.basename(stepRecord.file || 'unknown');
  if (stepRecord.parseError) {
    return [`step '${label}': invalid YAML frontmatter (${stepRecord.parseError})`];
  }
  const fm = stepRecord.frontmatter;

  if (!isPlainObject(fm)) {
    return [`step '${label}': missing or invalid YAML frontmatter`];
  }
  if (typeof fm.step !== 'string' || fm.step !== stepRecord.name) {
    errors.push(`step '${label}': frontmatter 'step' (${JSON.stringify(fm.step)}) must match filename '${stepRecord.name}'`);
  }
  if (typeof fm.summary !== 'string' || fm.summary.trim().length === 0) {
    errors.push(`step '${label}': frontmatter 'summary' must be a non-empty string`);
  }
  if (!Object.prototype.hasOwnProperty.call(fm, 'phase')) {
    errors.push(`step '${label}': frontmatter missing required key 'phase'`);
  } else if (fm.phase !== null && (typeof fm.phase !== 'string' || !validPhases.includes(fm.phase))) {
    errors.push(`step '${label}': frontmatter 'phase' (${JSON.stringify(fm.phase)}) must be null or one of: ${validPhases.join(', ')}`);
  }
  if (!Array.isArray(fm.agents) || !fm.agents.every((a) => typeof a === 'string' && a.trim().length > 0)) {
    errors.push(`step '${label}': frontmatter 'agents' must be an array of non-empty strings`);
  } else if (agentsDir) {
    const resolvedAgentsDir = path.resolve(agentsDir);
    for (const agent of fm.agents) {
      if (/[\\/]/.test(agent) || agent === '.' || agent === '..') {
        errors.push(`step '${label}': invalid agent name '${agent}'`);
        continue;
      }
      const agentFile = path.resolve(resolvedAgentsDir, `${agent}.md`);
      if (path.dirname(agentFile) !== resolvedAgentsDir || !fs.existsSync(agentFile)) {
        errors.push(`step '${label}': agent '${agent}' does not exist at agents/${agent}.md`);
      }
    }
  }
  if (!Array.isArray(fm.reads)) {
    errors.push(`step '${label}': frontmatter 'reads' must be an array`);
  }
  if (!Array.isArray(fm.writes)) {
    errors.push(`step '${label}': frontmatter 'writes' must be an array`);
  }

  const headings = Array.isArray(stepRecord.headings) ? stepRecord.headings : extractH2Headings(stepRecord.body);
  const indices = REQUIRED_STEP_HEADINGS.map((h) => headings.indexOf(h));
  for (let i = 0; i < REQUIRED_STEP_HEADINGS.length; i++) {
    if (indices[i] === -1) {
      errors.push(`step '${label}': missing required H2 heading '## ${REQUIRED_STEP_HEADINGS[i]}'`);
    }
  }
  if (indices.every((i) => i !== -1) && !(indices[0] < indices[1] && indices[1] < indices[2])) {
    errors.push(
      `step '${label}': required H2 headings must appear in order: ${REQUIRED_STEP_HEADINGS.map((h) => `## ${h}`).join(' -> ')}`
    );
  }

  const body = String(stepRecord.body || '');
  const stepNumMatch = body.match(STEP_NUMBER_RE);
  if (stepNumMatch) {
    errors.push(`step '${label}': body must not hardcode pipeline step numbers (found '${stepNumMatch[0]}')`);
  }
  if (body.includes(LEGACY_STEP_REF)) {
    errors.push(`step '${label}': body must not reference '${LEGACY_STEP_REF}'`);
  }

  return errors;
}

function validateWorkflow(workflowRecord, opts = {}) {
  const errors = [];
  const rootDir = opts.rootDir || PLUGIN_ROOT;
  const steps = opts.steps !== undefined ? opts.steps : loadSteps(rootDir);
  const label = workflowRecord.name || path.basename(workflowRecord.file || 'unknown');
  if (workflowRecord.parseError) {
    return [`workflow '${label}': invalid YAML frontmatter (${workflowRecord.parseError})`];
  }
  const fm = workflowRecord.frontmatter;

  if (!isPlainObject(fm)) {
    return [`workflow '${label}': missing or invalid YAML frontmatter`];
  }
  if (typeof fm.workflow !== 'string' || fm.workflow !== workflowRecord.name) {
    errors.push(`workflow '${label}': frontmatter 'workflow' (${JSON.stringify(fm.workflow)}) must match filename '${workflowRecord.name}'`);
  }
  if (typeof fm.summary !== 'string' || fm.summary.trim().length === 0) {
    errors.push(`workflow '${label}': frontmatter 'summary' must be a non-empty string`);
  }
  if (Object.prototype.hasOwnProperty.call(fm, 'ado_types')) {
    if (!Array.isArray(fm.ado_types) || !fm.ado_types.every((t) => typeof t === 'string' && t.trim().length > 0)) {
      errors.push(`workflow '${label}': frontmatter 'ado_types' must be an array of non-empty strings`);
    }
  }
  if (Object.prototype.hasOwnProperty.call(fm, 'github_labels')) {
    if (!Array.isArray(fm.github_labels) || !fm.github_labels.every((l) => typeof l === 'string' && l.trim().length > 0)) {
      errors.push(`workflow '${label}': frontmatter 'github_labels' must be an array of non-empty strings`);
    }
  }
  if (!Array.isArray(fm.steps) || fm.steps.length === 0) {
    errors.push(`workflow '${label}': frontmatter 'steps' must be a non-empty array`);
    return errors;
  }

  const hasStep = (name) => typeof name === 'string' && Object.prototype.hasOwnProperty.call(steps, name);
  let workspaceInitIdx = -1;
  let planIdx = -1;
  let firstCodeEditIdx = -1;

  for (let i = 0; i < fm.steps.length; i++) {
    const s = fm.steps[i];
    if (!isPlainObject(s)) {
      errors.push(`workflow '${label}': steps[${i}] must be a mapping`);
      continue;
    }
    if (typeof s.step !== 'string' || s.step.trim().length === 0) {
      errors.push(`workflow '${label}': steps[${i}].step must be a non-empty string`);
    } else if (!hasStep(s.step)) {
      errors.push(`workflow '${label}': steps[${i}].step '${s.step}' does not resolve to steps/${s.step}.md`);
    }
    if (Object.prototype.hasOwnProperty.call(s, 'when') && (typeof s.when !== 'string' || s.when.trim().length === 0)) {
      errors.push(`workflow '${label}': steps[${i}].when must be a non-empty string`);
    }
    if (Object.prototype.hasOwnProperty.call(s, 'skip_when') && (typeof s.skip_when !== 'string' || s.skip_when.trim().length === 0)) {
      errors.push(`workflow '${label}': steps[${i}].skip_when must be a non-empty string`);
    }
    if (Object.prototype.hasOwnProperty.call(s, 'reset_after') && typeof s.reset_after !== 'boolean') {
      errors.push(`workflow '${label}': steps[${i}].reset_after must be a boolean`);
    }

    if (s.step === 'workspace-init' && workspaceInitIdx === -1) workspaceInitIdx = i;
    if (s.step === 'plan' && planIdx === -1) planIdx = i;

    const referencedInEntry = [s.step];
    if (Object.prototype.hasOwnProperty.call(s, 'loop') && s.loop !== undefined) {
      if (!isPlainObject(s.loop)) {
        errors.push(`workflow '${label}': steps[${i}].loop must be a mapping`);
      } else {
        if (!Number.isInteger(s.loop.max) || s.loop.max < 1) {
          errors.push(`workflow '${label}': steps[${i}].loop.max must be an integer >= 1 (got ${JSON.stringify(s.loop.max)})`);
        }
        if (Object.prototype.hasOwnProperty.call(s.loop, 'then') && s.loop.then !== undefined) {
          if (typeof s.loop.then !== 'string' || !hasStep(s.loop.then)) {
            errors.push(`workflow '${label}': steps[${i}].loop.then '${s.loop.then}' does not resolve to steps/${s.loop.then}.md`);
          }
          referencedInEntry.push(s.loop.then);
        }
        if (Object.prototype.hasOwnProperty.call(s.loop, 'run') && s.loop.run !== undefined) {
          if (!Array.isArray(s.loop.run)) {
            errors.push(`workflow '${label}': steps[${i}].loop.run must be an array`);
          } else {
            for (let j = 0; j < s.loop.run.length; j++) {
              const target = s.loop.run[j];
              if (typeof target !== 'string' || !hasStep(target)) {
                errors.push(
                  `workflow '${label}': steps[${i}].loop.run[${j}] '${target}' does not resolve to steps/${target}.md`
                );
              }
              referencedInEntry.push(target);
            }
          }
        }
      }
    }

    if (firstCodeEditIdx === -1 && referencedInEntry.some((name) => CODE_EDITING_STEPS.includes(name))) {
      firstCodeEditIdx = i;
    }
  }

  if (firstCodeEditIdx !== -1) {
    if (workspaceInitIdx === -1 || workspaceInitIdx >= firstCodeEditIdx) {
      errors.push(`workflow '${label}': code-editing steps require 'workspace-init' earlier in steps`);
    }
    if (planIdx === -1 || planIdx >= firstCodeEditIdx) {
      errors.push(`workflow '${label}': code-editing steps require 'plan' earlier in steps`);
    }
  }

  return errors;
}

function workflowCatalog(rootDir = PLUGIN_ROOT) {
  const workflows = loadWorkflows(rootDir);
  const out = {};
  for (const [name, rec] of Object.entries(workflows)) {
    const fm = rec && rec.frontmatter;
    if (!isPlainObject(fm)) continue;
    out[name] = {
      workflow: fm.workflow || name,
      summary: fm.summary || '',
      file: path.relative(rootDir, rec.file).replace(/\\/g, '/'),
      ado_types: Array.isArray(fm.ado_types) ? fm.ado_types : [],
      github_labels: Array.isArray(fm.github_labels) ? fm.github_labels : [],
      steps: Array.isArray(fm.steps) ? fm.steps.map((s) => s && s.step).filter(Boolean) : [],
    };
  }
  return out;
}

function readPlanMeta(itemDir) {
  const empty = { exists: false, workflow: null, phase: null, test_mode: null, repos: [], fix_cycles: 0 };
  if (!itemDir) return empty;
  const planPath = path.join(itemDir, 'plan.md');
  if (!fs.existsSync(planPath)) return empty;
  let fm = null;
  try {
    const parsed = parseFrontmatter(fs.readFileSync(planPath, 'utf8'));
    fm = parsed && isPlainObject(parsed.frontmatter) ? parsed.frontmatter : null;
  } catch (_) {
    return { ...empty, exists: true };
  }
  if (!fm) return { ...empty, exists: true };
  const cleanStr = (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null);
  const repos = Array.isArray(fm.repos)
    ? fm.repos.filter((r) => r != null).map((r) => String(r).trim()).filter(Boolean)
    : [];
  const fixCycles = Number.isInteger(fm.fix_cycles) ? fm.fix_cycles : 0;
  return {
    exists: true,
    workflow: cleanStr(fm.workflow),
    phase: cleanStr(fm.phase),
    test_mode: cleanStr(fm.test_mode),
    repos,
    fix_cycles: fixCycles,
  };
}

function stepEntryApplies(entry, ctx) {
  if (!entry || typeof entry.step !== 'string') return false;
  const when = entry.when;
  if (when === 'multi_repo') {
    if (ctx.repos.length <= 1) return false;
    if (ctx.skipSatisfied && ctx.bound_count >= ctx.repos.length - 1) return false;
  } else if (when === 'test-first') {
    if (ctx.test_mode === 'code-first') return false;
  } else if (when === 'code-first') {
    if (ctx.test_mode !== 'code-first') return false;
  } else if (when === 'plan_exists_or_done') {
    if (ctx.phase !== 'done') return false;
  }
  if (entry.step === 'estimate' && ctx.skipSatisfied && ctx.has_estimate) return false;
  return true;
}

function formatStepDescriptor(entry, stepsMap) {
  if (!entry) return null;
  const stepRec = stepsMap && stepsMap[entry.step];
  const stepPhase = stepRec && stepRec.frontmatter ? stepRec.frontmatter.phase : null;
  const out = {
    step: entry.step,
    file: `steps/${entry.step}.md`,
    phase: stepPhase,
    loop: entry.loop || null,
    reset_after: Boolean(entry.reset_after),
  };
  if (entry.gate !== undefined) out.gate = entry.gate;
  if (entry.when) out.when = entry.when;
  if (entry.skip_when) out.skip_when = entry.skip_when;
  return out;
}

function resolveNextStep(workflowRecord, state = {}, opts = {}) {
  const rootDir = opts.rootDir || PLUGIN_ROOT;
  const stepsMap = opts.steps !== undefined ? opts.steps : loadSteps(rootDir);
  const fm = workflowRecord && workflowRecord.frontmatter;
  const entries = (fm && Array.isArray(fm.steps)) ? fm.steps : [];
  const workflowName = (fm && fm.workflow) || (workflowRecord && workflowRecord.name) || DEFAULT_WORKFLOW;
  const phase = state.phase ? String(state.phase).toLowerCase() : null;
  const testMode = state.test_mode
    ? String(state.test_mode).toLowerCase()
    : (workflowName === 'bug-fix' ? 'test-first' : null);
  const repos = Array.isArray(state.repos) ? state.repos : [];
  const boundCount = Number.isInteger(state.bound_count) ? state.bound_count : 0;
  const hasEstimate = Boolean(state.has_estimate);

  const ctxFor = (skipSatisfied) => ({
    phase,
    test_mode: testMode,
    repos,
    bound_count: boundCount,
    has_estimate: hasEstimate,
    skipSatisfied,
  });

  const stepPhaseOf = (entry) => {
    const rec = stepsMap[entry.step];
    return rec && rec.frontmatter ? rec.frontmatter.phase : null;
  };

  let currentIdx = -1;
  if (!phase) {
    // Bound checkout with no plan.md yet -> start at 'plan' if present, else first step
    currentIdx = entries.findIndex((e) => e.step === 'plan');
    if (currentIdx === -1) currentIdx = entries.findIndex((e) => stepEntryApplies(e, ctxFor(false)));
  } else if (phase === 'approved') {
    const planIdx = entries.findIndex((e) => e.step === 'plan');
    const start = planIdx >= 0 ? planIdx + 1 : 0;
    const ctx = ctxFor(true);
    for (let i = start; i < entries.length; i++) {
      if (stepEntryApplies(entries[i], ctx)) {
        currentIdx = i;
        break;
      }
    }
  } else {
    const ctx = ctxFor(false);
    for (let i = 0; i < entries.length; i++) {
      if (stepPhaseOf(entries[i]) === phase && stepEntryApplies(entries[i], ctx)) {
        currentIdx = i;
        break;
      }
    }
    if (currentIdx === -1) {
      // Phase not directly represented in this workflow (e.g. 'intake' on deliver): pick first applicable step
      currentIdx = entries.findIndex((e) => stepEntryApplies(e, ctx));
    }
  }

  let nextIdx = -1;
  if (currentIdx >= 0) {
    const nextCtx = ctxFor(phase === 'approved');
    for (let i = currentIdx + 1; i < entries.length; i++) {
      if (stepEntryApplies(entries[i], nextCtx)) {
        nextIdx = i;
        break;
      }
    }
  }

  return {
    workflow: workflowName,
    phase,
    test_mode: testMode,
    repos,
    current: currentIdx >= 0 ? formatStepDescriptor(entries[currentIdx], stepsMap) : null,
    next: nextIdx >= 0 ? formatStepDescriptor(entries[nextIdx], stepsMap) : null,
  };
}

module.exports = {
  PLUGIN_ROOT,
  DEFAULT_WORKFLOW,
  DEFAULT_PHASES,
  REQUIRED_STEP_HEADINGS,
  CODE_EDITING_STEPS,
  readValidPhases,
  extractH2Headings,
  loadSteps,
  loadWorkflows,
  validateStep,
  validateWorkflow,
  workflowCatalog,
  readPlanMeta,
  resolveNextStep,
};
