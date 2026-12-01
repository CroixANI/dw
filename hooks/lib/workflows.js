'use strict';
// Loader and schema validator for top-level steps/*.md and workflows/*.md.
// Shared by runtime scripts (dw-state.js) and architecture tests. Node built-ins only.
const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./yaml');

const PLUGIN_ROOT = path.resolve(__dirname, '../..');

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

module.exports = {
  PLUGIN_ROOT,
  DEFAULT_PHASES,
  REQUIRED_STEP_HEADINGS,
  CODE_EDITING_STEPS,
  readValidPhases,
  extractH2Headings,
  loadSteps,
  loadWorkflows,
  validateStep,
  validateWorkflow,
};
