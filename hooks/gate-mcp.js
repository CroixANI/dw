#!/usr/bin/env node
'use strict';
// PreToolUse gate for GitHub and Azure DevOps MCP tools. hooks.json routes those servers here (mcp__github__*,
// mcp__azure-devops__*, mcp__ado__*, mcp__plugin_<x>_<name>__*); the server check below repeats that for safety
// (options github_mcp_servers, ado_mcp_servers).
// Rule: a known write verb -> ask; otherwise a known read verb -> allow; anything unrecognised -> ask.
// Tracker tools (GitHub issues/labels/milestones/projects; ADO work items, wiki, boards) are gate 4; everything else
// (code, PRs, repos, pipelines) is gate 3.
const c = require('./lib/common');

c.failSafe();
const input = c.readInput();
const name = String(input.tool_name || '');
const m = /^mcp__(.+?)__(.+)$/.exec(name);
if (!m) process.exit(0);
const server = m[1].toLowerCase();
const tool = m[2].toLowerCase();

// exact server name, or a plugin-scoped server ending in _<name> (no substring match: "adobe" is not ADO)
const matches = (key) => c.listOption(key).map((s) => s.toLowerCase()).some((s) => server === s || server.endsWith('_' + s));
const isGithub = matches('github_mcp_servers');
const isAdo = !isGithub && matches('ado_mcp_servers');
if (!isGithub && !isAdo) process.exit(0);

const tokens = tool.split(/[_\-]/);
const READ = new Set(['get', 'list', 'search', 'query', 'read', 'show', 'download', 'me', 'my', 'fetch', 'export']);
const WRITE = new Set([
  'create', 'update', 'add', 'link', 'unlink', 'delete', 'remove', 'comment', 'reply', 'resolve',
  'set', 'close', 'reopen', 'assign', 'upload', 'push', 'merge', 'move', 'run', 'rerun', 'cancel',
  'edit', 'mark', 'publish', 'submit', 'request', 'dismiss', 'fork', 'transfer', 'lock', 'unlock',
  'reprioritize', 'write', 'dispatch', 'enable', 'disable',
  'vote', 'complete', 'abandon', 'queue', 'retry', 'tag', 'approve', 'reject', 'import', 'restore',
  'patch', 'post', 'put', 'save', 'copy', 'clone', 'rename', 'archive', 'share', 'trigger',
  'start', 'stop', 'clear', 'reorder',
]);

let isWrite;
let isRead;
let tracker;
if (isGithub) {
  // GitHub MCP tools are verb-first (get_issue, create_pull_request, request_copilot_review): judge the leading verb, so a
  // read like get_pull_request_files is not mistaken for a write because a later word (request) is a verb too.
  isWrite = WRITE.has(tokens[0]);
  isRead = READ.has(tokens[0]);
  tracker = tokens.some((t) => /^(issue|issues|label|labels|milestone|milestones|project|projects|sub)$/.test(t));
} else {
  // ADO MCP tools are area-first (wit_get_work_item, wit_add_work_item_comment, repo_create_pull_request): any write
  // verb counts. Neutralise compound nouns whose noun word overlaps WRITE ("pull_request", "get_run") so reads like
  // repo_get_pull_request_by_id or pipelines_get_run are not mistaken for writes. Check READ only in verb position
  // (token 0 or 1) so unknown write verbs combined with read-like nouns (e.g. wit_save_query, wit_patch_my_work_item)
  // still fail closed to ask.
  const adoTokens = tool
    .replace(/pull[_\-]requests?/g, 'pr')
    .replace(/(^|[_\-])(get|show|read|download|fetch)[_\-]run(?=[_\-]|$)/g, '$1$2_pipelinerun')
    .split(/[_\-]/);
  isWrite = adoTokens.some((t) => WRITE.has(t));
  isRead = READ.has(adoTokens[0]) || (adoTokens.length > 1 && READ.has(adoTokens[1]));
  tracker =
    /^(wit|wiki|boards?|work|workitem|workitems|search|core)$/.test(tokens[0]) ||
    tokens.includes('workitem') ||
    /(^|[_\-])work[_\-]items?([_\-]|$)/.test(tool);
}

if (isWrite || !isRead) {
  const where = isGithub ? 'GitHub' : 'Azure DevOps';
  const gate = tracker ? 'gate 4 - tracker write' : `gate 3 - ${where} write`;
  const how = tracker
    ? isGithub
      ? 'GitHub issues are the source of truth; approve only if this issue change is intended.'
      : 'Azure DevOps work items are the source of truth; approve only if this work item / wiki change is intended.'
    : `Approve only if this change on ${where} (PR, branch, repo, pipeline) is intended.`;
  c.decide('ask', `[dw ${gate}] ${m[2]} ${isWrite ? 'changes' : 'may change'} ${where}. ${how}`);
}
process.exit(0);
