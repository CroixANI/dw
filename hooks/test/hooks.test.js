'use strict';
// Unit tests for dw hooks: feed sample PreToolUse JSON on stdin, assert allow / deny / ask.
// Run: node --test hooks/test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

// When run from a git hook (pre-commit), git exports GIT_DIR, GIT_INDEX_FILE ... which would redirect every
// git call in the fixture (and in the hooks under test) to the plugin's own repo. Start from a clean git env.
for (const k of Object.keys(process.env)) if (/^GIT_/.test(k)) delete process.env[k];

// The developer's own ~/.claude/dw.yaml and plugin options must not leak into the profiles under test.
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-home-'));
process.env.HOME = fakeHome;
process.env.USERPROFILE = fakeHome;
for (const k of Object.keys(process.env)) if (/^CLAUDE_PLUGIN_OPTION_/.test(k)) delete process.env[k];
// Run from inside Claude Code, the session id of that run would win over --session auto detection under test.
delete process.env.CLAUDE_SESSION_ID;
delete process.env.CLAUDE_CODE_SESSION_ID;
process.on('exit', () => fs.rmSync(fakeHome, { recursive: true, force: true }));

const ROOT = path.resolve(__dirname, '..', '..');
const HOOK = (n) => path.join(ROOT, 'hooks', n);
const STATE = path.join(ROOT, 'scripts', 'dw-state.js');

function run(hook, input, env = {}) {
  const r = spawnSync('node', [HOOK(hook)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  assert.strictEqual(r.status, 0, 'hook exit code: ' + r.stderr);
  if (!r.stdout.trim()) return { decision: 'none', reason: '' };
  const o = JSON.parse(r.stdout);
  const h = o.hookSpecificOutput || {};
  return { decision: h.permissionDecision || 'none', reason: h.permissionDecisionReason || '', raw: h };
}

function g(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

// ---------- fixture: main checkout on main + item worktree on a feature branch ----------
// .native expands Windows 8.3 short names (os.tmpdir() may be C:\Users\LONGNA~1\...), which git never reports
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dw-hooks-')));
const main = path.join(tmp, 'shop');
const wt = path.join(main, '.claude', 'worktrees', '123');
const research = path.join(tmp, 'shop-research');
const itemDir = path.join(research, '123-null-ref');
const otherWt = path.join(tmp, 'other-wt');

test.before(() => {
  fs.mkdirSync(main, { recursive: true });
  g(main, 'init', '-q', '-b', 'main');
  g(main, 'config', 'core.autocrlf', 'false'); // the machine's autocrlf=true would hand the CRLF tests a CRLF checkout
  g(main, 'config', 'user.email', 'dev@example.com');
  g(main, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(main, '.gitignore'), 'notes/\n.claude/worktrees/\n');
  fs.writeFileSync(path.join(main, 'Shop.sln'), '\n');
  fs.mkdirSync(path.join(main, 'Services', 'Foo', 'Shop.Foo.Tests'), { recursive: true });
  fs.mkdirSync(path.join(main, 'Services', 'Foo', 'Shop.Foo.Testing'), { recursive: true });
  fs.writeFileSync(path.join(main, 'Services', 'Foo', 'Engine.cs'), 'class A {}\n');
  fs.writeFileSync(path.join(main, 'Services', 'Foo', 'Shop.Foo.Tests', 'EngineTests.cs'), 'class T {}\n');
  fs.writeFileSync(path.join(main, 'Services', 'Foo', 'Shop.Foo.Testing', 'FakeEngine.cs'), 'class F {}\n');
  g(main, 'add', '.');
  g(main, 'commit', '-q', '-m', 'init');
  g(main, 'worktree', 'add', '-q', '-b', 'feature/123-null-ref', wt);
  g(main, 'worktree', 'add', '-q', '-b', 'feature/456-other', otherWt);
  fs.mkdirSync(itemDir, { recursive: true });
  fs.writeFileSync(
    path.join(itemDir, 'plan.md'),
    '---\nitem_id: 123\ntype: Bug\nphase: plan\ntest_mode: test-first\nfix_cycles: 0\n---\n# Plan: null ref\n'
  );
  execFileSync('node', [STATE, 'init', '--id', '123', '--type', 'bug', '--item-dir', itemDir], { cwd: wt });
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const edit = (cwd, file, agent) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Edit',
  cwd,
  tool_input: { file_path: file, old_string: 'a', new_string: 'b' },
  ...(agent ? { agent_id: 'x', agent_type: agent } : {}),
});
const bash = (command, agent, cwd = wt, tool = 'Bash') => ({
  hook_event_name: 'PreToolUse',
  tool_name: tool,
  cwd,
  tool_input: { command },
  ...(agent ? { agent_id: 'x', agent_type: agent } : {}),
});
const setPhase = (p) =>
  fs.writeFileSync(
    path.join(itemDir, 'plan.md'),
    fs.readFileSync(path.join(itemDir, 'plan.md'), 'utf8').replace(/^phase: .*$/m, 'phase: ' + p)
  );

// ---------- allow-item-dir ----------
test('allow-item-dir: reading the item folder from the worktree is allowed', () => {
  const input = { hook_event_name: 'PreToolUse', tool_name: 'Read', cwd: wt, tool_input: { file_path: path.join(itemDir, 'plan.md') } };
  assert.strictEqual(run('allow-item-dir.js', input).decision, 'allow');
});

test('allow-item-dir: code in the main checkout gets no opinion', () => {
  const input = { hook_event_name: 'PreToolUse', tool_name: 'Read', cwd: wt, tool_input: { file_path: path.join(main, 'Services/Foo/Engine.cs') } };
  assert.strictEqual(run('allow-item-dir.js', input).decision, 'none');
});

test('allow-item-dir: another item folder gets no opinion', () => {
  const input = { hook_event_name: 'PreToolUse', tool_name: 'Glob', cwd: wt, tool_input: { path: path.join(research, '999-x') } };
  assert.strictEqual(run('allow-item-dir.js', input).decision, 'none');
});

test('dw-state init: a checkout already bound to another item is refused', () => {
  const r = spawnSync('node', [STATE, 'init', '--id', '999', '--type', 'bug', '--item-dir', itemDir], { cwd: wt, encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /already bound to #123/);
});

// ---------- guard-edit ----------
test('edit: tracked file on main is denied', () => {
  const r = run('guard-edit.js', edit(main, path.join(main, 'Services/Foo/Engine.cs')));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /protected branch 'main'/);
  assert.match(r.reason, /\/dw:start/);
});

test('edit: git-ignored file on main is allowed', () => {
  const r = run('guard-edit.js', edit(main, path.join(main, 'notes', 'todo.md')));
  assert.strictEqual(r.decision, 'none');
});

test('edit: protected list comes from plugin option', () => {
  const r = run('guard-edit.js', edit(main, path.join(main, 'Services/Foo/Engine.cs')), {
    CLAUDE_PLUGIN_OPTION_PROTECTED_BRANCHES: 'release/*',
  });
  assert.strictEqual(r.decision, 'none');
});

test('edit: file outside any repo is allowed', () => {
  const r = run('guard-edit.js', edit(tmp, path.join(tmp, 'scratch.txt')));
  assert.strictEqual(r.decision, 'none');
});

test('edit: inside .git (dw state) is denied', () => {
  const gd = g(wt, 'rev-parse', '--absolute-git-dir');
  const r = run('guard-edit.js', edit(wt, path.join(gd, 'dw', 'tests-locked.json')));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /inside \.git/);
});

test('edit: worktree code before plan approval is denied (gate 1)', () => {
  setPhase('plan');
  const r = run('guard-edit.js', edit(wt, path.join(wt, 'Services/Foo/Engine.cs')));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /phase 'plan'/);
});

test('edit: item folder is writable in any phase', () => {
  setPhase('plan');
  const r = run('guard-edit.js', edit(wt, path.join(itemDir, 'plan.md')));
  assert.strictEqual(r.decision, 'none');
});

test('edit: worktree code after approval is allowed for implementer', () => {
  setPhase('implement');
  const r = run('guard-edit.js', edit(wt, path.join(wt, 'Services/Foo/Engine.cs'), 'dw:implementer'));
  assert.strictEqual(r.decision, 'none');
});

test('edit: other worktree is denied while an item is active', () => {
  setPhase('implement');
  const r = run('guard-edit.js', edit(wt, path.join(otherWt, 'Services/Foo/Engine.cs')));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /outside this item's worktree/);
});

test('edit: main checkout tracked file from item session is denied', () => {
  setPhase('implement');
  const r = run('guard-edit.js', edit(wt, path.join(main, 'Services/Foo/Engine.cs')));
  assert.strictEqual(r.decision, 'deny');
});

test('edit: implementer may not touch tests', () => {
  setPhase('implement');
  const f = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  const r = run('guard-edit.js', edit(wt, f, 'dw:implementer'));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /test-author/);
});

test('edit: *.Testing fakes library is not a test file', () => {
  setPhase('implement');
  const f = path.join(wt, 'Services/Foo/Shop.Foo.Testing/FakeEngine.cs');
  assert.strictEqual(run('guard-edit.js', edit(wt, f, 'dw:implementer')).decision, 'none');
});

test('edit: simplifier may not touch tests (bare agent name too)', () => {
  setPhase('simplify');
  const f = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  assert.strictEqual(run('guard-edit.js', edit(wt, f, 'simplifier')).decision, 'deny');
});

test('edit: test-author may edit tests but not production code', () => {
  setPhase('tests');
  const t = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  assert.strictEqual(run('guard-edit.js', edit(wt, t, 'dw:test-author')).decision, 'none');
  const p = path.join(wt, 'Services/Foo/Engine.cs');
  assert.strictEqual(run('guard-edit.js', edit(wt, p, 'dw:test-author')).decision, 'deny');
});

test('edit: locked test is denied for everyone, incl. main session and test-author', () => {
  setPhase('implement');
  const t = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  execFileSync('node', [STATE, 'lock-tests', t], { cwd: wt });
  try {
    assert.strictEqual(run('guard-edit.js', edit(wt, t)).decision, 'deny');
    const r = run('guard-edit.js', edit(wt, t, 'dw:test-author'));
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /\/dw:unlock-tests/);
  } finally {
    execFileSync('node', [STATE, 'unlock-tests', '--reason', 'test cleanup'], { cwd: wt });
  }
  assert.match(fs.readFileSync(path.join(itemDir, 'plan.md'), 'utf8'), /test lock removed .*test cleanup/);
});

test('edit: NotebookEdit path is guarded too', () => {
  const r = run('guard-edit.js', {
    tool_name: 'NotebookEdit',
    cwd: main,
    tool_input: { notebook_path: path.join(main, 'Services/Foo/x.ipynb') },
  });
  assert.strictEqual(r.decision, 'deny');
});

// ---------- gate-bash ----------
const cases = [
  // [command, expected decision, reason regex, agent]
  ['git status', 'none'],
  ['git log --grep commit', 'none'],
  ['git diff main...HEAD --stat', 'none'],
  ['git commit -m "#123 Fix null ref"', 'ask', /gate 2/],
  ['git -c core.hooksPath=x commit --amend --no-edit', 'ask', /gate 2/],
  ['git add -A ; git commit -m "x; git push later"', 'ask', /gate 2/],
  ['git cherry-pick abc123', 'ask', /gate 2/],
  ['git cherry-pick --abort', 'none'],
  ['git push -u origin feature/123-x', 'ask', /gate 3/],
  ['git pull --ff-only', 'none'],
  ['gh pr create --repo github.com/acme/shop --base main --title "#123 x" --body-file pr-body.md', 'ask', /gate 3/],
  ['gh pr view 12 --json url,state --jq .url', 'none'],
  ['gh pr checks 12', 'none'],
  ['gh pr merge 12 --squash --auto', 'ask', /gate 3/],
  ['gh stack submit', 'ask', /gate 3/],
  ['gh stack view --json', 'none'],
  ['gh api repos/acme/shop/pulls/12/comments --jq ".[].body"', 'none'],
  ['gh api graphql -f query="query { viewer { login } }"', 'none'],
  ['gh api graphql -f query="mutation { resolveReviewThread(input:{threadId:\\"x\\"}) { thread { id } } }"', 'ask', /gate 3/],
  ['gh api --hostname github.com -X POST repos/acme/shop/actions/runs/1/rerun-failed-jobs', 'ask', /gate 3/],
  ['gh api repos/o/r/issues/1/labels -f labels[]=x', 'ask', /gate 4/],
  ['gh api repos/o/r/issues/1/sub_issues -X POST -F sub_issue_id=5', 'ask', /gate 4/],
  ['gh api repos/o/r/issues/1 --jq .body', 'none'],
  ['gh api repos/o/r/pulls/1/reviews -X POST -f event=COMMENT', 'ask', /gate 3/],
  ['gh api graphql -f query="mutation { addSubIssue(input:{issueId:\\"a\\", subIssueId:\\"b\\"}) { issue { id } } }"', 'ask', /gate 4/],
  ['gh label create ai-claude', 'ask', /gate 4/],
  ['gh issue view 42 --json title,body,labels', 'none'],
  ['gh issue list --label bug', 'none'],
  ['gh issue create --title "x" --body-file b.md', 'ask', /gate 4/],
  ['gh issue comment 42 --body "done"', 'ask', /gate 4/],
  ['gh issue edit 42 --add-label bug', 'ask', /gate 4/],
  ['gh issue close 42', 'ask', /gate 4/],
  ['gh project item-edit --id x --field-id y --text z', 'ask', /gate 4/],
  ['gh release create v1.0.0', 'ask', /gate 3/],
  ['curl -s -H "Authorization: Bearer x" https://api.github.com/repos/o/r/issues/1 -o a.json', 'none'],
  ['curl -X PATCH -d @b.json https://api.github.com/repos/o/r/issues/1', 'ask', /gate 4/],
  ['curl -XPOST https://api.github.com/repos/o/r/pulls', 'ask', /gate 3/],
  ['git reset --hard origin/main', 'ask', /discard/],
  ['git restore --staged file.cs', 'none'],
  ['git restore file.cs', 'ask', /discard/],
  ['git clean -fd', 'ask', /discard/],
  ['git stash drop', 'ask', /discard/],
  ['git branch -D feature/x', 'ask', /discard/],
  ['node "C:/x/scripts/dw-state.js" unlock-tests --reason "wrong expectation"', 'ask', /test lock/],
  ['node "C:/x/scripts/dw-state.js" set-phase approved', 'ask', /gate 1/],
  ['dotnet build Services/Foo/Foo.sln', 'none', null, 'dw:implementer'],
  ['dotnet test Services/Foo/Shop.Foo.Tests --filter "Category=Unit"', 'deny', /may not run tests/, 'dw:implementer'],
  ['dotnet.exe test x.csproj', 'deny', /may not run tests/, 'dw:simplifier'],
  ['dotnet test Services/Foo/Shop.Foo.Tests --filter "Category=Unit"', 'none', null, 'dw:test-runner'],
  ['dotnet test x.csproj', 'none', null, undefined],
  ['git commit -m x', 'ask', /gate 2/, 'some-other-agent'],
  // discard guard: more history-rewriting / work-discarding commands
  ['git pull', 'ask', /gate 2/],
  ['git pull origin main', 'ask', /gate 2/],
  ['git pull --rebase', 'ask', /discard/],
  ['git rebase origin/main', 'ask', /discard/],
  ['git rebase --continue', 'none'],
  ['git rebase --abort', 'none'],
  ['git worktree remove --force .claude/worktrees/123', 'ask', /discard/],
  ['git worktree remove -f x', 'ask', /discard/],
  ['git worktree list --porcelain', 'none'],
  ['git switch --discard-changes feature/x', 'ask', /discard/],
  ['git switch -f feature/x', 'ask', /discard/],
  ['git checkout -f feature/x', 'ask', /discard/],
  ['git switch feature/x', 'none'],
  // wrapped commands: look inside -c / -Command strings
  ['pwsh -NoProfile -Command "git push origin feature/x"', 'ask', /gate 3/],
  ["bash -c 'git commit -m x'", 'ask', /gate 2/],
  ['powershell.exe -NoProfile -c "& { git commit -m x }"', 'ask', /gate 2/],
  ['cmd /c "git push"', 'ask', /gate 3/],
  ['eval "git push origin x"', 'ask', /gate 3/],
  ['sh -c "echo hi"', 'none'],
  ['pwsh -NoProfile -File "C:/Views/shop/scripts/setup.ps1"', 'none'],
  ['pwsh -NoProfile -EncodedCommand ' + Buffer.from('git push origin x', 'utf16le').toString('base64'), 'ask', /gate 3/],
  ['bash -c "dotnet test x.csproj"', 'deny', /may not run tests/, 'dw:implementer'],
  // dw-state clear switches off every per-item guard
  ['node "C:/x/scripts/dw-state.js" clear', 'ask', /clear/],
  // stack-agnostic: the fallback knows common runners even without a preset
  ['npm test', 'deny', /may not run tests/, 'dw:implementer'],
  ['pnpm run test -- calc', 'deny', /may not run tests/, 'dw:implementer'],
  ['npx vitest run', 'deny', /may not run tests/, 'dw:simplifier'],
  ['node --test test/calc.test.js', 'deny', /may not run tests/, 'dw:implementer'],
  ['pytest -q tests/test_x.py', 'deny', /may not run tests/, 'dw:implementer'],
  ['python -m pytest', 'deny', /may not run tests/, 'dw:implementer'],
  ['cargo test', 'deny', /may not run tests/, 'dw:implementer'],
  ['go test ./...', 'deny', /may not run tests/, 'dw:implementer'],
  ['npm run build', 'none', null, 'dw:implementer'],
  ['cargo build', 'none', null, 'dw:implementer'],
];

for (const [cmd, want, re, agent] of cases) {
  test(`bash: ${want.padEnd(4)} ${agent ? '[' + agent + '] ' : ''}${cmd}`, () => {
    const r = run('gate-bash.js', bash(cmd, agent));
    assert.strictEqual(r.decision, want, r.reason);
    if (re) assert.match(r.reason, re);
  });
}

test('bash: deny beats ask when one command does both', () => {
  const r = run('gate-bash.js', bash('dotnet test x.csproj ; git commit -m y', 'dw:implementer'));
  assert.strictEqual(r.decision, 'deny');
});

test('powershell tool: Invoke-RestMethod PATCH to a GitHub issue asks (gate 4)', () => {
  const r = run(
    'gate-bash.js',
    bash('Invoke-RestMethod -Method Patch -Uri "https://api.github.com/repos/o/r/issues/1" -Body $b', undefined, wt, 'PowerShell')
  );
  assert.strictEqual(r.decision, 'ask');
  assert.match(r.reason, /gate 4/);
});

test('powershell tool: Invoke-RestMethod PATCH to ADO asks (gate 4)', () => {
  for (const cmd of [
    'Invoke-RestMethod -Method Patch -Uri "https://dev.azure.com/org/_apis/wit/workitems/1?api-version=7.1" -Body $b',
    'Invoke-RestMethod -Method:Patch -Uri "https://dev.azure.com/org/_apis/wit/workitems/1?api-version=7.1" -Body $b',
  ]) {
    const r = run('gate-bash.js', bash(cmd, undefined, wt, 'PowerShell'));
    assert.strictEqual(r.decision, 'ask', cmd);
    assert.match(r.reason, /gate 4.*Azure DevOps/, cmd);
  }
});

for (const [cmd, want, re] of [
  ['az boards work-item show --id 123', 'none'],
  ['az boards query --wiql "SELECT [System.Id] FROM workitems"', 'none'],
  ['az repos show --repository update', 'none'],
  ['az pipelines list --name run', 'none'],
  ['az devops wiki page show --path /x --wiki w', 'none'],
  ['az devops invoke --area wit --resource workitems --http-method GET', 'none'],
  ['az boards work-item update --id 123 --state Active', 'ask', /gate 4/],
  ['az boards work-item create --type Task --title "Secret title"', 'ask', /gate 4/],
  ['az boards work-item relation add --id 1 --relation-type parent --target-id 2', 'ask', /gate 4/],
  ['az boards iteration team set-default-iteration --team t --id i', 'ask', /gate 4/],
  ['az devops wiki page update --path /x --wiki w --file-path f.md', 'ask', /gate 4/],
  ['az devops invoke --area wit --resource workitems --http-method PATCH', 'ask', /gate 4/],
  ['az devops project create --name foo', 'ask', /gate 3/],
  ['az rest --method patch --uri https://dev.azure.com/org/_apis/wit/workitems/1', 'ask', /gate 4/],
  ['az rest -m post --uri https://dev.azure.com/org/_apis/wit/workitems/$Task', 'ask', /gate 4/],
  ['az rest --uri https://dev.azure.com/org/_apis/wit/attachments/abc -o json', 'none'],
  ['az rest --method get --resource 499b84ac-1321-427f-aa17-267ca6975798 --uri "https://dev.azure.com/org/_apis/wit/attachments/abc?fileName=a%20b.log&api-version=7.1" --output-file "/tmp/a b.log"', 'none'],
  ['az repos pr create --title x', 'ask', /gate 3/],
  ['az repos ref lock --name heads/main --repository r', 'ask', /gate 3/],
  ['az repos ref unlock --name heads/main --repository r', 'ask', /gate 3/],
  ['az pipelines run --name ci', 'ask', /gate 3/],
  ['az pipelines build cancel --id 123', 'ask', /gate 3/],
  ['az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798', 'none'],
  ['bash -c "az boards work-item update --id 123 --state Active"', 'ask', /gate 4/],
  ['curl -fsSL -X POST https://dev.azure.com/org/p/_apis/wit/workitems/$Task -d @b.json', 'ask', /gate 4.*Azure DevOps/],
  ['curl -d@body.json https://dev.azure.com/org/p/_apis/wit/workitems/$Task', 'ask', /gate 4.*Azure DevOps/],
  ['curl -X POST https://org.visualstudio.com/p/_apis/wit/workitems/$Task -d @b.json', 'ask', /gate 4.*Azure DevOps/],
  ['curl -X PATCH https://ado.corp.local/tfs/DefaultCollection/proj/_apis/wit/workitems/1?api-version=6.0 -d @b.json', 'ask', /gate 4.*Azure DevOps/],
  ['curl -X POST https://api.github.com/repos/o/r/pulls -d \'{"body":"[AB#1](https://dev.azure.com/org/p/_workitems/edit/1)"}\'', 'ask', /gate 3.*to GitHub/],
]) {
  test(`bash ado: ${want.padEnd(4)} ${cmd}`, () => {
    const r = run('gate-bash.js', bash(cmd));
    assert.strictEqual(r.decision, want, r.reason);
    if (re) assert.match(r.reason, re);
    if (cmd.includes('Secret title')) assert.doesNotMatch(r.reason, /secret title/i);
  });
}

test('powershell tool: git commit asks', () => {
  assert.strictEqual(run('gate-bash.js', bash('git commit -m "x"', undefined, wt, 'PowerShell')).decision, 'ask');
});

test('bash: the implementer deny names the build command of the repo profile', () => {
  const r = run('gate-bash.js', bash('dotnet test x.csproj', 'dw:implementer'));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /dotnet build/);
});

// ---------- gate-mcp ----------
const mcp = [
  // [tool, decision, gate]
  ['mcp__github__get_issue', 'none'],
  ['mcp__github__list_issues', 'none'],
  ['mcp__github__search_code', 'none'],
  ['mcp__github__get_pull_request_files', 'none'],
  ['mcp__github__get_me', 'none'],
  ['mcp__github__create_issue', 'ask', /gate 4/],
  ['mcp__github__update_issue', 'ask', /gate 4/],
  ['mcp__github__add_issue_comment', 'ask', /gate 4/],
  ['mcp__github__add_sub_issue', 'ask', /gate 4/],
  ['mcp__github__create_pull_request', 'ask', /gate 3/],
  ['mcp__github__merge_pull_request', 'ask', /gate 3/],
  ['mcp__github__push_files', 'ask', /gate 3/],
  ['mcp__github__request_copilot_review', 'ask', /gate 3/],
  ['mcp__github__get_pull_request_review_comments', 'none'],
  ['mcp__github__frobnicate_things', 'ask', /gate 3/],
  ['mcp__plugin_x_github__create_issue', 'ask', /gate 4/],
  ['mcp__memory__memory_write', 'none'],
  ['mcp__githubber__create_issue', 'none'],
  ['mcp__claude_ai_Figma__create_new_file', 'none'],
  // Azure DevOps MCP (area-first tool names)
  ['mcp__azure-devops__wit_get_work_item', 'none'],
  ['mcp__azure-devops__wit_get_work_items_batch_by_ids', 'none'],
  ['mcp__azure-devops__wit_list_work_item_comments', 'none'],
  ['mcp__azure-devops__search_workitem', 'none'],
  ['mcp__azure-devops__search_wiki', 'none'],
  ['mcp__azure-devops__wiki_get_page', 'none'],
  ['mcp__azure-devops__wit_my_work_items', 'none'],
  ['mcp__azure-devops__repo_get_pull_request_by_id', 'none'],
  ['mcp__azure-devops__repo_list_pull_request_threads', 'none'],
  ['mcp__azure-devops__pipelines_get_run', 'none'],
  ['mcp__azure-devops__pipelines_get_run_logs', 'none'],
  ['mcp__azure-devops__wit_create_work_item', 'ask', /gate 4.*Azure DevOps/],
  ['mcp__azure-devops__wit_update_work_item', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_add_work_item_comment', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_work_items_link', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_save_query', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_clone_query', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_patch_my_work_item', 'ask', /gate 4/],
  ['mcp__azure-devops__wit_frobnicate_query', 'ask', /gate 4/],
  ['mcp__azure-devops__create_work_item', 'ask', /gate 4/],
  ['mcp__azure-devops__wiki_create_or_update_page', 'ask', /gate 4/],
  ['mcp__azure-devops__repo_create_pull_request', 'ask', /gate 3 - Azure DevOps/],
  ['mcp__azure-devops__repo_create_pull_request_thread', 'ask', /gate 3 - Azure DevOps/],
  ['mcp__azure-devops__repo_update_pull_request_status', 'ask', /gate 3 - Azure DevOps/],
  ['mcp__azure-devops__pipelines_run_pipeline', 'ask', /gate 3/],
  ['mcp__azure-devops__core_frobnicate', 'ask', /gate 4/],
  ['mcp__azure_devops__wit_update_work_item', 'ask', /gate 4/],
  ['mcp__ADO__wit_update_work_item', 'ask', /gate 4/],
  ['mcp__plugin_x_ado__wit_update_work_item', 'ask', /gate 4/],
  ['mcp__adobe__create_project', 'none'],
];
for (const [tool, want, re] of mcp) {
  test(`mcp: ${want.padEnd(4)} ${tool}`, () => {
    const r = run('gate-mcp.js', { hook_event_name: 'PreToolUse', tool_name: tool, cwd: wt, tool_input: {} });
    assert.strictEqual(r.decision, want, r.reason);
    if (re) assert.match(r.reason, re);
  });
}

test('mcp: custom CLAUDE_PLUGIN_OPTION_ADO_MCP_SERVERS gates named server', () => {
  const r = run(
    'gate-mcp.js',
    { hook_event_name: 'PreToolUse', tool_name: 'mcp__myado__wit_update_work_item', cwd: wt, tool_input: {} },
    { CLAUDE_PLUGIN_OPTION_ADO_MCP_SERVERS: 'myado' }
  );
  assert.strictEqual(r.decision, 'ask');
  assert.match(r.reason, /gate 4.*Azure DevOps/);
});

// ---------- session-start ----------
test('session-start: worktree gets branch title and dw context', () => {
  setPhase('implement');
  const r = spawnSync('node', [HOOK('session-start.js')], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: wt, source: 'startup' }),
    encoding: 'utf8',
  });
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  assert.strictEqual(o.sessionTitle, 'feature/123-null-ref');
  assert.match(o.additionalContext, /#123/);
  assert.match(o.additionalContext, /phase: implement/);
  assert.match(o.additionalContext, /\/dw:resume 123/);
});

// ---------- dw-state ----------
test('dw-state: shop.web checkout shares the shop-research root', () => {
  const ui = path.join(tmp, 'shop.web');
  fs.mkdirSync(ui, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: ui });
  const out = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--id', '4242', '--title', 'ui thing'], { cwd: ui, encoding: 'utf8' })
  );
  assert.ok(out.item_dir.endsWith('/shop-research/4242-ui-thing'), out.item_dir);
});

test('dw-state: find locates the item worktree from the main checkout', () => {
  const out = JSON.parse(execFileSync('node', [STATE, 'find', '--id', '123'], { cwd: main, encoding: 'utf8' }));
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].item_id, '123');
});

test('dw-state: init refuses a protected branch', () => {
  const r = spawnSync('node', [STATE, 'init', '--id', '9', '--item-dir', itemDir], { cwd: main, encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /protected branch/);
});

test('dw-state: set-phase and bump-fix-cycles edit plan.md frontmatter', () => {
  execFileSync('node', [STATE, 'set-phase', 'verify'], { cwd: wt });
  const n = JSON.parse(execFileSync('node', [STATE, 'bump-fix-cycles'], { cwd: wt, encoding: 'utf8' }));
  assert.strictEqual(n.fix_cycles, 1);
  const text = fs.readFileSync(path.join(itemDir, 'plan.md'), 'utf8');
  assert.match(text, /^phase: verify$/m);
  assert.match(text, /^fix_cycles: 1$/m);
});

test('edit: simplifier may only touch files already in the diff', () => {
  setPhase('simplify');
  const f = path.join(wt, 'Services/Foo/Engine.cs');
  assert.strictEqual(run('guard-edit.js', edit(wt, f, 'dw:simplifier')).decision, 'deny');
  fs.appendFileSync(f, '// changed by implementer\n');
  try {
    assert.strictEqual(run('guard-edit.js', edit(wt, f, 'dw:simplifier')).decision, 'none');
  } finally {
    g(wt, 'checkout', '--', 'Services/Foo/Engine.cs');
  }
});

test('dw-state: item-path builds <ID>-<slug> under <main>-research (outside the checkout) and reuses it', () => {
  const one = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--type', 'feature', '--id', '777', '--title', '#777 - Add Queue Overflow Handling!'], { cwd: wt, encoding: 'utf8' })
  );
  assert.ok(one.item_dir.endsWith('/shop-research/777-add-queue-overflow-handling'), one.item_dir);
  assert.ok(!require('../lib/common').isInside(one.item_dir, main), 'item folder must be outside the main checkout');
  const two = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--type', 'feature', '--id', '777', '--title', 'Renamed'], { cwd: main, encoding: 'utf8' })
  );
  assert.strictEqual(two.item_dir, one.item_dir);
  assert.strictEqual(two.existed, true);
  // --slug (short description from the caller) wins over the title and is sanitized
  const slugged = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--id', '779', '--title', '[api] A very long and noisy issue title that goes on', '--slug', 'Outbound KPI: direction POST!'], { cwd: main, encoding: 'utf8' })
  );
  assert.ok(slugged.item_dir.endsWith('/shop-research/779-outbound-kpi-direction-post'), slugged.item_dir);
  // '#42' is accepted as an id; local items count up per research root
  const hashed = JSON.parse(execFileSync('node', [STATE, 'item-path', '--id', '#780', '--title', 'Hash id'], { cwd: main, encoding: 'utf8' }));
  assert.ok(hashed.item_dir.endsWith('/shop-research/780-hash-id'), hashed.item_dir);
  const n1 = JSON.parse(execFileSync('node', [STATE, 'next-local-id'], { cwd: main, encoding: 'utf8' }));
  assert.strictEqual(n1.id, 'local-1');
  const loc = JSON.parse(execFileSync('node', [STATE, 'item-path', '--id', n1.id, '--title', 'Add dark mode'], { cwd: main, encoding: 'utf8' }));
  assert.ok(loc.item_dir.endsWith('/shop-research/local-1-add-dark-mode'), loc.item_dir);
  assert.strictEqual(JSON.parse(execFileSync('node', [STATE, 'next-local-id'], { cwd: main, encoding: 'utf8' })).id, 'local-2');
  // 'local-1' does not match 'local-10' and '78' does not match '780'
  const n78 = JSON.parse(execFileSync('node', [STATE, 'item-path', '--id', '78', '--title', 'Short'], { cwd: main, encoding: 'utf8' }));
  assert.strictEqual(n78.existed, false);
});

test('bash: shell writes to a locked test are denied, even from the main checkout', () => {
  const t = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  execFileSync('node', [STATE, 'lock-tests', t], { cwd: wt });
  try {
    const heredoc = "cd .claude/worktrees/123 && cat > Services/Foo/Shop.Foo.Tests/EngineTests.cs <<'EOF'\nclass T {}\nEOF";
    let r = run('gate-bash.js', bash(heredoc, undefined, main));
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /locked test/);
    r = run('gate-bash.js', bash("sed -i 's/x/y/' Services/Foo/Shop.Foo.Tests/EngineTests.cs", 'dw:test-author'));
    assert.strictEqual(r.decision, 'deny');
    r = run('gate-bash.js', bash('Set-Content -Path Services/Foo/Shop.Foo.Tests/EngineTests.cs -Value x', undefined, wt, 'PowerShell'));
    assert.strictEqual(r.decision, 'deny');
    // reading is fine
    assert.strictEqual(run('gate-bash.js', bash('cat Services/Foo/Shop.Foo.Tests/EngineTests.cs')).decision, 'none');
    assert.strictEqual(run('gate-bash.js', bash('git diff main -- Services/Foo/Shop.Foo.Tests/EngineTests.cs')).decision, 'none');
  } finally {
    execFileSync('node', [STATE, 'unlock-tests', '--reason', 'cleanup'], { cwd: wt });
  }
});

test('bash: implementer may not write test files via the shell', () => {
  const r = run('gate-bash.js', bash('cp /tmp/x.cs Services/Foo/Shop.Foo.Tests/NewTests.cs', 'dw:implementer'));
  assert.strictEqual(r.decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash('cp /tmp/x.cs Services/Foo/Engine2.cs', 'dw:implementer')).decision, 'none');
  assert.strictEqual(run('gate-bash.js', bash('dotnet build Services/Foo/Foo.csproj 2>&1', 'dw:implementer')).decision, 'none');
});

test('edit: locked test is denied even when the session cwd is the main checkout', () => {
  setPhase('implement');
  const t = path.join(wt, 'Services/Foo/Shop.Foo.Tests/EngineTests.cs');
  execFileSync('node', [STATE, 'lock-tests', t], { cwd: wt });
  try {
    const r = run('guard-edit.js', edit(main, t));
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /locked failing test/);
  } finally {
    execFileSync('node', [STATE, 'unlock-tests', '--reason', 'cleanup'], { cwd: wt });
  }
});

test('edit: plan gate applies to worktree files edited from the main checkout session', () => {
  setPhase('plan');
  const r = run('guard-edit.js', edit(main, path.join(wt, 'Services/Foo/Engine.cs')));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /phase 'plan'/);
});

test('bash: shell writes to dw state files are denied', () => {
  const gd = g(wt, 'rev-parse', '--absolute-git-dir');
  let r = run('gate-bash.js', bash(`echo '{"files":[]}' > ${gd}/dw/tests-locked.json`, undefined, main));
  assert.strictEqual(r.decision, 'deny');
  r = run('gate-bash.js', bash(`rm ${gd}/dw/item.json`));
  assert.strictEqual(r.decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`cat ${gd}/dw/tests-locked.json`)).decision, 'none');
});

test('edit: plan.md phase plan -> approved by Edit is denied (gate 1 bypass)', () => {
  setPhase('plan');
  const p = path.join(itemDir, 'plan.md');
  let r = run('guard-edit.js', { tool_name: 'Edit', cwd: wt, tool_input: { file_path: p, old_string: 'phase: plan', new_string: 'phase: approved' } });
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /skips gate 1/);
  r = run('guard-edit.js', { tool_name: 'Edit', cwd: wt, tool_input: { file_path: p, old_string: '# Plan: null ref', new_string: '# Plan: null ref fix' } });
  assert.strictEqual(r.decision, 'none');
  setPhase('implement');
  r = run('guard-edit.js', { tool_name: 'Edit', cwd: wt, tool_input: { file_path: p, old_string: 'phase: implement', new_string: 'phase: verify' } });
  assert.strictEqual(r.decision, 'none');
});

test('session-start: main checkout lists bound items and the lock rule', () => {
  setPhase('implement');
  const r = spawnSync('node', [HOOK('session-start.js')], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: main }),
    encoding: 'utf8',
  });
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  assert.match(o.additionalContext, /#123 \(implement\)/);
  assert.match(o.additionalContext, /never edit, overwrite or delete/);
});

// =====================================================================
// Review fixes (2026-10). Written first, run once red, then implemented.
// =====================================================================
const PLAN = path.join(itemDir, 'plan.md');
const ENGINE = path.join(wt, 'Services/Foo/Engine.cs');
const LOCKED_REL = 'Services/Foo/Shop.Foo.Tests/EngineTests.cs';
const LOCKED = path.join(wt, LOCKED_REL);
const stateRun = (args, cwd = wt) => spawnSync('node', [STATE, ...args], { cwd, encoding: 'utf8' });
const stateDirOf = (cwd) => path.join(g(cwd, 'rev-parse', '--absolute-git-dir'), 'dw');
const withPlan = (text, fn) => {
  const saved = fs.readFileSync(PLAN, 'utf8');
  try {
    if (text === null) fs.renameSync(PLAN, PLAN + '.bak');
    else fs.writeFileSync(PLAN, text);
    fn();
  } finally {
    if (text === null) fs.renameSync(PLAN + '.bak', PLAN);
    fs.writeFileSync(PLAN, saved);
  }
};
const lock = () => execFileSync('node', [STATE, 'lock-tests', LOCKED], { cwd: wt });
const unlock = () => stateRun(['unlock-tests', '--reason', 'cleanup']);

// ---------- gate 1: plan approval cannot be skipped ----------
test('gate 1: set-phase straight from plan to implement asks', () => {
  setPhase('plan');
  const r = run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" set-phase implement'));
  assert.strictEqual(r.decision, 'ask');
  assert.match(r.reason, /gate 1/);
});

test('gate 1: set-phase between post-approval phases does not ask', () => {
  setPhase('tests');
  assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" set-phase implement')).decision, 'none');
});

test('gate 1: set-phase to a later phase with no readable current phase asks', () => {
  withPlan(null, () => {
    assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" set-phase review')).decision, 'ask');
  });
});

test('dw-state: set-phase refuses to jump from a pre-approval phase past approved', () => {
  setPhase('plan');
  const r = stateRun(['set-phase', 'implement']);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /approved/);
  assert.match(fs.readFileSync(PLAN, 'utf8'), /^phase: plan$/m);
});

test('dw-state: set-phase plan -> approved is allowed by the script (the hook asks)', () => {
  setPhase('plan');
  const r = stateRun(['set-phase', 'approved']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(PLAN, 'utf8'), /^phase: approved$/m);
  setPhase('implement');
});

test('gate 1: one approval - ExitPlanMode approval is recorded and set-phase approved then does not ask again', () => {
  setPhase('plan');
  fs.writeFileSync(PLAN, '---\nitem_id: 123\ntype: Bug\nphase: plan\ntest_mode: test-first\nfix_cycles: 0\n---\n# Plan: null ref\n');
  const post = spawnSync('node', [HOOK('plan-approved.js')], {
    input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'ExitPlanMode', cwd: wt, tool_input: { plan: '# Plan: null ref' }, tool_response: {} }),
    encoding: 'utf8',
  });
  assert.strictEqual(post.status, 0, post.stderr);
  assert.ok(fs.existsSync(path.join(stateDirOf(wt), 'plan-approval.json')), 'approval recorded');
  assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" set-phase approved')).decision, 'none');
  // the script consumes the record so a later re-approval asks again
  assert.strictEqual(stateRun(['set-phase', 'approved']).status, 0);
  assert.ok(!fs.existsSync(path.join(stateDirOf(wt), 'plan-approval.json')), 'record consumed');
  setPhase('plan');
  assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" set-phase approved')).decision, 'ask');
  setPhase('implement');
});

test('gate 1: ExitPlanMode outside a bound worktree records nothing', () => {
  const post = spawnSync('node', [HOOK('plan-approved.js')], {
    input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'ExitPlanMode', cwd: main, tool_input: { plan: 'x' } }),
    encoding: 'utf8',
  });
  assert.strictEqual(post.status, 0);
  assert.ok(!fs.existsSync(path.join(stateDirOf(main), 'plan-approval.json')));
});

test('bash: shell writes to the approval record are denied', () => {
  const r = run('gate-bash.js', bash(`echo {} > ${stateDirOf(wt)}/plan-approval.json`));
  assert.strictEqual(r.decision, 'deny');
});

test('bash: node -e writes to dw state are denied', () => {
  const r = run('gate-bash.js', bash(`node -e "require('fs').writeFileSync('${stateDirOf(wt)}/tests-locked.json','{}')"`));
  assert.strictEqual(r.decision, 'deny');
});

// ---------- plan gate fails closed ----------
test('edit: bound item with missing plan.md blocks code edits', () => {
  withPlan(null, () => {
    const r = run('guard-edit.js', edit(wt, ENGINE));
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /plan\.md/);
  });
});

test('edit: bound item with plan.md lacking a phase blocks code edits', () => {
  withPlan('---\nitem_id: 123\n---\n# Plan\n', () => {
    assert.strictEqual(run('guard-edit.js', edit(wt, ENGINE)).decision, 'deny');
  });
});

test('edit: writing a fresh plan.md that already says approved is denied', () => {
  withPlan(null, () => {
    const r = run('guard-edit.js', { tool_name: 'Write', cwd: wt, tool_input: { file_path: PLAN, content: '---\nphase: approved\n---\n' } });
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /gate 1/);
  });
});

test('edit: writing a fresh plan.md in phase plan is allowed', () => {
  withPlan(null, () => {
    const r = run('guard-edit.js', { tool_name: 'Write', cwd: wt, tool_input: { file_path: PLAN, content: '---\nphase: plan\n---\n' } });
    assert.strictEqual(r.decision, 'none');
  });
});

test('bash: deleting or rewriting plan.md from the shell asks', () => {
  assert.strictEqual(run('gate-bash.js', bash(`rm "${PLAN}"`)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`sed -i 's/phase: plan/phase: implement/' "${PLAN}"`)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`cat "${PLAN}"`)).decision, 'none');
});

// ---------- dw-state robustness ----------
test('dw-state: frontmatter edits keep $ patterns literally', () => {
  withPlan("---\nitem_id: 123\ntitle: costs $& and $1 more\nphase: implement\n---\n# Plan\n", () => {
    assert.strictEqual(stateRun(['set-phase', 'verify']).status, 0);
    const text = fs.readFileSync(PLAN, 'utf8');
    assert.match(text, /^title: costs \$& and \$1 more$/m);
    assert.match(text, /^phase: verify$/m);
    assert.strictEqual(text.match(/^item_id:/gm).length, 1, 'frontmatter not duplicated: ' + text);
  });
});

// ---------- test lock holds: hashes, commit gate, release ----------
test('dw-state: lock-tests records a hash per file and verify-locks detects shell edits', () => {
  setPhase('implement');
  lock();
  const original = fs.readFileSync(LOCKED, 'utf8');
  try {
    const lockJson = JSON.parse(fs.readFileSync(path.join(stateDirOf(wt), 'tests-locked.json'), 'utf8'));
    assert.ok(lockJson.hashes && lockJson.hashes[LOCKED_REL], 'hash stored');
    assert.strictEqual(stateRun(['verify-locks']).status, 0);
    fs.writeFileSync(LOCKED, 'class T { /* weakened */ }\n');
    const r = stateRun(['verify-locks']);
    assert.notStrictEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /EngineTests\.cs/);
  } finally {
    fs.writeFileSync(LOCKED, original);
    unlock();
  }
});

test('gate 2: commit is denied while a locked test differs from its locked content', () => {
  setPhase('commit');
  lock();
  const original = fs.readFileSync(LOCKED, 'utf8');
  try {
    fs.writeFileSync(LOCKED, 'class T { }\n');
    let r = run('gate-bash.js', bash('git commit -m x'));
    assert.strictEqual(r.decision, 'deny');
    assert.match(r.reason, /locked test/i);
    fs.writeFileSync(LOCKED, original);
    r = run('gate-bash.js', bash('git commit -m x'));
    assert.strictEqual(r.decision, 'ask');
  } finally {
    fs.writeFileSync(LOCKED, original);
    unlock();
    setPhase('implement');
  }
});

test('dw-state: release-locks refuses before the commit phase', () => {
  setPhase('implement');
  lock();
  try {
    const r = stateRun(['release-locks']);
    assert.notStrictEqual(r.status, 0);
    assert.ok(fs.existsSync(path.join(stateDirOf(wt), 'tests-locked.json')));
  } finally {
    unlock();
  }
});

test('dw-state: release-locks refuses when a locked test has uncommitted changes', () => {
  setPhase('commit');
  lock();
  const original = fs.readFileSync(LOCKED, 'utf8');
  try {
    fs.writeFileSync(LOCKED, original + '// local\n');
    assert.notStrictEqual(stateRun(['release-locks']).status, 0);
  } finally {
    fs.writeFileSync(LOCKED, original);
    unlock();
    setPhase('implement');
  }
});

test('dw-state: release-locks after commit removes the lock and notes it in plan.md', () => {
  setPhase('commit');
  lock();
  try {
    const r = stateRun(['release-locks']);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(!fs.existsSync(path.join(stateDirOf(wt), 'tests-locked.json')));
    assert.match(fs.readFileSync(PLAN, 'utf8'), /test lock released after commit/);
    assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" release-locks')).decision, 'none');
  } finally {
    unlock();
    setPhase('implement');
  }
});

// ---------- MCP matcher is narrow ----------
test('hooks.json: MCP gate matcher targets GitHub and Azure DevOps servers only', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const entry = hooks.PreToolUse.find((h) => h.hooks.some((x) => x.args && x.args.join(' ').includes('gate-mcp.js')));
  const re = new RegExp('^(?:' + entry.matcher + ')$');
  for (const t of [
    'mcp__github__create_issue',
    'mcp__GitHub__create_issue',
    'mcp__plugin_x_github__create_pull_request',
    'mcp__azure-devops__wit_update_work_item',
    'mcp__azure_devops__wit_update_work_item',
    'mcp__Azure-DevOps__wit_update_work_item',
    'mcp__ADO__wit_update_work_item',
    'mcp__plugin_x_ado__wit_update_work_item',
  ]) assert.ok(re.test(t), t);
  for (const t of ['mcp__claude_ai_Figma__create_new_file', 'mcp__memory__memory_write', 'mcp__gitlab__create_issue', 'mcp__adobe__create_project']) {
    assert.ok(!re.test(t), t);
  }
});

test('hooks.json: ExitPlanMode hook is registered; no SubagentStop (verify-locks + gate 2 hold the lock)', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.ok((hooks.PostToolUse || []).some((h) => h.matcher === 'ExitPlanMode'));
  assert.strictEqual(hooks.SubagentStop, undefined);
  assert.ok(!fs.existsSync(HOOK('subagent-stop.js')));
});

test('edit: test-runner may write its report under <item>/runs/ only', () => {
  setPhase('verify');
  try {
    const report = path.join(itemDir, 'runs', 'verify-1.md');
    assert.strictEqual(run('guard-edit.js', edit(wt, report, 'dw:test-runner')).decision, 'none');
    assert.strictEqual(run('guard-edit.js', edit(wt, report, 'test-runner')).decision, 'none');
    assert.strictEqual(run('guard-edit.js', edit(wt, ENGINE, 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(wt, path.join(itemDir, 'plan.md'), 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(wt, path.join(itemDir, 'runs'), 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(wt, path.join(itemDir, 'runs', '..', 'plan.md'), 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(wt, path.join(itemDir, 'runs-2', 'verify-1.md'), 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(wt, path.join(wt, '.claude', 'dw.json'), 'dw:test-runner')).decision, 'deny');
    assert.strictEqual(run('guard-edit.js', edit(main, report, 'dw:test-runner')).decision, 'deny');

    // secondary bind-repo checkout cwd: allowed inside <item>/runs/, denied outside
    const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'tr-bound-')));
    const mkRepo = (name) => {
      const r = path.join(mr, name);
      fs.mkdirSync(r, { recursive: true });
      g(r, 'init', '-q', '-b', 'main');
      g(r, 'config', 'user.email', 'dev@example.com');
      g(r, 'config', 'user.name', 'Dev');
      fs.writeFileSync(path.join(r, 'a.ts'), 'x\n');
      g(r, 'add', '.');
      g(r, 'commit', '-q', '-m', 'init');
      return r;
    };
    const be = mkRepo('shop');
    const ui = mkRepo('shop.web');
    const beWt = path.join(mr, 'be-wt');
    const uiWt = path.join(mr, 'ui-wt');
    g(be, 'worktree', 'add', '-q', '-b', 'feature/901-x', beWt);
    g(ui, 'worktree', 'add', '-q', '-b', 'feature/901-x', uiWt);
    const bItem = path.join(mr, 'shop-research', '901-x');
    fs.mkdirSync(bItem, { recursive: true });
    fs.writeFileSync(path.join(bItem, 'plan.md'), '---\nitem_id: 901\nphase: verify\n---\n# Plan\n');
    assert.strictEqual(stateRun(['init', '--id', '901', '--type', 'task', '--item-dir', bItem], beWt).status, 0);
    assert.strictEqual(stateRun(['bind-repo', uiWt], beWt).status, 0);
    assert.strictEqual(run('guard-edit.js', edit(uiWt, path.join(bItem, 'runs', 'verify-2.md'), 'dw:test-runner')).decision, 'none');
    assert.strictEqual(run('guard-edit.js', edit(uiWt, path.join(uiWt, 'a.ts'), 'dw:test-runner')).decision, 'deny');
  } finally {
    setPhase('implement');
  }
});

test('gate 2: commit lock check spans bound repos and follows git -C and cd', () => {
  const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'g2-multi-')));
  const mkRepo = (name, testRel) => {
    const r = path.join(mr, name);
    fs.mkdirSync(path.join(r, path.dirname(testRel)), { recursive: true });
    g(r, 'init', '-q', '-b', 'main');
    g(r, 'config', 'core.autocrlf', 'false');
    g(r, 'config', 'user.email', 'dev@example.com');
    g(r, 'config', 'user.name', 'Dev');
    fs.writeFileSync(path.join(r, testRel), 'test("ok", () => {});\n');
    g(r, 'add', '.');
    g(r, 'commit', '-q', '-m', 'init');
    return r;
  };
  const be = mkRepo('shop', 'tests/be.test.js');
  const ui = mkRepo('shop.web', 'src/ui.spec.ts');
  const beWt = path.join(mr, 'be-wt');
  const uiWt = path.join(mr, 'ui-wt');
  const otherItemWt = path.join(mr, 'other-wt');
  g(be, 'worktree', 'add', '-q', '-b', 'feature/902-x', beWt);
  g(ui, 'worktree', 'add', '-q', '-b', 'feature/902-x', uiWt);
  g(be, 'worktree', 'add', '-q', '-b', 'feature/903-other', otherItemWt);

  const itemA = path.join(mr, 'shop-research', '902-x');
  const itemB = path.join(mr, 'shop-research', '903-other');
  fs.mkdirSync(itemA, { recursive: true });
  fs.mkdirSync(itemB, { recursive: true });
  fs.writeFileSync(path.join(itemA, 'plan.md'), '---\nitem_id: 902\nphase: commit\n---\n# Plan\n');
  fs.writeFileSync(path.join(itemB, 'plan.md'), '---\nitem_id: 903\nphase: commit\n---\n# Plan\n');

  assert.strictEqual(stateRun(['init', '--id', '902', '--type', 'task', '--item-dir', itemA], beWt).status, 0);
  assert.strictEqual(stateRun(['bind-repo', uiWt], beWt).status, 0);
  assert.strictEqual(stateRun(['init', '--id', '903', '--type', 'task', '--item-dir', itemB], otherItemWt).status, 0);

  const beTest = path.join(beWt, 'tests', 'be.test.js');
  const uiTest = path.join(uiWt, 'src', 'ui.spec.ts');
  const beOrig = fs.readFileSync(beTest, 'utf8');
  const uiOrig = fs.readFileSync(uiTest, 'utf8');
  assert.strictEqual(stateRun(['lock-tests', 'tests/be.test.js'], beWt).status, 0);
  assert.strictEqual(stateRun(['lock-tests', '--repo', uiWt, 'src/ui.spec.ts'], beWt).status, 0);

  // Modified locked test in secondary bound checkout (uiWt): both git -C <uiWt> commit and git commit from beWt are denied
  fs.writeFileSync(uiTest, 'test("weakened", () => {});\n');
  assert.strictEqual(run('gate-bash.js', bash(`git -C "${uiWt}" commit -m x`, undefined, beWt)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash('git commit -m x', undefined, beWt)).decision, 'deny');
  fs.writeFileSync(uiTest, uiOrig);
  assert.strictEqual(run('gate-bash.js', bash(`git -C "${uiWt}" commit -m x`, undefined, beWt)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash('git commit -m x', undefined, beWt)).decision, 'ask');

  // Modified locked test in beWt: cd <beWt> && git commit and git -C <beWt> commit from unbound main are denied,
  // while committing in an unrelated item's worktree is NOT denied
  fs.writeFileSync(beTest, 'test("weakened", () => {});\n');
  assert.strictEqual(run('gate-bash.js', bash(`cd "${beWt}" && git commit -m x`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`git -C "${beWt}" commit -m x`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`cd "${beWt}" && git commit -C HEAD`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash('git -C .. -C be-wt commit -m x', undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`cd -- "${beWt}" && git commit -m x`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`Set-Location -Path "${beWt}"; git commit -m x`, undefined, be, 'PowerShell')).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`cd "${beWt}" && cd /tmp && cd - && git commit -m x`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash(`bash -c "cd '${beWt}' && git commit -m x"`, undefined, be)).decision, 'deny');
  assert.strictEqual(run('gate-bash.js', bash('git commit -m x', undefined, otherItemWt)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`git -C "${otherItemWt}" commit -m x`, undefined, be)).decision, 'ask');
});

// ---------- plugin layout ----------
test('layout: no top-level bin/ (claude.ai plugin installs reject it)', () => {
  assert.ok(!fs.existsSync(path.join(ROOT, 'bin')));
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'dw-state.js')));
});

test('plugin.json: research_root is a directory option', () => {
  const pj = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.strictEqual(pj.userConfig.research_root.type, 'directory');
});

// =====================================================================
// Review round 2. Written first, run once red, then implemented.
// =====================================================================
const approvalRecord = () => path.join(stateDirOf(wt), 'plan-approval.json');
const approve = (planText) =>
  spawnSync('node', [HOOK('plan-approved.js')], {
    input: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'ExitPlanMode', cwd: wt, tool_input: { plan: planText } }),
    encoding: 'utf8',
  });

// ---------- 1. mentioning dw-state.js no longer exempts the whole command ----------
test('r2: a dw-state.js comment does not exempt a forged approval', () => {
  const r = run('gate-bash.js', bash(`echo '{"at":"2099"}' > ${approvalRecord()} # dw-state.js`));
  assert.strictEqual(r.decision, 'deny');
});

test('r2: a real dw-state.js call in one segment does not exempt a write in another', () => {
  const r = run('gate-bash.js', bash(`node scripts/dw-state.js status; echo '{"at":"2099"}' > ${approvalRecord()}`));
  assert.strictEqual(r.decision, 'deny');
});

test('r2: plan.md phase jump next to a dw-state.js call asks', () => {
  setPhase('plan');
  const r = run('gate-bash.js', bash(`printf 'phase: approved' > "${PLAN}"; node scripts/dw-state.js status`));
  assert.strictEqual(r.decision, 'ask');
  assert.match(r.reason, /gate 1/);
  setPhase('implement');
});

test('r2: redirecting dw-state.js output into a state file is denied', () => {
  const r = run('gate-bash.js', bash(`node scripts/dw-state.js status > ${approvalRecord()}`));
  assert.strictEqual(r.decision, 'deny');
});

test('r2: a plain dw-state.js call is still not treated as a state write', () => {
  setPhase('implement');
  assert.strictEqual(run('gate-bash.js', bash('node "C:/x/scripts/dw-state.js" lock-tests Services/Foo/Shop.Foo.Tests/EngineTests.cs')).decision, 'none');
});

// ---------- 6. reading plan.md / state into another file is not a write ----------
test('r2: copying plan.md or state elsewhere does not ask; writing into them does', () => {
  assert.strictEqual(run('gate-bash.js', bash(`cat "${PLAN}" > /tmp/x.md`)).decision, 'none');
  assert.strictEqual(run('gate-bash.js', bash(`cp "${PLAN}" /tmp/x.md`)).decision, 'none');
  assert.strictEqual(run('gate-bash.js', bash(`cat ${stateDirOf(wt)}/item.json > /tmp/item.json`)).decision, 'none');
  assert.strictEqual(run('gate-bash.js', bash(`cp /tmp/x.md "${PLAN}"`)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`mv "${PLAN}" /tmp/x.md`)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`cat /tmp/x.md | tee "${PLAN}"`)).decision, 'ask');
  assert.strictEqual(run('gate-bash.js', bash(`bash -c "echo phase: approved > '${PLAN}'"`)).decision, 'ask');
});

// ---------- 2. line endings and BOM do not break the lock ----------
test('r2: LF->CRLF or an added BOM on a locked test is not a change', () => {
  setPhase('commit');
  lock();
  const original = fs.readFileSync(LOCKED, 'utf8');
  try {
    fs.writeFileSync(LOCKED, original.replace(/\n/g, '\r\n'));
    assert.strictEqual(stateRun(['verify-locks']).status, 0, 'CRLF only');
    assert.strictEqual(run('gate-bash.js', bash('git commit -m x')).decision, 'ask');
    fs.writeFileSync(LOCKED, '\uFEFF' + original);
    assert.strictEqual(stateRun(['verify-locks']).status, 0, 'BOM only');
    fs.writeFileSync(LOCKED, original.replace(/\n/g, '\r\n').replace('class T', 'class U'));
    assert.notStrictEqual(stateRun(['verify-locks']).status, 0, 'real change still detected');
  } finally {
    fs.writeFileSync(LOCKED, original);
    unlock();
    setPhase('implement');
  }
});

// ---------- 3. an unsubstituted ${user_config.research_root} means "unset" ----------
test('r2: item-path treats a literal ${user_config.research_root} as unset', () => {
  const out = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--type', 'bug', '--id', '888', '--title', 'x', '--root', '${user_config.research_root}'], { cwd: wt, encoding: 'utf8' })
  );
  assert.ok(out.item_dir.endsWith('/shop-research/888-x'), out.item_dir);
  assert.ok(!fs.existsSync(path.join(wt, '${user_config.research_root}')));
});

test('r2: plugin.json research_root keeps an empty default', () => {
  const pj = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.strictEqual(pj.userConfig.research_root.default, '');
});

// ---------- 4. the approval is tied to plan.md's content ----------
test('r2: set-phase approved without a prompt only when plan.md matches the approved plan', () => {
  const fm = '---\nitem_id: 123\ntype: Bug\nphase: plan\ntest_mode: test-first\nfix_cycles: 0\n---\n';
  const saved = fs.readFileSync(PLAN, 'utf8');
  try {
    assert.strictEqual(approve('# Plan\n\n## Files that change\n- Engine.cs — null check\n').status, 0);
    fs.writeFileSync(PLAN, fm + '# Plan\r\n## Files that change\r\n-  Engine.cs — null check\r\n');
    assert.strictEqual(run('gate-bash.js', bash('node scripts/dw-state.js set-phase approved')).decision, 'none');
    fs.writeFileSync(PLAN, fm + '# Plan\n## Files that change\n- Engine.cs — rewrite the engine\n');
    const r = run('gate-bash.js', bash('node scripts/dw-state.js set-phase approved'));
    assert.strictEqual(r.decision, 'ask');
    assert.match(r.reason, /differs from the plan you approved/);
  } finally {
    fs.writeFileSync(PLAN, saved);
    try { fs.unlinkSync(approvalRecord()); } catch (_) {}
    setPhase('implement');
  }
});

// ---------- 5. documented limits ----------
test('r2: README names the wrappers the hook does not look inside', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /node -e/);
  assert.match(readme, /python3? -c/);
  assert.match(readme, /alias/);
});

// ---------- dw-usage: tokens per item id from transcripts ----------
test('dw-usage: item sums main + subagent usage by worktree id, dedupes streaming duplicates, writes usage.json', () => {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'shop-research');
  fs.mkdirSync(path.join(root, '55555-demo-item'), { recursive: true });
  const wtp = path.join(projects, 'C--Views-shop-worktrees-55555-demo-item');
  const subs = path.join(wtp, 'sess1', 'subagents');
  fs.mkdirSync(subs, { recursive: true });
  const line = (id, cwd, tok, extra = {}) =>
    JSON.stringify({ type: 'assistant', timestamp: '2026-11-04T10:00:00Z', cwd, gitBranch: 'main', requestId: 'r' + id, message: { id: 'm' + id, model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: tok, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } }, ...extra });
  const wt55555 = String.raw`C:\Views\shop-worktrees\55555-demo-item`;
  fs.writeFileSync(
    path.join(wtp, 'sess1.jsonl'),
    [line(1, String.raw`C:\Views\shop`, 100), line(2, wt55555, 200), line(2, wt55555, 250), line(3, wt55555, 300)].join('\n') // m2 streamed twice
  );
  fs.writeFileSync(path.join(subs, 'agent-a.jsonl'), line(4, wt55555, 400, { isSidechain: true }));
  fs.writeFileSync(path.join(subs, 'agent-a.meta.json'), JSON.stringify({ agentType: 'dw:code-reviewer' }));
  const other = path.join(projects, 'C--Views-shop-worktrees-999-x');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 's2.jsonl'), line(9, String.raw`C:\Views\shop-worktrees\999-x`, 5000));
  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  execFileSync('node', [USAGE, 'item', '--id', '55555', '--root', root, '--projects-dir', projects], { encoding: 'utf8' });
  const j = JSON.parse(fs.readFileSync(path.join(root, '55555-demo-item', 'usage.json'), 'utf8'));
  assert.strictEqual(j.total.calls, 4); // m1 (inferred from its session), m2 deduped, m3, subagent m4
  assert.strictEqual(j.total.output, 100 + 250 + 300 + 400);
  assert.strictEqual(j.by_phase['dw:code-reviewer'].calls, 1);
  assert.ok(fs.existsSync(path.join(root, '55555-demo-item', 'usage.md')));
  execFileSync('node', [USAGE, 'report', '--root', root, '--projects-dir', projects], { encoding: 'utf8' });
  assert.match(fs.readFileSync(path.join(root, 'usage-dashboard.html'), 'utf8'), /#55555/);
});

test('usage-refresh (SessionEnd): exits 0 silently with or without a bound item', () => {
  for (const cwd of [tmp, wt]) {
    const r = spawnSync('node', [HOOK('usage-refresh.js')], { input: JSON.stringify({ hook_event_name: 'SessionEnd', cwd, reason: 'clear' }), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_OPTION_USAGE_AUTO_REFRESH: 'false' } });
    assert.strictEqual(r.status, 0);
    assert.strictEqual(r.stdout, '');
  }
});

test('hooks.json registers the SessionEnd usage hook', () => {
  const h = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert.ok(JSON.stringify(h.hooks.SessionEnd).includes('usage-refresh.js'));
});

test('dw-usage: estimate.json and item signals reach usage.json and the estimated-vs-actual table', () => {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-est-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'shop-research');
  const item = path.join(root, '66666-est-item');
  fs.mkdirSync(item, { recursive: true });
  fs.mkdirSync(path.join(projects, 'p'), { recursive: true });
  const cwd = String.raw`C:\Views\shop-worktrees\66666-est-item`;
  const e = (i) => JSON.stringify({ type: 'assistant', timestamp: '2026-11-04T10:0' + i + ':00Z', cwd, requestId: 'r' + i, message: { id: 'm' + i, model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 1000000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
  fs.writeFileSync(path.join(projects, 'p', 's1.jsonl'), [e(1), e(2)].join('\n'));
  fs.writeFileSync(path.join(item, 'estimate.json'), JSON.stringify({ size: 'XS', files_touched: 1, projects_touched: 1, ambiguity: ['scope-vague', 'design-left-open'], confidence: 'medium' }));
  fs.writeFileSync(path.join(item, 'history.md'), '## Iteration 1\n\n## Iteration 2\n');
  fs.writeFileSync(path.join(item, 'plan.md'), '---\nitem_id: 66666\nfix_cycles: 2\npr:\n---\n# Plan\n');
  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  execFileSync('node', [USAGE, 'refresh', '--id', '66666', '--item-dir', item, '--projects-dir', projects], { encoding: 'utf8' });
  const j = JSON.parse(fs.readFileSync(path.join(item, 'usage.json'), 'utf8'));
  assert.strictEqual(j.estimate.size, 'XS');
  assert.strictEqual(j.signals.iterations, 2);
  assert.strictEqual(j.signals.fix_cycles, 2);
  const html = fs.readFileSync(path.join(root, 'usage-dashboard.html'), 'utf8');
  assert.match(html, /Estimated vs actual/);
  assert.match(html, /over x/); // $30 actual vs XS default top $3
  assert.match(html, /2 iterations|scope grew: 2 iterations/);
});

test('complexity-estimator agent: read-only, haiku, asks caller to resolve insufficient info', () => {
  const t = fs.readFileSync(path.join(ROOT, 'agents', 'complexity-estimator.md'), 'utf8');
  assert.match(t, /^model: haiku/m);
  assert.match(t, /^tools: Read, Grep, Glob$/m);
  assert.match(t, /insufficient_info/);
});

// ---------- multi-repo binding (dw-state bind-repo) ----------
test('multi-repo: bind-repo, guard, status, clear', () => {
  const mr = fs.mkdtempSync(path.join(tmp, 'multi-'));
  const mkRepo = (name) => {
    const r = path.join(mr, name);
    fs.mkdirSync(r, { recursive: true });
    g(r, 'init', '-q', '-b', 'main');
    g(r, 'config', 'user.email', 'dev@example.com');
    g(r, 'config', 'user.name', 'Dev');
    fs.writeFileSync(path.join(r, 'a.ts'), 'x\n');
    g(r, 'add', '.');
    g(r, 'commit', '-q', '-m', 'init');
    return r;
  };
  const be = mkRepo('shop');
  const ui = mkRepo('shop.web');
  const beWt = path.join(mr, 'be-wt');
  const uiWt = path.join(mr, 'ui-wt');
  const uiOther = path.join(mr, 'ui-other');
  const uiUnbound = path.join(mr, 'ui-unbound');
  g(be, 'worktree', 'add', '-q', '-b', 'feature/777-x', beWt);
  g(ui, 'worktree', 'add', '-q', '-b', 'feature/777-x', uiWt);
  g(ui, 'worktree', 'add', '-q', '-b', 'feature/888-y', uiOther);
  g(ui, 'worktree', 'add', '-q', '-b', 'feature/999-z', uiUnbound);
  const item = path.join(mr, 'shop-research', '777-x');
  fs.mkdirSync(item, { recursive: true });
  const planFile = path.join(item, 'plan.md');
  const setP = (p) => fs.writeFileSync(planFile, `---\nitem_id: 777\nphase: ${p}\n---\n# Plan\n`);
  setP('implement');
  const st = (args, cwd) => spawnSync('node', [STATE, ...args], { cwd, encoding: 'utf8' });
  assert.strictEqual(st(['init', '--id', '777', '--type', 'task', '--item-dir', item], beWt).status, 0);
  assert.strictEqual(st(['init', '--id', '888', '--type', 'task', '--item-dir', item], uiOther).status, 0);

  // (c) unbound other repo is still denied
  const file = (root) => path.join(root, 'a.ts');
  let r = run('guard-edit.js', edit(beWt, file(uiWt)));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /outside this item's worktree/);

  // (f) refusals: protected branch, other item; idempotent
  r = st(['bind-repo', ui], beWt);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /protected branch 'main'/);
  r = st(['bind-repo', uiOther], beWt);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /already bound to #888/);
  assert.strictEqual(st(['bind-repo', uiWt], beWt).status, 0);
  assert.strictEqual(st(['bind-repo', uiWt], beWt).status, 0);
  const bound = JSON.parse(fs.readFileSync(path.join(stateDirOf(uiWt), 'item.json'), 'utf8'));
  assert.strictEqual(bound.item_id, '777');
  assert.strictEqual(bound.branch, 'feature/777-x');
  assert.ok(g(uiWt, 'rev-parse', '--show-toplevel').toLowerCase().endsWith('ui-wt'));

  // (a) bound repo, same item: allowed
  assert.strictEqual(run('guard-edit.js', edit(beWt, file(uiWt))).decision, 'none');
  // (b) repo bound to a different item: denied
  assert.strictEqual(run('guard-edit.js', edit(beWt, file(uiOther))).decision, 'deny');
  // (c) still-unbound repo: denied
  assert.strictEqual(run('guard-edit.js', edit(beWt, file(uiUnbound))).decision, 'deny');
  // (d) protected branch in the bound repo's main checkout: denied
  assert.strictEqual(run('guard-edit.js', edit(beWt, file(ui))).decision, 'deny');
  // (e) plan gate applies in the bound repo through the shared plan.md
  setP('plan');
  r = run('guard-edit.js', edit(beWt, file(uiWt)));
  assert.strictEqual(r.decision, 'deny');
  assert.match(r.reason, /phase 'plan'/);
  setP('implement');

  // (h) status lists bound repos; session-start announces them
  const status = JSON.parse(st(['status'], beWt).stdout);
  assert.strictEqual(status.bound_repos.length, 1);
  assert.ok(status.bound_repos[0].path.toLowerCase().endsWith('ui-wt'));
  assert.strictEqual(status.bound_repos[0].branch, 'feature/777-x');
  // the bound checkout knows its primary, and `repos` lists both from either side
  const boundItem = JSON.parse(fs.readFileSync(path.join(stateDirOf(uiWt), 'item.json'), 'utf8'));
  assert.ok(boundItem.primary.toLowerCase().endsWith('be-wt'));
  for (const from of [beWt, uiWt]) {
    const repos = JSON.parse(st(['repos'], from).stdout);
    assert.deepStrictEqual(repos.map((x) => x.role), ['primary', 'bound']);
    assert.ok(repos[0].path.toLowerCase().endsWith('be-wt'));
  }
  const ss = run('session-start.js', { hook_event_name: 'SessionStart', cwd: beWt });
  assert.match(ss.raw.additionalContext, /Also bound \(same item\): .*ui-wt/i);

  // (g) clear unbinds every bound checkout; the other item's checkout stays bound
  const cl = JSON.parse(st(['clear'], beWt).stdout);
  assert.strictEqual(cl.unbound.length, 1);
  assert.ok(!fs.existsSync(path.join(stateDirOf(uiWt), 'item.json')));
  assert.ok(!fs.existsSync(path.join(stateDirOf(beWt), 'item.json')));
  assert.ok(fs.existsSync(path.join(stateDirOf(uiOther), 'item.json')));
});

// ---------- per-repo profiles (api + web in one item) ----------
test('profiles: presets by detection, repo file over override over preset over fallback; locks span repos', () => {
  const profiles = require(path.join(ROOT, 'hooks', 'lib', 'profiles.js'));
  const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'prof-')));
  const mkRepo = (name, origin, files) => {
    const r = path.join(mr, name);
    fs.mkdirSync(path.join(r, 'src'), { recursive: true });
    g(r, 'init', '-q', '-b', 'main');
    g(r, 'config', 'user.email', 'dev@example.com');
    g(r, 'config', 'user.name', 'Dev');
    if (origin) g(r, 'remote', 'add', 'origin', origin);
    fs.writeFileSync(path.join(r, 'src', 'a.ts'), 'x\n');
    for (const [f, text] of Object.entries(files || {})) fs.writeFileSync(path.join(r, f), text);
    g(r, 'add', '.');
    g(r, 'commit', '-q', '-m', 'init');
    return r;
  };
  const be = mkRepo('shop', 'https://github.com/acme/shop.git', { 'Shop.sln': '\n' });
  const ui = mkRepo('shop.web', 'git@github.com:acme/shop.web.git', { 'package.json': '{}\n' });
  const beWt = path.join(mr, 'be-wt');
  const uiWt = path.join(mr, 'ui-wt');
  g(be, 'worktree', 'add', '-q', '-b', 'feature/55-x', beWt);
  g(ui, 'worktree', 'add', '-q', '-b', 'feature/55-x', uiWt);
  const item = path.join(mr, 'shop-research', '55-x');
  fs.mkdirSync(item, { recursive: true });
  const setP = (p) => fs.writeFileSync(path.join(item, 'plan.md'), `---\nitem_id: 55\nphase: ${p}\n---\n# Plan\n`);
  setP('implement');
  const st = (args, cwd) => spawnSync('node', [STATE, ...args], { cwd, encoding: 'utf8' });

  // detection by origin remote (worktrees included) and by preset files
  const be1 = profiles.profileFor(beWt);
  const ui1 = profiles.profileFor(uiWt);
  assert.strictEqual(be1.repo, 'shop');
  assert.strictEqual(ui1.repo, 'shop.web');
  assert.deepStrictEqual(be1.stacks, ['dotnet']);
  assert.deepStrictEqual(ui1.stacks, ['node']);
  assert.strictEqual(be1.gh_repo, 'github.com/acme/shop');
  assert.strictEqual(ui1.gh_repo, 'github.com/acme/shop.web', 'ssh origin parsed');
  assert.strictEqual(ui1.base_branch, 'main', 'no origin/HEAD: main');
  assert.match(be1.build_cmd, /dotnet build/);
  assert.ok(be1.test_globs.some((x) => /UnitTests/.test(x)), 'dotnet preset globs');
  assert.ok(!ui1.test_globs.some((x) => /UnitTests/.test(x)), 'dotnet globs do not leak into the node repo');
  assert.ok(ui1.test_globs.includes('**/*.spec.*'));
  // unknown stack: generic fallback only
  const other = mkRepo('Other', 'https://x/y/Other.git');
  const o1 = profiles.profileFor(other);
  assert.deepStrictEqual(o1.stacks, []);
  assert.deepStrictEqual(o1.profile_source, ['fallback']);
  assert.deepStrictEqual(o1.test_globs, profiles.FALLBACK.test_globs);
  assert.ok(new RegExp(o1.test_command_pattern, 'i').test('pytest -q'));
  assert.strictEqual(o1.build_cmd, '');
  // only object entries are bound repos
  assert.deepStrictEqual(profiles.boundPaths({ bound_repos: ['C:/a', { path: 'C:/b', repo: 'X' }] }), ['C:/b']);
  // research-root override over the preset, the repo's own .claude/dw.json over both
  fs.writeFileSync(path.join(mr, 'shop-research', 'dw-repos.json'), JSON.stringify({ 'shop.web': { base_branch: 'trunk', build_cmd: 'npm run build:web', lint_cmd: 'npm run lint' } }));
  fs.mkdirSync(path.join(uiWt, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(uiWt, '.claude', 'dw.json'), JSON.stringify({ base_branch: 'next', test_globs: ['src/**/*.check.ts'], copy_untracked: ['.env.local', '../secret'] }));
  // profileFor is memoised per process (hooks are short-lived): reload the module to see the new files
  const fresh = (delete require.cache[require.resolve(path.join(ROOT, 'hooks', 'lib', 'profiles.js'))], require(path.join(ROOT, 'hooks', 'lib', 'profiles.js')));
  const ui2 = fresh.profileFor(uiWt);
  assert.strictEqual(ui2.base_branch, 'next', '.claude/dw.json wins');
  assert.strictEqual(ui2.build_cmd, 'npm run build:web', 'override fills what the repo file leaves out');
  assert.strictEqual(ui2.lint_cmd, 'npm run lint');
  assert.match(ui2.test_cmd, /test/, 'preset fills the rest');
  assert.deepStrictEqual(ui2.profile_source, ['.claude/dw.json', 'dw-repos.json', 'preset:node']);
  assert.ok(ui2.test_globs.includes('src/**/*.check.ts') && ui2.test_globs.includes('**/*.spec.*'), 'globs are unioned');
  assert.deepStrictEqual(ui2.copy_untracked, ['.env.local'], 'paths leaving the checkout are dropped');
  assert.ok(ui2.warnings.some((w) => /copy_untracked/.test(w)));
  assert.strictEqual(fresh.profileFor(beWt).base_branch, 'main');
  // dw-state profile works without an item
  const pv = JSON.parse(st(['profile'], uiWt).stdout);
  assert.strictEqual(pv.has_repo_profile, true);
  assert.deepStrictEqual(pv.presets_available.sort(), ['dotnet', 'node']);
  assert.strictEqual(JSON.parse(st(['profile'], other).stdout).has_repo_profile, false);

  assert.strictEqual(st(['init', '--id', '55', '--type', 'task', '--item-dir', item], beWt).status, 0);
  const implBash = (cmd) => run('gate-bash.js', bash(cmd, 'implementer', beWt));
  assert.strictEqual(implBash('yarn ng test shared').decision, 'deny', 'common runners are denied everywhere (fallback)');
  assert.strictEqual(implBash('mycheck run').decision, 'none', 'a repo-specific runner is no concern before its repo is bound');
  fs.writeFileSync(path.join(uiWt, '.claude', 'dw.json'), JSON.stringify({ base_branch: 'next', test_globs: ['src/**/*.check.ts'], test_command_pattern: '\\bmycheck\\b' }));
  assert.strictEqual(st(['bind-repo', uiWt], beWt).status, 0);
  assert.strictEqual(implBash('mycheck run').decision, 'deny', 'bound repo adds its own test command');
  assert.match(implBash('npx vitest run').reason, /may not run tests/);
  assert.strictEqual(implBash('dotnet test x.csproj').decision, 'deny');
  assert.strictEqual(implBash('npm run lint').decision, 'none');

  // edit guard: each repo's own test globs; the dotnet globs do not leak into the node repo, the repo file's globs not into the api repo
  const e = (f) => run('guard-edit.js', edit(beWt, f, 'implementer'));
  assert.strictEqual(e(path.join(uiWt, 'src', 'a.spec.ts')).decision, 'deny');
  assert.strictEqual(e(path.join(uiWt, 'src', 'a.check.ts')).decision, 'deny');
  assert.strictEqual(e(path.join(uiWt, 'src', 'Foo.UnitTests', 'b.ts')).decision, 'none');
  assert.strictEqual(e(path.join(beWt, 'src', 'a.check.ts')).decision, 'none');
  assert.strictEqual(e(path.join(beWt, 'src', 'Foo.UnitTests', 'b.cs')).decision, 'deny');
  // simplifier's "only files in the diff" check uses the repo's own base branch (web: next, which does not exist -> falls back)
  assert.strictEqual(run('guard-edit.js', edit(beWt, path.join(uiWt, 'src', 'a.ts'), 'simplifier')).decision, 'deny');

  // locks in the bound repo: set from the primary with --repo, seen by verify-locks, shell writes and release-locks
  fs.writeFileSync(path.join(uiWt, 'src', 'a.spec.ts'), 'it("x", () => {});\n');
  let r = st(['lock-tests', '--repo', uiWt, 'src/a.spec.ts'], beWt);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(stateDirOf(uiWt), 'tests-locked.json'), 'utf8')).files, ['src/a.spec.ts']);
  assert.ok(!fs.existsSync(path.join(stateDirOf(beWt), 'tests-locked.json')), 'BE state untouched');
  r = st(['verify-locks'], beWt);
  assert.strictEqual(r.status, 0);
  assert.ok(JSON.parse(r.stdout).locked[0].toLowerCase().endsWith('ui-wt/src/a.spec.ts'));
  assert.strictEqual(run('gate-bash.js', bash('echo x > src/a.spec.ts', undefined, beWt)).decision, 'deny', 'locked FE spec via shell from the BE session');
  assert.strictEqual(run('guard-edit.js', edit(beWt, path.join(uiWt, 'src', 'a.spec.ts'))).decision, 'deny');
  fs.writeFileSync(path.join(uiWt, 'src', 'a.spec.ts'), 'changed\n');
  assert.strictEqual(st(['verify-locks'], beWt).status, 1);
  fs.writeFileSync(path.join(uiWt, 'src', 'a.spec.ts'), 'it("x", () => {});\n');
  assert.strictEqual(st(['verify-locks'], beWt).status, 0);
  setP('commit');
  r = st(['release-locks'], beWt);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).pending.length, 1, 'uncommitted FE spec keeps its lock');
  assert.ok(fs.existsSync(path.join(stateDirOf(uiWt), 'tests-locked.json')));
  g(uiWt, 'add', '.');
  g(uiWt, 'commit', '-q', '-m', 'spec');
  r = st(['release-locks'], beWt);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).released.length, 1);
  assert.ok(!fs.existsSync(path.join(stateDirOf(uiWt), 'tests-locked.json')));
});

test('multi-repo docs: agents, pipeline and pr skill know about several repos; example profiles parse', () => {
  const rd = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
  assert.match(rd('agents', 'test-runner.md'), /^repos:$/m);
  assert.match(rd('agents', 'test-runner.md'), /test_cmd/);
  assert.match(rd('agents', 'test-author.md'), /test_filter_hint/);
  assert.match(rd('steps', 'bind-repos.md'), /### Bind the other repos/);
  assert.match(rd('steps', 'pr.md'), /dw-state\.js" repos/);
  assert.match(rd('templates', 'item', 'plan.md'), /^repos: /m);
  const ex = JSON.parse(rd('templates', 'repo', 'dw-repos.example.json'));
  assert.ok(Object.keys(ex).some((k) => !k.startsWith('_')));
  const repoFile = JSON.parse(rd('templates', 'repo', 'dw.example.json'));
  const warnings = [];
  require(path.join(ROOT, 'hooks', 'lib', 'profiles.js')).cleanProfile(repoFile, 'dw.example.json', warnings);
  assert.deepStrictEqual(warnings, [], 'the example .claude/dw.json is valid');
  for (const f of ['node.json', 'dotnet.json']) {
    const w = [];
    const pr = JSON.parse(rd('presets', f));
    require(path.join(ROOT, 'hooks', 'lib', 'profiles.js')).cleanProfile(pr, f, w);
    assert.deepStrictEqual(w, [], f);
    assert.ok(pr.detect.length && pr.test_cmd && pr.test_command_pattern, f);
  }
  const v = (f) => JSON.parse(rd('.claude-plugin', f));
  assert.strictEqual(v('plugin.json').version, v('marketplace.json').plugins[0].version);
  assert.strictEqual(v('plugin.json').license, 'MIT');
});

// ---------- hardening: gate bypasses found by the 0.11 security review ----------
test('hardening: dw-state without .js, .git/dw deletes, dw-repos.json writes, bad regex option', () => {
  const dec = (cmd, agent) => run('gate-bash.js', bash(cmd, agent)).decision;
  assert.strictEqual(dec('node scripts/dw-state set-phase approved'), 'ask', 'set-phase without .js still asks');
  assert.strictEqual(dec('node scripts/dw-state unlock-tests --reason x'), 'ask');
  assert.strictEqual(dec('node scripts/dw-state clear'), 'ask');
  for (const cmd of ['rm -r .git/dw', 'rm .git/dw/*', 'mv .git/dw /tmp/x', 'cd .git/dw', 'Remove-Item -Recurse .git/dw']) {
    assert.strictEqual(dec(cmd), 'deny', cmd);
  }
  assert.strictEqual(dec('cp .git/dw/item.json /tmp/x'), 'none', 'copying out of the state dir is a read');
  assert.strictEqual(dec('echo {} > ../shop-research/dw-repos.json'), 'ask');
  // an invalid override of the test pattern must not crash the hook into a fail-open exit 1
  const r = run('gate-bash.js', bash('git push origin x'), { CLAUDE_PLUGIN_OPTION_TEST_COMMAND_PATTERN: '(' });
  assert.strictEqual(r.decision, 'ask');
  // an unexpected internal error becomes an ask, not an exit-1 pass-through
  const crash = spawnSync('node', ['-e', `const c=require(${JSON.stringify(path.join(ROOT, 'hooks', 'lib', 'common.js'))});c.failSafe();throw new Error('boom')`], { encoding: 'utf8' });
  assert.strictEqual(crash.status, 0);
  assert.strictEqual(JSON.parse(crash.stdout).hookSpecificOutput.permissionDecision, 'ask');
  // editing dw-repos.json or a repo's .claude/dw.json through the Edit tool asks too
  const rr = run('guard-edit.js', edit(wt, path.join(tmp, 'shop-research', 'dw-repos.json')));
  assert.strictEqual(rr.decision, 'ask');
  assert.strictEqual(run('guard-edit.js', edit(wt, path.join(wt, '.claude', 'dw.json'))).decision, 'ask');
  assert.strictEqual(dec('echo {} > .claude/dw.json'), 'ask');
});

test('hardening: init validates ids and item folder; bind-repo limits; override cannot weaken test protection', () => {
  const profiles = require(path.join(ROOT, 'hooks', 'lib', 'profiles.js'));
  const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'hard-')));
  const mkRepo = (name, origin) => {
    const r = path.join(mr, name);
    fs.mkdirSync(r, { recursive: true });
    g(r, 'init', '-q', '-b', 'main');
    g(r, 'config', 'user.email', 'dev@example.com');
    g(r, 'config', 'user.name', 'Dev');
    if (origin) g(r, 'remote', 'add', 'origin', origin);
    fs.writeFileSync(path.join(r, 'a.txt'), 'x\n');
    g(r, 'add', '.');
    g(r, 'commit', '-q', '-m', 'init');
    return r;
  };
  const be = mkRepo('shop', 'https://h/o/shop.git');
  const beWt = path.join(mr, 'be-wt');
  g(be, 'worktree', 'add', '-q', '-b', 'feature/66-x', beWt);
  const item = path.join(mr, 'shop-research', '66-x');
  fs.mkdirSync(item, { recursive: true });
  const st = (args, cwd) => spawnSync('node', [STATE, ...args], { cwd, encoding: 'utf8' });
  const init = (id, dir) => st(['init', '--id', id, '--type', 'task', '--item-dir', dir], beWt);

  assert.notStrictEqual(init('abc', item).status, 0, 'non-numeric id');
  assert.match(init('local-x', item).stderr, /--id must be/);
  assert.match(st(['init', '--id', '66', '--type', 'story', '--item-dir', item], beWt).stderr, /--type must be/);
  assert.match(st(['init', '--id', '66', '--tracker', 'local', '--item-dir', item], beWt).stderr, /local item needs a local-<n> id/);
  assert.match(init('66', os.homedir()).stderr, /inside the research root/);
  assert.match(init('66', path.join(mr, 'shop-research')).stderr, /inside the research root/, 'the root itself is not an item folder');
  assert.match(init('66', beWt).stderr, /inside the research root/);
  assert.strictEqual(init('66', item).status, 0);
  assert.match(init('66', path.join(mr, 'shop-research', 'other')).stderr, /refusing to point it elsewhere/);
  assert.strictEqual(init('66', item).status, 0, 're-init with the same folder is fine');
  assert.notStrictEqual(st(['item-path', '--id', '../../x', '--title', 't'], beWt).status, 0);

  // bind-repo: detached HEAD and unknown repos outside the research family are refused
  const stray = mkRepo('Stray', 'https://h/o/Stray.git');
  const strayWt = path.join(mr, 'stray-wt');
  g(stray, 'worktree', 'add', '-q', '-b', 'feature/66-x', strayWt);
  fs.mkdirSync(path.join(mr, 'Stray-research'), { recursive: true });
  assert.match(st(['bind-repo', strayWt], beWt).stderr, /has no repo profile/);
  const det = path.join(mr, 'det-wt');
  g(be, 'worktree', 'add', '-q', '--detach', det);
  assert.match(st(['bind-repo', det], beWt).stderr, /detached HEAD/);
  const detEdit = run('guard-edit.js', edit(det, path.join(det, 'a.txt')));
  assert.strictEqual(detEdit.decision, 'ask', 'edit in a detached checkout asks');

  // override validation: only additions to test protection, bad values ignored and reported
  fs.writeFileSync(
    path.join(mr, 'shop-research', 'dw-repos.json'),
    JSON.stringify({ shop: { test_globs: ['!**', 'extra/**/*.t'], test_command_pattern: '(a+)+$', base_branch: '--evil', gh_repo: 'x y' } })
  );
  const fresh = (delete require.cache[require.resolve(path.join(ROOT, 'hooks', 'lib', 'profiles.js'))], require(path.join(ROOT, 'hooks', 'lib', 'profiles.js')));
  const p = fresh.profileFor(beWt);
  assert.strictEqual(p.base_branch, 'main');
  assert.ok(!p.test_globs.includes('!**'));
  assert.ok(p.test_globs.includes('**/tests/**'), 'fallback is kept');
  assert.match(p.test_command_pattern, /dotnet/);
  assert.ok(!/\(a\+\)\+/.test(p.test_command_pattern), 'unsafe regex dropped');
  assert.ok(p.warnings.length >= 3);
  // an empty list is ignored, a valid addition is unioned
  fs.writeFileSync(path.join(mr, 'shop-research', 'dw-repos.json'), JSON.stringify({ shop: { test_globs: [], test_command_pattern: 'mytest' } }));
  const f2 = (delete require.cache[require.resolve(path.join(ROOT, 'hooks', 'lib', 'profiles.js'))], require(path.join(ROOT, 'hooks', 'lib', 'profiles.js')));
  const p2 = f2.profileFor(beWt);
  assert.ok(p2.test_globs.length > 0);
  assert.ok(new RegExp(p2.test_command_pattern, 'i').test('mytest run') && new RegExp(p2.test_command_pattern, 'i').test('dotnet test x'), p2.test_command_pattern);
});

test('docs: bound-repo shell rule has one home and the skills point to it; pipeline uses path, not worktree, for S repos', () => {
  const rd = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
  assert.match(rd('skills', 'worktree', 'SKILL.md'), /## Running commands in a bound repo/);
  for (const f of [['steps', 'commit.md'], ['steps', 'pr.md'], ['steps', 'pr-sweep.md'], ['skills', 'resume', 'SKILL.md']]) {
    assert.match(rd(...f), /Running commands in a bound repo/, f.join('/'));
  }
  assert.match(rd('steps', 'bind-repos.md'), /that repo's `path`, `base`/);
  assert.match(rd('steps', 'plan.md'), /not in `repos:` needs a plan\.md edit and a new gate-1 approval/);
});

// ---------- real paths: a short 8.3 name, junction or symlink must not change a decision ----------
test('real paths: short-name path to an ignored file, an item file and lock-tests behave like the long path', (t) => {
  if (process.platform !== 'win32') return t.skip('8.3 short names are Windows only');
  const short = (p) => spawnSync('cmd.exe', ['/d', '/s', '/c', `for %I in ("${p}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).stdout.trim();
  const ignored = path.join(research, 'real-path-check.md');
  fs.writeFileSync(ignored, 'x\n');
  const sIgnored = short(ignored);
  if (!sIgnored || sIgnored.toLowerCase() === ignored.toLowerCase()) return t.skip('no 8.3 alias on this volume');
  // git-ignored Research file on main: allowed by long and short spelling alike
  assert.strictEqual(run('guard-edit.js', edit(main, ignored)).decision, 'none');
  assert.strictEqual(run('guard-edit.js', edit(main, sIgnored)).decision, 'none', 'short spelling of an ignored file');
  // a tracked production file in the main checkout stays denied through the short spelling
  const tracked = path.join(main, 'Services', 'Foo', 'Engine.cs');
  assert.strictEqual(run('guard-edit.js', edit(main, short(tracked))).decision, 'deny');

  // lock-tests with a short path records the repo-relative name, not ../../..
  const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'short-')));
  const repo = path.join(mr, 'shop');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, 'config', 'user.email', 'dev@example.com');
  g(repo, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(repo, 'src', 'a.spec.ts'), 'x\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  const wtr = path.join(mr, 'wt');
  g(repo, 'worktree', 'add', '-q', '-b', 'feature/77-x', wtr);
  const item = path.join(mr, 'shop-research', '77-x');
  fs.mkdirSync(item, { recursive: true });
  fs.writeFileSync(path.join(item, 'plan.md'), '---\nitem_id: 77\nphase: implement\n---\n# Plan\n');
  const st = (args, cwd) => spawnSync('node', [STATE, ...args], { cwd, encoding: 'utf8' });
  assert.strictEqual(st(['init', '--id', '77', '--type', 'task', '--item-dir', short(item)], wtr).status, 0, 'short item folder accepted');
  const sSpec = short(path.join(wtr, 'src', 'a.spec.ts'));
  const r = st(['lock-tests', sSpec], wtr);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout).locked, ['src/a.spec.ts']);
  // the item folder through its short name is still "inside the item folder" for the guard (plan.md stays editable there)
  assert.notStrictEqual(run('guard-edit.js', edit(wtr, short(path.join(item, 'plan.md')))).decision, 'deny');
});

// ---------- dw-usage v2: config, areas, stages, thresholds, claims, folder items, sticky attribution ----------
test('dw-usage v2: areas and stages come from usage-config.json; thresholds fire and merge with usage-config.local.json', () => {
  const usage = require(path.join(ROOT, 'scripts', 'dw-usage.js'));
  const u = fs.mkdtempSync(path.join(tmp, 'usage-v2-cfg-'));
  const cfg = usage.loadConfig(u);

  // generic area rules from usage-config.json
  assert.deepStrictEqual(usage.areaOf('src/auth/login.ts', cfg._areas), { area: 'src', module: 'src/auth', kind: 'prod' });
  assert.deepStrictEqual(usage.areaOf('src/auth/login.spec.ts', cfg._areas), { area: 'src', module: 'src/auth', kind: 'test' });
  assert.deepStrictEqual(usage.areaOf('src/index.ts', cfg._areas), { area: 'src', module: 'src', kind: 'prod' });
  assert.deepStrictEqual(usage.areaOf('/repo/.claude/dw.json', cfg._areas), { ignored: true });
  assert.strictEqual(usage.areaOf('README.md', cfg._areas), null);

  // stage mapping
  assert.strictEqual(cfg._stageOf('main'), 'conversation');
  assert.strictEqual(cfg._stageOf('main:dw:commit'), 'ceremony');
  assert.strictEqual(cfg._stageOf('dw:implementer'), 'implement');
  assert.strictEqual(cfg._stageOf('dw:test-author'), 'test');
  assert.strictEqual(cfg._stageOf('dw:code-reviewer'), 'review');
  assert.strictEqual(cfg._stageOf('dw:pr-sweep'), 'pr feedback');
  assert.strictEqual(cfg._stageOf('dw:researcher'), 'understand');
  assert.strictEqual(cfg._stageOf('general-purpose'), 'other');

  // activeMin: sums gaps <= gapMin and ignores longer breaks
  assert.strictEqual(
    usage.activeMin(['2026-11-04T10:00:00Z', '2026-11-04T10:05:00Z', '2026-11-04T10:45:00Z', '2026-11-04T10:55:00Z'], 15),
    15
  );

  // thresholds fire on metrics
  const item = {
    total: { usd: 10 },
    by_stage: { ceremony: { usd: 3 }, conversation: { usd: 4 } },
    by_phase: { 'dw:implementer': { usd: 1, calls: 2 }, 'dw:test-author': { usd: 3, calls: 4 }, Explore: { usd: 0.5, calls: 4 } },
    main: { heavy_usd: 6 },
    context: { peak_tokens: 190000, compactions: { auto: 2, manual: 0 } },
    prompts: 20,
    final: true,
    usd_after_merge: 2,
  };
  const m = usage.metricsOf(item, cfg, { low: 1, high: 5 });
  const flags = usage.flagsOf(m, cfg);
  for (const k of ['ceremony_share', 'conversation_share', 'heavy_context_share', 'peak_context_tokens', 'test_to_impl_ratio', 'explore_calls', 'over_estimate', 'after_merge_share', 'user_prompts', 'compactions']) {
    assert.ok(flags.includes(k), 'expected threshold to fire: ' + k);
  }

  // local override merges thresholds per rule and replaces other top-level keys
  fs.writeFileSync(
    path.join(u, 'usage-config.local.json'),
    JSON.stringify({ active_gap_min: 30, thresholds: { ceremony_share: { max: 0.5 }, user_prompts: { max: 25 } } })
  );
  const merged = usage.loadConfig(u);
  assert.strictEqual(merged.active_gap_min, 30);
  assert.strictEqual(merged.thresholds.ceremony_share.max, 0.5);
  assert.strictEqual(merged.thresholds.ceremony_share.format, 'pct', 'rule metadata preserved on merge');
  assert.strictEqual(merged.thresholds.compactions.max, 1, 'other rules preserved on merge');
  const flagsAfter = usage.flagsOf(m, merged);
  assert.ok(!flagsAfter.includes('ceremony_share'));
  assert.ok(!flagsAfter.includes('user_prompts'));
  assert.ok(flagsAfter.includes('compactions'));
});

test('dw-usage v2: edited files, prompts, <synthetic> $0, --session claims and folder items without an id reach usage.json, dashboard and usage-help.html', () => {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-v2-e2e-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'app-research');
  const item42 = path.join(root, '42-login-fix');
  const folderItem = path.join(root, 'adhoc-notes');
  fs.mkdirSync(item42, { recursive: true });
  fs.mkdirSync(folderItem, { recursive: true });
  const projDir = path.join(projects, 'app');
  fs.mkdirSync(projDir, { recursive: true });

  const wt42 = '/repos/app-worktrees/42-login-fix';
  const mainCwd = '/repos/app';
  const asst = (id, cwd, extra = {}) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: extra.ts || '2026-11-04T10:00:00Z',
      cwd,
      gitBranch: extra.branch || 'main',
      requestId: 'r' + id,
      attributionSkill: extra.skill,
      message: {
        id: 'm' + id,
        model: extra.model || 'claude-sonnet-5-5',
        content: extra.content || [],
        usage: { input_tokens: 100, output_tokens: extra.out || 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    });
  const usr = (id, cwd, content, extra = {}) =>
    JSON.stringify({
      type: 'user',
      uuid: 'u' + id,
      timestamp: extra.ts || '2026-11-04T10:00:00Z',
      cwd,
      message: { role: 'user', content },
      ...extra,
    });

  // Session s1: worktree 42 with streaming chunks editing two files, <synthetic> call, real prompts and noise prompts
  fs.writeFileSync(
    path.join(projDir, 's1.jsonl'),
    [
      usr(1, wt42, 'Fix login bug'),
      usr(2, wt42, '<task-notification>subagent done</task-notification>'),
      usr(3, wt42, 'meta prompt', { isMeta: true }),
      usr(4, wt42, [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
      usr(5, wt42, [{ type: 'text', text: 'Also add a spec' }]),
      asst(1, wt42, {
        ts: '2026-11-04T10:01:00Z',
        content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'src/auth/login.ts' } }],
      }),
      // streaming duplicate for m1/r1 adding a second edited file
      asst(1, wt42, {
        ts: '2026-11-04T10:01:05Z',
        out: 1500,
        content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'src/auth/login.spec.ts' } }],
      }),
      asst(2, wt42, { ts: '2026-11-04T10:02:00Z', model: '<synthetic>', out: 500000 }),
    ].join('\n')
  );

  // Session s-claim: main checkout (no id in cwd/branch), claimed for item 42 via --session
  fs.writeFileSync(
    path.join(projDir, 's-claim.jsonl'),
    [usr(10, mainCwd, 'Discuss design'), asst(10, mainCwd, { ts: '2026-11-04T10:05:00Z', out: 2000 })].join('\n')
  );

  // Session s-folder: main checkout, claimed for folder item without an id
  fs.writeFileSync(
    path.join(projDir, 's-folder.jsonl'),
    [usr(20, mainCwd, 'Investigate metrics'), asst(20, mainCwd, { ts: '2026-11-04T10:10:00Z', out: 3000 })].join('\n')
  );

  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  // Item 42 with explicit --session claim
  const r42 = JSON.parse(
    execFileSync('node', [USAGE, 'item', '--id', '42', '--root', root, '--projects-dir', projects, '--session', 's-claim'], { encoding: 'utf8' })
  );
  assert.ok(Array.isArray(r42.signals));
  const j42 = JSON.parse(fs.readFileSync(path.join(item42, 'usage.json'), 'utf8'));
  assert.strictEqual(j42.item_id, '42');
  assert.strictEqual(j42.prompts, 3); // 2 real prompts in s1 + 1 in s-claim (noise ignored)
  assert.strictEqual(j42.sessions, 2);
  assert.deepStrictEqual(j42.scope, { sessions: ['s-claim'] });
  assert.strictEqual(j42.by_model['<synthetic>'].usd, 0);
  assert.deepStrictEqual(j42.unknown_models, []);
  assert.ok(j42.edited_files.includes('src/auth/login.ts') && j42.edited_files.includes('src/auth/login.spec.ts'));
  assert.deepStrictEqual(j42.areas, [
    { area: 'src', module: 'src/auth', kind: 'prod', files: 1 },
    { area: 'src', module: 'src/auth', kind: 'test', files: 1 },
  ]);

  // Folder item without --session fails before scope is stored
  const failFolder = spawnSync('node', [USAGE, 'item', '--item-dir', folderItem, '--projects-dir', projects], { encoding: 'utf8' });
  assert.notStrictEqual(failFolder.status, 0);
  assert.match(failFolder.stderr, /--session/);

  // Folder item with --session succeeds and remembers scope on subsequent refresh (including relative --item-dir .)
  execFileSync('node', [USAGE, 'item', '--item-dir', '.', '--session', 's-folder', '--projects-dir', projects], { cwd: folderItem, encoding: 'utf8' });
  const jf = JSON.parse(fs.readFileSync(path.join(folderItem, 'usage.json'), 'utf8'));
  assert.strictEqual(jf.item_id, null);
  assert.strictEqual(jf.status, 'folder');
  assert.strictEqual(jf.label, 'adhoc-notes');
  assert.strictEqual(jf.title, 'adhoc notes');
  assert.deepStrictEqual(jf.scope, { sessions: ['s-folder'] });
  execFileSync('node', [USAGE, 'item', '--item-dir', '.', '--projects-dir', projects], { cwd: folderItem, encoding: 'utf8' });

  // Report builds both usage-dashboard.html and usage-help.html
  const rep = JSON.parse(execFileSync('node', [USAGE, 'report', '--root', root, '--projects-dir', projects], { encoding: 'utf8' }));
  assert.strictEqual(rep.items, 2);
  assert.strictEqual(rep.coverage, 1);
  const dash = fs.readFileSync(path.join(root, 'usage-dashboard.html'), 'utf8');
  const help = fs.readFileSync(path.join(root, 'usage-help.html'), 'utf8');
  assert.match(dash, /#42/);
  assert.match(dash, /adhoc-notes/);
  assert.match(dash, /usage-help\.html/);
  assert.match(help, /How to read the usage stats/);
  assert.match(help, /Item id but no usage\.json/);
});

test('dw-usage v2: sticky skill attribution keeps last main-session skill across untagged turns and tool results until next user prompt; subagents never inherit', () => {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-v2-sticky-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'app-research');
  const itemDir = path.join(root, 'local-1-sticky');
  fs.mkdirSync(itemDir, { recursive: true });
  const projDir = path.join(projects, 'app');
  const subDir = path.join(projDir, 'sess-sticky', 'subagents');
  fs.mkdirSync(subDir, { recursive: true });

  const wtDir = '/repos/app-worktrees/local-1-sticky';
  const asst = (id, extra = {}) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: extra.ts || '2026-11-04T11:00:00Z',
      cwd: wtDir,
      requestId: 'r' + id,
      ...(extra.skill ? { attributionSkill: extra.skill } : {}),
      message: {
        id: 'm' + id,
        model: 'claude-sonnet-5-5',
        usage: { input_tokens: 100, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    });
  const usr = (id, content, extra = {}) =>
    JSON.stringify({
      type: 'user',
      uuid: 'u' + id,
      timestamp: '2026-11-04T11:00:00Z',
      cwd: wtDir,
      message: { role: 'user', content },
      ...extra,
    });

  fs.writeFileSync(
    path.join(projDir, 'sess-sticky.jsonl'),
    [
      usr(1, '/dw:deliver local-1'),
      asst(1, { skill: 'dw:deliver' }), // tagged -> main:dw:deliver (implement)
      usr(2, [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]), // tool result: must NOT reset sticky
      usr(3, '<task-notification>agent done</task-notification>'), // task notification: must NOT reset sticky
      asst(2), // untagged -> inherits dw:deliver (implement)
      usr(4, 'Quick follow-up question'), // real user prompt -> resets sticky
      asst(3), // untagged -> main (conversation)
    ].join('\n')
  );

  // Subagent: tagged first call + untagged second call, neither should ever inherit sticky skill
  fs.writeFileSync(
    path.join(subDir, 'agent-1.jsonl'),
    [asst(10, { skill: 'dw:deliver' }), asst(11)].join('\n')
  );
  fs.writeFileSync(path.join(subDir, 'agent-1.meta.json'), JSON.stringify({ agentType: 'dw:researcher' }));

  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  execFileSync('node', [USAGE, 'item', '--id', 'local-1', '--root', root, '--projects-dir', projects], { encoding: 'utf8' });
  const j = JSON.parse(fs.readFileSync(path.join(itemDir, 'usage.json'), 'utf8'));

  assert.strictEqual(j.item_id, 'local-1');
  assert.strictEqual(j.by_phase['main:dw:deliver'].calls, 2, 'tagged + untagged after tool result/notification');
  assert.strictEqual(j.by_phase['main'].calls, 1, 'turn after real user prompt resets to conversation');
  assert.strictEqual(j.by_phase['dw:researcher'].calls, 2, 'subagent calls stay under agent type');
  assert.strictEqual(j.by_stage.implement.calls, 2);
  assert.strictEqual(j.by_stage.conversation.calls, 1);
  assert.strictEqual(j.by_stage.understand.calls, 2);
});

test('dw-state: archive moves the item folder to <root>/archive, is idempotent, refuses overwrite, item-path refuses to re-create it, and next-local-id skips archived local ids', () => {
  const rRoot = fs.mkdtempSync(path.join(tmp, 'archive-root-'));
  const created = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--id', '555', '--title', 'Cleanup me', '--root', rRoot], { cwd: main, encoding: 'utf8' })
  );
  assert.ok(fs.existsSync(created.item_dir));

  // First archive moves the folder to <root>/archive/<name>
  const first = JSON.parse(execFileSync('node', [STATE, 'archive', '--id', '555', '--root', rRoot], { cwd: main, encoding: 'utf8' }));
  assert.ok(first.archived.endsWith('/archive/555-cleanup-me'), first.archived);
  assert.strictEqual(first.from, created.item_dir);
  assert.ok(!fs.existsSync(created.item_dir));
  assert.ok(fs.existsSync(first.archived));

  // Second archive is idempotent
  const second = JSON.parse(execFileSync('node', [STATE, 'archive', '--id', '555', '--root', rRoot], { cwd: main, encoding: 'utf8' }));
  assert.strictEqual(second.archived, first.archived);
  assert.strictEqual(second.already, true);

  // item-path refuses to silently re-create an archived item
  const recreate = spawnSync('node', [STATE, 'item-path', '--id', '555', '--title', 'Again', '--root', rRoot], { cwd: main, encoding: 'utf8' });
  assert.notStrictEqual(recreate.status, 0);
  assert.match(recreate.stderr, /is archived at/);
  assert.match(recreate.stderr, /555-cleanup-me/);

  // Refuses to overwrite an existing archived folder if a duplicate appears in root
  fs.mkdirSync(created.item_dir, { recursive: true });
  const overwrite = spawnSync('node', [STATE, 'archive', '--id', '555', '--root', rRoot], { cwd: main, encoding: 'utf8' });
  assert.notStrictEqual(overwrite.status, 0);
  assert.match(overwrite.stderr, /already exists; refusing to overwrite/);
  assert.ok(fs.existsSync(created.item_dir));

  // next-local-id scans archive/ too so archived local ids are never re-issued
  const loc = JSON.parse(execFileSync('node', [STATE, 'item-path', '--id', 'local-1', '--title', 'Local item', '--root', rRoot], { cwd: main, encoding: 'utf8' }));
  execFileSync('node', [STATE, 'archive', '--id', 'local-1', '--root', rRoot], { cwd: main, encoding: 'utf8' });
  assert.ok(!fs.existsSync(loc.item_dir));
  const next = JSON.parse(execFileSync('node', [STATE, 'next-local-id', '--root', rRoot], { cwd: main, encoding: 'utf8' }));
  assert.strictEqual(next.id, 'local-2');
});

test('dw-state: archive refuses while a checkout is still bound to the item', () => {
  const r = spawnSync('node', [STATE, 'archive', '--id', '123', '--root', research], { cwd: main, encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /still bound to/);
  assert.match(r.stderr, /clear/);
  assert.ok(fs.existsSync(itemDir));
});

test('dw-usage: archived items stay on the dashboard and refresh writes usage-dashboard.html to the real root', () => {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-archive-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'app-research');
  const projDir = path.join(projects, 'app');
  fs.mkdirSync(projDir, { recursive: true });

  const archivedItem = path.join(root, 'archive', '88-archived-fix');
  fs.mkdirSync(archivedItem, { recursive: true });
  fs.writeFileSync(
    path.join(projDir, 's88.jsonl'),
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-11-04T12:00:00Z',
      cwd: '/repos/app-worktrees/88-archived-fix',
      requestId: 'r88',
      message: {
        id: 'm88',
        model: 'claude-sonnet-5-5',
        usage: { input_tokens: 100, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }) + '\n'
  );

  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  // refresh finds the archived item by --id and writes usage-dashboard.html / usage-help.html to the real root
  const out = JSON.parse(
    execFileSync('node', [USAGE, 'refresh', '--id', '88', '--root', root, '--projects-dir', projects], { encoding: 'utf8' })
  );
  assert.ok(out.item_dir.endsWith('/archive/88-archived-fix'), out.item_dir);
  assert.strictEqual(out.dashboard.items, 1);
  assert.ok(fs.existsSync(path.join(root, 'usage-dashboard.html')));
  assert.ok(fs.existsSync(path.join(root, 'usage-help.html')));
  assert.ok(!fs.existsSync(path.join(root, 'archive', 'usage-dashboard.html')));

  // refresh with --item-dir (no --root) also resolves the real root two levels up
  fs.unlinkSync(path.join(root, 'usage-dashboard.html'));
  const outByDir = JSON.parse(
    execFileSync('node', [USAGE, 'refresh', '--id', '88', '--item-dir', archivedItem, '--projects-dir', projects], { encoding: 'utf8' })
  );
  assert.strictEqual(outByDir.dashboard.items, 1);
  assert.ok(fs.existsSync(path.join(root, 'usage-dashboard.html')));
  assert.ok(!fs.existsSync(path.join(root, 'archive', 'usage-dashboard.html')));
  assert.match(fs.readFileSync(path.join(root, 'usage-dashboard.html'), 'utf8'), /#88/);
});

// ---------- dw-usage: standalone ad-hoc sessions ----------
const USAGE_CLI = path.join(ROOT, 'scripts', 'dw-usage.js');

// transcripts root with one main session per [session, cwd, project folder, age in seconds, extra entry fields]
function adhocFixture(sessions) {
  const u = fs.mkdtempSync(path.join(tmp, 'usage-adhoc-'));
  const projects = path.join(u, 'projects');
  const cwd = path.join(u, 'my.app');
  fs.mkdirSync(cwd, { recursive: true });
  const encoded = cwd.replace(/[^a-zA-Z0-9]/g, '-');
  const write = (session, at = cwd, project = encoded, age = 0, extra = {}, calls = 1) => {
    const file = path.join(projects, project, session + '.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lines = [];
    for (let n = 1; n <= calls; n++)
      lines.push(
        JSON.stringify({
          type: 'assistant',
          timestamp: `2026-11-04T10:0${n}:00Z`,
          cwd: at,
          gitBranch: 'main',
          requestId: session + n,
          message: { id: session + n, model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 1000 } },
          ...extra,
        })
      );
    fs.writeFileSync(file, lines.join('\n') + '\n');
    const when = new Date(Date.now() - age * 1000);
    fs.utimesSync(file, when, when);
  };
  for (const s of sessions) write(...s);
  const root = path.join(u, 'app-research');
  const cli = (args, opts = {}) => spawnSync('node', [USAGE_CLI, ...args, '--projects-dir', projects], { cwd, encoding: 'utf8', ...opts });
  const adhoc = (args, opts) => {
    const r = cli(['adhoc', '--root', root, ...args], opts);
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const folders = () => (fs.existsSync(path.join(root, 'archive')) ? fs.readdirSync(path.join(root, 'archive')) : []);
  return { u, projects, cwd, root, write, cli, adhoc, folders };
}
const readUsage = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'usage.json'), 'utf8'));

test('dw-usage adhoc: --session auto prefers the environment, else the newest main transcript of the current folder', () => {
  const usage = require(USAGE_CLI);
  const f = adhocFixture([]);
  assert.strictEqual(usage.resolveCurrentSession(f.projects, f.cwd), null);
  f.write('s-old', f.cwd, undefined, 300);
  f.write('s-new', f.cwd, undefined, 200);
  f.write('s-elsewhere', path.join(f.u, 'other'), 'other-project', 10);
  assert.strictEqual(usage.resolveCurrentSession(f.projects, f.cwd), 's-new');
  // matched by the last entry's cwd when the project folder name says nothing
  f.write('s-by-cwd', f.cwd, 'unrelated-name', 100);
  assert.strictEqual(usage.resolveCurrentSession(f.projects, f.cwd), 's-by-cwd');
  // subagent transcripts are never picked
  const sub = path.join(f.projects, 'unrelated-name', 's-by-cwd', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, 'agent-1.jsonl'), JSON.stringify({ cwd: f.cwd }) + '\n');
  assert.strictEqual(usage.resolveCurrentSession(f.projects, f.cwd), 's-by-cwd');

  assert.strictEqual(readUsage(f.adhoc(['--title', 'Auto']).item_dir).scope.sessions.join(), 's-by-cwd');
  const env = { ...process.env, CLAUDE_SESSION_ID: 's-old' };
  assert.strictEqual(readUsage(f.adhoc(['--title', 'Env', '--session', 'auto'], { env }).item_dir).scope.sessions.join(), 's-old');
  const code = { ...process.env, CLAUDE_CODE_SESSION_ID: 's-new' };
  assert.strictEqual(readUsage(f.adhoc(['--title', 'Code env'], { env: code }).item_dir).scope.sessions.join(), 's-new');

  const none = f.cli(['adhoc', '--root', f.root, '--title', 'Nowhere'], { cwd: f.u });
  assert.notStrictEqual(none.status, 0);
  assert.match(none.stderr, /cannot detect the current session/);
});

test('dw-usage adhoc: creates an archived folder outside git, re-runs update it, --size feeds estimate.json and the dashboard shows the badge', () => {
  const f = adhocFixture([]);
  f.write('s1');
  const title = "Fix the flaky nightly export job and clean up it's logging";
  const first = f.adhoc(['--title', title, '--type', 'Bug', '--size', 'm']);
  assert.strictEqual(first.status, 'adhoc');
  assert.strictEqual(first.calls, 1);
  assert.strictEqual(first.dashboard.items, 1);
  assert.strictEqual(first.dashboard.coverage, 1);
  assert.match(first.item_dir, /\/app-research\/archive\/adhoc-\d{8}-fix-the-flaky-nightly-export-job-and$/);
  const estimateFile = path.join(first.item_dir, 'estimate.json');
  const estimate = JSON.parse(fs.readFileSync(estimateFile, 'utf8'));
  assert.strictEqual(estimate.size, 'M');
  assert.strictEqual(estimate.size_source, 'user');
  assert.ok(!isNaN(Date.parse(estimate.estimated_at)));
  const j = readUsage(first.item_dir);
  assert.deepStrictEqual([j.item_id, j.title, j.type, j.status, j.final, j.estimate.size], [null, title, 'bug', 'adhoc', false, 'M']);
  const md = fs.readFileSync(path.join(first.item_dir, 'usage.md'), 'utf8');
  assert.match(md, /Size given by you: \*\*M\*\*/);
  assert.doesNotMatch(md, /undefined/);

  // same session again, with more work, another title and size: same folder, stored size and type kept
  f.write('s1', undefined, undefined, 0, {}, 3);
  const again = f.adhoc(['--title', 'Renamed', '--size', 'XL']);
  assert.strictEqual(again.item_dir, first.item_dir);
  assert.strictEqual(again.calls, 3);
  assert.strictEqual(f.folders().length, 1);
  assert.strictEqual(JSON.parse(fs.readFileSync(estimateFile, 'utf8')).size, 'M');
  assert.deepStrictEqual([readUsage(first.item_dir).title, readUsage(first.item_dir).type], ['Renamed', 'bug']);

  // refresh and report keep title, type and status
  const refreshed = f.cli(['refresh', '--item-dir', first.item_dir]);
  assert.strictEqual(refreshed.status, 0, refreshed.stderr);
  assert.strictEqual(f.cli(['report', '--root', f.root]).status, 0);
  assert.deepStrictEqual([readUsage(first.item_dir).title, readUsage(first.item_dir).type, readUsage(first.item_dir).status], ['Renamed', 'bug', 'adhoc']);

  // another session with the same title gets its own folder; a non-Latin title keeps its letters
  f.write('s2');
  f.write('s3');
  const second = f.adhoc(['--title', 'Renamed', '--session', 's2']);
  const third = f.adhoc(['--title', 'Новый отчёт, Café!', '--session', 's3']);
  assert.notStrictEqual(second.item_dir, first.item_dir);
  assert.match(third.item_dir, /adhoc-\d{8}-новый-отчёт-cafe$/);
  assert.ok(!fs.existsSync(path.join(second.item_dir, 'estimate.json')));
  assert.strictEqual(readUsage(second.item_dir).type, 'adhoc');

  // run the dashboard's client script against a minimal DOM: badge per type, estimate row, nothing counted as merged
  const dash = fs.readFileSync(path.join(f.root, 'usage-dashboard.html'), 'utf8');
  const els = {};
  const el = (id) => (els[id] = els[id] || { value: '', innerHTML: '', textContent: id === 'data' ? dash.split('<script type="application/json" id="data">')[1].split('</script>')[0] : '', appendChild() {} });
  require('vm').runInNewContext(dash.split('<script>').pop().split('</script>')[0], {
    document: { getElementById: el, createElement: () => ({}), querySelectorAll: () => [] },
  });
  assert.match(els.items.innerHTML, /<span class="chip">bug<\/span>/);
  assert.match(els.items.innerHTML, /<span class="chip">adhoc<\/span>/);
  assert.match(els.cards.innerHTML, /3<\/b>items \(0 merged\)/);
  assert.match(els.est.innerHTML, /Renamed<\/td><td>M<\/td>/);
});

test('dw-usage adhoc: invalid input and sessions that count elsewhere fail without writing anything', () => {
  const f = adhocFixture([]);
  f.write('s-free');
  f.write('s-item', undefined, undefined, 0, { gitBranch: 'feature/42-login' });
  f.write('s-claimed');
  fs.mkdirSync(path.join(f.root, '7-thing'), { recursive: true });
  fs.writeFileSync(path.join(f.root, '7-thing', 'usage.json'), JSON.stringify({ item_id: '7', scope: { sessions: ['s-claimed'] } }));
  const bad = [
    [['--session', 's-free'], /needs --title/],
    [['--title', 'x', '--session', 's-free', '--size', 'XXL'], /--size must be/],
    [['--title', 'x', '--session', 's-free', '--size'], /--size must be/],
    [['--title', 'x', '--session', 's-free', '--type', 'chore'], /--type must be/],
    [['--title', 'x', '--session', 's-free', '--type'], /--type must be/],
    [['--title', 'x', '--session', 'missing'], /no transcript usage found/],
    [['--title', 'x', '--session', 's-item'], /session s-item already counts for item 42/],
    [['--title', 'x', '--session', 's-free,s-item'], /session s-item already counts for item 42/],
    [['--title', 'x', '--session'], /--session needs/],
    [['--title', 'x', '--session', ''], /--session needs/],
    [['--title', 'x', '--session', 's-free', '--type', ''], /--type must be/],
    [['--title', 'x', '--session', 's-free', '--size', ''], /--size must be/],
    [['--title', 'x', '--session', 's-claimed'], /already claimed by 7/],
  ];
  for (const [args, message] of bad) {
    const r = f.cli(['adhoc', '--root', f.root, ...args]);
    assert.notStrictEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, message);
  }
  assert.deepStrictEqual(f.folders(), []);
  const noRoot = f.cli(['adhoc', '--title', 'x', '--session', 's-free', '--root', '']);
  assert.notStrictEqual(noRoot.status, 0);
  assert.match(noRoot.stderr, /no --root given/);
});

test('dw-usage adhoc: a session with calls both in the main checkout and in an item worktree stays with the item', () => {
  const f = adhocFixture([]);
  const call = (n, cwd) =>
    JSON.stringify({ type: 'assistant', timestamp: `2026-11-04T10:0${n}:00Z`, cwd, gitBranch: 'main', requestId: 'r' + n, message: { id: 'm' + n, model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 1000 } } });
  const wt = '/repos/app-worktrees/42-login';
  const dir = path.join(f.projects, 'app');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mixed.jsonl'), [call(1, f.cwd), call(2, f.cwd), call(3, wt), call(4, wt), call(5, wt)].join('\n') + '\n');
  const item = path.join(f.root, '42-login');
  fs.mkdirSync(item, { recursive: true });
  const collectItem = () => assert.strictEqual(f.cli(['item', '--id', '42', '--root', f.root]).status, 0);
  collectItem();
  const r = f.cli(['adhoc', '--root', f.root, '--title', 'After the item', '--session', 'mixed']);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /session mixed already counts for item 42/);
  assert.deepStrictEqual(f.folders(), []);
  collectItem();
  assert.strictEqual(readUsage(item).total.calls, 5);
});

test('dw-usage: usage-config.yaml and usage-config.local.yaml layer over the JSON settings; a broken file is ignored', () => {
  const usage = require(USAGE_CLI);
  const dir = fs.mkdtempSync(path.join(tmp, 'usage-yaml-'));
  const plugin = path.join(dir, 'plugin');
  const root = path.join(dir, 'root');
  fs.mkdirSync(plugin);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(plugin, 'usage-config.json'), JSON.stringify({ active_gap_min: 15, thresholds: { user_prompts: { max: 15, label: 'Prompts' } } }));
  fs.writeFileSync(path.join(plugin, 'usage-config.yaml'), 'active_gap_min: 20\nstages:\n  ceremony: [dw:usage]\n');
  assert.strictEqual(usage.loadConfig(null, plugin).active_gap_min, 20);
  assert.strictEqual(usage.loadConfig(null, plugin)._stageOf('main:dw:usage'), 'ceremony');
  fs.writeFileSync(path.join(root, 'usage-config.local.json'), JSON.stringify({ active_gap_min: 25, context_heavy_tokens: 1000 }));
  fs.writeFileSync(path.join(root, 'usage-config.local.yaml'), '# mine\nactive_gap_min: 30\nthresholds:\n  user_prompts:\n    max: 40\n');
  const cfg = usage.loadConfig(root, plugin);
  assert.deepStrictEqual([cfg.active_gap_min, cfg.context_heavy_tokens], [30, 1000]);
  assert.deepStrictEqual(cfg.thresholds.user_prompts, { max: 40, label: 'Prompts' });
  fs.writeFileSync(path.join(root, 'usage-config.local.yaml'), 'thresholds:\n  user_prompts: bad\n');
  assert.deepStrictEqual(usage.loadConfig(root, plugin).thresholds.user_prompts, { max: 15, label: 'Prompts' }, 'a rule that is not a mapping is ignored');
  fs.writeFileSync(path.join(root, 'usage-config.local.yaml'), 'a: "unterminated\n');
  const r = spawnSync('node', ['-e', `process.stdout.write(String(require(${JSON.stringify(USAGE_CLI)}).loadConfig(${JSON.stringify(root)}).active_gap_min))`], { encoding: 'utf8' });
  assert.strictEqual(r.stdout, '25');
  assert.match(r.stderr, /ignored .*usage-config\.local\.yaml/);
});

// ---------- short descriptions, review budget, PR Proof, and release manifests ----------
test('0.2.0+: short descriptions, review budget, PR Proof/secrets check, and release versions', () => {
  const skillDirs = fs.readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory());
  const skillFiles = skillDirs.map((d) => path.join(ROOT, 'skills', d.name, 'SKILL.md'));
  const agentFiles = fs.readdirSync(path.join(ROOT, 'agents')).filter((f) => f.endsWith('.md')).map((f) => path.join(ROOT, 'agents', f));
  const allFiles = [...skillFiles, ...agentFiles];
  assert.strictEqual(allFiles.length, 27); // 0.3.0: + ado-conventions; 0.4.0: + security-reviewer, security-review

  let totalBytes = 0;
  let allDescs = '';
  for (const f of allFiles) {
    const content = fs.readFileSync(f, 'utf8');
    const m = content.match(/^description:.*$/m);
    assert.ok(m, `missing description in ${f}`);
    totalBytes += Buffer.byteLength(m[0] + '\n', 'utf8');
    allDescs += m[0] + '\n';
  }
  assert.ok(totalBytes < 5500, `descriptions too long: ${totalBytes} bytes`);
  for (const trigger of ['investigate', 'sweep PR', 'address review comments', 'fix failing checks', 'start', 'work on']) {
    assert.ok(allDescs.includes(trigger), `missing routing trigger: ${trigger}`);
  }

  const codeReviewStep = fs.readFileSync(path.join(ROOT, 'steps', 'code-review.md'), 'utf8');
  const reviewer = fs.readFileSync(path.join(ROOT, 'agents', 'code-reviewer.md'), 'utf8');
  for (const [name, text] of [['code-review.md', codeReviewStep], ['code-reviewer.md', reviewer]]) {
    for (const token of ['verdict:', 'base_sha', 'fix_files', 'runs/review-ledger.md']) {
      assert.ok(text.includes(token), `${name} missing ${token}`);
    }
  }
  const secStep = fs.readFileSync(path.join(ROOT, 'steps', 'security-review.md'), 'utf8');
  const secAgent = fs.readFileSync(path.join(ROOT, 'agents', 'security-reviewer.md'), 'utf8');
  for (const [name, text] of [['security-review.md', secStep], ['security-reviewer.md', secAgent]]) {
    for (const token of ['verdict:', 'base_sha', 'fix_files', 'runs/security-ledger.md']) {
      assert.ok(text.includes(token), `${name} missing ${token}`);
    }
  }
  assert.ok(!/Security\|/.test(reviewer) && reviewer.includes('[Bugs|Compliance]'), 'code-reviewer owns Bugs and Compliance only');
  for (const w of ['deliver', 'task-implement', 'bug-fix']) {
    const steps = require('../lib/workflows').loadWorkflows(ROOT)[w].frontmatter.steps.map((s) => s.step);
    assert.strictEqual(steps[steps.indexOf('code-review') + 1], 'security-review', `${w}: security-review right after code-review`);
    const entry = require('../lib/workflows').loadWorkflows(ROOT)[w].frontmatter.steps.find((s) => s.step === 'security-review');
    assert.strictEqual(entry.when, 'security_review != off');
    assert.deepStrictEqual(entry.loop, { on: 'FIX_NEEDED', run: ['implement', 'verify'], then: 'security-review', max: 1, on_exceed: 'escalate' });
  }

  const prStep = fs.readFileSync(path.join(ROOT, 'steps', 'pr.md'), 'utf8');
  const prBody = fs.readFileSync(path.join(ROOT, 'templates', 'git', 'pr-body.md'), 'utf8');
  const planTmpl = fs.readFileSync(path.join(ROOT, 'templates', 'item', 'plan.md'), 'utf8');
  assert.ok(prStep.includes('Proof:'));
  assert.ok(!prStep.includes('`Tests:`'));
  assert.match(prStep, /Gate 3\..*secrets/i);
  assert.ok(prBody.includes('**Proof:**'));
  assert.ok(!prBody.includes('**Tests:**'));
  assert.ok(planTmpl.includes('Manual check'));

  const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const pluginVer = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const marketVer = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins[0].version;
  assert.strictEqual(pkgVer, pluginVer);
  assert.strictEqual(pkgVer, marketVer);
  assert.notStrictEqual(pkgVer, '0.1.0');
  assert.match(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), new RegExp(`^## ${pkgVer.replace(/\./g, '\\.')}\\b`, 'm'));
});

// ---------- trackers: github | ado | local ----------

test('tracker: ids accept #42 and AB#42; refs follow the item tracker, then the tracker option', () => {
  const c = require('../lib/common');
  assert.strictEqual(c.normId('AB#12345'), '12345');
  assert.strictEqual(c.normId('ab#7'), '7');
  assert.strictEqual(c.normId('#42'), '42');
  assert.strictEqual(c.normId('AB#local-3'), '');
  assert.strictEqual(c.itemRef({ item_id: '42', tracker: 'github' }), '#42');
  assert.strictEqual(c.itemRef({ item_id: '42', tracker: 'ado' }), 'AB#42');
  assert.strictEqual(c.itemRef({ item_id: 'local-3', tracker: 'local' }), 'local-3');
  const saved = process.env.CLAUDE_PLUGIN_OPTION_TRACKER;
  try {
    delete process.env.CLAUDE_PLUGIN_OPTION_TRACKER;
    assert.strictEqual(c.itemRef({ item_id: '42' }), '#42');
    process.env.CLAUDE_PLUGIN_OPTION_TRACKER = 'ado';
    assert.strictEqual(c.itemRef({ item_id: '42' }), 'AB#42');
    assert.strictEqual(c.defaultTracker(), 'ado');
    process.env.CLAUDE_PLUGIN_OPTION_TRACKER = 'jira';
    assert.strictEqual(c.defaultTracker(), 'github');
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_PLUGIN_OPTION_TRACKER;
    else process.env.CLAUDE_PLUGIN_OPTION_TRACKER = saved;
  }
});

test('tracker: init takes the tracker option for numeric ids, and legacy {ado_id} state reads as an ADO item', () => {
  const repo = path.join(tmp, 'boards');
  const res = path.join(tmp, 'boards-research');
  fs.mkdirSync(repo, { recursive: true });
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, 'config', 'user.email', 'dev@example.com');
  g(repo, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  g(repo, 'switch', '-q', '-c', 'feature/12345-retry');
  const dir = path.join(res, '12345-retry');
  fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, CLAUDE_PLUGIN_OPTION_TRACKER: 'ado' };
  const out = JSON.parse(
    execFileSync('node', [STATE, 'init', '--id', 'AB#12345', '--type', 'task', '--item-dir', dir, '--source-url', 'https://dev.azure.com/o/p/_workitems/edit/12345'], { cwd: repo, encoding: 'utf8', env })
  );
  assert.strictEqual(out.item_id, '12345');
  assert.strictEqual(out.tracker, 'ado');
  assert.strictEqual(out.source_url, 'https://dev.azure.com/o/p/_workitems/edit/12345');
  // an explicit --tracker wins over the option
  const bad = spawnSync('node', [STATE, 'init', '--id', 'local-1', '--tracker', 'ado', '--item-dir', dir], { cwd: repo, encoding: 'utf8', env });
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /ADO item needs the work item id/);
  const other = spawnSync('node', [STATE, 'init', '--id', '99', '--item-dir', dir], { cwd: repo, encoding: 'utf8', env });
  assert.match(other.stderr, /already bound to AB#12345/);
  assert.match(other.stderr, /for AB#99/);
  // explicit --tracker github is preserved in the conflict error too
  const otherGh = spawnSync('node', [STATE, 'init', '--id', '99', '--tracker', 'github', '--item-dir', dir], { cwd: repo, encoding: 'utf8', env });
  assert.match(otherGh.stderr, /for #99\b/);

  // item-path strips leading AB#<id> from title; archive accepts AB#<id>
  const abPath = JSON.parse(
    execFileSync('node', [STATE, 'item-path', '--id', 'AB#54321', '--title', 'AB#54321: Fix retry', '--root', res], { cwd: repo, encoding: 'utf8', env })
  );
  assert.ok(abPath.item_dir.endsWith('/54321-fix-retry'), abPath.item_dir);
  const abArch = JSON.parse(execFileSync('node', [STATE, 'archive', '--id', 'AB#54321', '--root', res], { cwd: repo, encoding: 'utf8', env }));
  assert.ok(abArch.archived.endsWith('/archive/54321-fix-retry'), abArch.archived);

  // legacy state written by the ADO-only dw: {ado_id} without item_id/tracker; works with status, find, bind-repo and clear
  const stateFile = path.join(repo, '.git', 'dw', 'item.json');
  const legacy = { ado_id: '777', type: 'bug', item_dir: c_norm(dir), worktree: c_norm(repo), branch: 'feature/12345-retry', repo: 'boards' };
  fs.writeFileSync(stateFile, JSON.stringify(legacy));
  const st = JSON.parse(execFileSync('node', [STATE, 'status'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(st.item_id, '777');
  assert.strictEqual(st.tracker, 'ado');
  const found = JSON.parse(execFileSync('node', [STATE, 'find', '--id', 'AB#777'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].item_id, '777');
  const ss = spawnSync('node', [HOOK('session-start.js')], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: repo, source: 'startup' }),
    encoding: 'utf8',
  });
  assert.match(JSON.parse(ss.stdout).hookSpecificOutput.additionalContext, /bug AB#777\b/);

  // bind-repo and clear work on legacy {ado_id} state
  const repo2 = path.join(tmp, 'boards.web');
  fs.mkdirSync(repo2, { recursive: true });
  g(repo2, 'init', '-q', '-b', 'main');
  g(repo2, 'config', 'user.email', 'dev@example.com');
  g(repo2, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(repo2, 'b.txt'), 'b\n');
  g(repo2, 'add', '.');
  g(repo2, 'commit', '-q', '-m', 'init');
  g(repo2, 'switch', '-q', '-c', 'feature/777-web');
  const br = JSON.parse(execFileSync('node', [STATE, 'bind-repo', repo2], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(br.item_id, '777');
  assert.strictEqual(br.tracker, 'ado');
  const cl = JSON.parse(execFileSync('node', [STATE, 'clear'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(cl.cleared, true);
  assert.strictEqual(cl.unbound.length, 1);

  // explicit --tracker github wins over CLAUDE_PLUGIN_OPTION_TRACKER=ado and --issue-url maps to source_url
  const ghDir = path.join(res, '42-gh-override');
  fs.mkdirSync(ghDir, { recursive: true });
  const ghOut = JSON.parse(
    execFileSync('node', [STATE, 'init', '--id', '42', '--tracker', 'github', '--issue-url', 'https://github.com/o/r/issues/42', '--item-dir', ghDir], {
      cwd: repo,
      encoding: 'utf8',
      env,
    })
  );
  assert.strictEqual(ghOut.tracker, 'github');
  assert.strictEqual(ghOut.source_url, 'https://github.com/o/r/issues/42');
  fs.rmSync(path.join(repo, '.git', 'dw'), { recursive: true, force: true });
});

test('tracker: dw-usage accepts AB#<id>, formats labels from spec.md / plan.md over global option, falls back cleanly, and puts dw:ado-conventions in ceremony', () => {
  const usageCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'usage-config.json'), 'utf8'));
  assert.ok(usageCfg.stages.ceremony.includes('dw:ado-conventions'), 'dw:ado-conventions missing from stages.ceremony');

  const u = fs.mkdtempSync(path.join(tmp, 'usage-tracker-'));
  const projects = path.join(u, 'projects');
  const root = path.join(u, 'app-research');
  const projDir = path.join(projects, 'app');
  fs.mkdirSync(projDir, { recursive: true });

  const adoDir = path.join(root, '4711-retry-timeout');
  const ghDir = path.join(root, '42-dark-mode');
  const fallbackDir = path.join(root, '99-no-frontmatter');
  const legacyDir = path.join(root, '77-legacy-usage');
  for (const d of [adoDir, ghDir, fallbackDir, legacyDir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(adoDir, 'spec.md'), '---\nitem_id: 4711\ntracker: ado\nstatus: draft\n---\n# Spec\n');
  fs.writeFileSync(path.join(ghDir, 'plan.md'), '---\nitem_id: 42\ntracker: github\nphase: done\n---\n# Plan\n');
  // Legacy usage.json without tracker field preserves its existing label in report
  fs.writeFileSync(
    path.join(legacyDir, 'usage.json'),
    JSON.stringify({ item_id: '77', label: '#77', title: 'legacy usage', status: 'in_progress', total: { usd: 0.1, calls: 1, input: 10, output: 10, cache_read: 0, cache_write: 0 }, by_phase: {}, by_model: {}, context: { peak: 0, avg: 0, heavy_calls: 0, heavy_usd: 0, compactions: { auto: 0, manual: 0 } } })
  );

  const entry = (id, slug, req) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-12-01T12:00:00Z',
      cwd: `/repos/app-worktrees/${id}-${slug}`,
      requestId: req,
      message: {
        id: 'm-' + req,
        model: 'claude-sonnet-5-5',
        usage: { input_tokens: 100, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }) + '\n';
  fs.writeFileSync(path.join(projDir, 's4711.jsonl'), entry('4711', 'retry-timeout', 'r1'));
  fs.writeFileSync(path.join(projDir, 's42.jsonl'), entry('42', 'dark-mode', 'r2'));
  fs.writeFileSync(path.join(projDir, 's99.jsonl'), entry('99', 'no-frontmatter', 'r3'));

  const USAGE = path.join(ROOT, 'scripts', 'dw-usage.js');
  // Run with global tracker=github: AB#4711 input is accepted and labeled AB#4711 from spec.md
  execFileSync('node', [USAGE, 'item', '--id', 'AB#4711', '--root', root, '--projects-dir', projects], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_OPTION_TRACKER: 'github' },
  });
  const adoUsage = JSON.parse(fs.readFileSync(path.join(adoDir, 'usage.json'), 'utf8'));
  assert.strictEqual(adoUsage.item_id, '4711');
  assert.strictEqual(adoUsage.tracker, 'ado');
  assert.strictEqual(adoUsage.label, 'AB#4711');
  assert.match(fs.readFileSync(path.join(adoDir, 'usage.md'), 'utf8'), /# Usage AB#4711\b/);

  // Fallback when no spec.md/plan.md tracker exists: follows CLAUDE_PLUGIN_OPTION_TRACKER=ado
  execFileSync('node', [USAGE, 'item', '--id', '99', '--root', root, '--projects-dir', projects], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_OPTION_TRACKER: 'ado' },
  });
  const fbUsage = JSON.parse(fs.readFileSync(path.join(fallbackDir, 'usage.json'), 'utf8'));
  assert.strictEqual(fbUsage.label, 'AB#99');

  // Run with global tracker=ado: #42 is labeled #42 from plan.md, legacy #77 keeps its label, and dashboard preserves all
  execFileSync('node', [USAGE, 'refresh', '--id', '#42', '--root', root, '--projects-dir', projects], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PLUGIN_OPTION_TRACKER: 'ado' },
  });
  const ghUsage = JSON.parse(fs.readFileSync(path.join(ghDir, 'usage.json'), 'utf8'));
  assert.strictEqual(ghUsage.item_id, '42');
  assert.strictEqual(ghUsage.tracker, 'github');
  assert.strictEqual(ghUsage.label, '#42');
  const dash = fs.readFileSync(path.join(root, 'usage-dashboard.html'), 'utf8');
  assert.match(dash, /AB#4711/);
  assert.match(dash, /AB#99/);
  assert.match(dash, /#42/);
  assert.match(dash, /#77/);
});

test('workflows: dw-state init --workflow, workflows, next-step, and legacy plan.md fallback', () => {
  // 1. dw-state.js workflows returns the 6 registered workflows + routing metadata
  const catalog = JSON.parse(execFileSync('node', [STATE, 'workflows'], { cwd: wt, encoding: 'utf8' }));
  assert.deepStrictEqual(
    Object.keys(catalog).sort(),
    ['bug-fix', 'bug-investigate', 'deliver', 'feature-plan', 'pbi-refine', 'task-implement']
  );
  assert.ok(catalog['feature-plan'].ado_types.includes('Feature'));
  assert.ok(catalog['feature-plan'].github_labels.includes('epic'));
  assert.ok(catalog['pbi-refine'].ado_types.includes('Product Backlog Item'));
  assert.ok(catalog['task-implement'].ado_types.includes('Task'));
  assert.ok(catalog['bug-investigate'].ado_types.includes('Bug'));
  assert.ok(catalog['bug-investigate'].github_labels.includes('bug'));

  // 2. init --workflow stores workflow in item.json, validates invalid names, and exposes in status/find
  const wfDir = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'wf-state-')));
  const repo = path.join(wfDir, 'svc');
  fs.mkdirSync(repo, { recursive: true });
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, 'config', 'user.email', 'dev@example.com');
  g(repo, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(repo, 'index.js'), 'module.exports = 1;\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  g(repo, 'checkout', '-q', '-b', 'feature/501-wf-test');
  const wfItemDir = path.join(wfDir, 'svc-research', '501-wf-test');
  fs.mkdirSync(wfItemDir, { recursive: true });

  // Invalid workflow is rejected
  const bad = spawnSync('node', [STATE, 'init', '--id', '501', '--type', 'task', '--workflow', 'nonexistent', '--item-dir', wfItemDir], {
    cwd: repo,
    encoding: 'utf8',
  });
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /--workflow must be one of/);

  // Explicit --workflow task-implement is stored and surfaced by status and find
  const initOut = JSON.parse(
    execFileSync('node', [STATE, 'init', '--id', '501', '--type', 'task', '--workflow', 'task-implement', '--item-dir', wfItemDir], {
      cwd: repo,
      encoding: 'utf8',
    })
  );
  assert.strictEqual(initOut.workflow, 'task-implement');

  const statusOut = JSON.parse(execFileSync('node', [STATE, 'status'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(statusOut.workflow, 'task-implement');

  const findOut = JSON.parse(execFileSync('node', [STATE, 'find', '--id', '501'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(findOut.length, 1);
  assert.strictEqual(findOut[0].workflow, 'task-implement');

  // 3. next-step before plan.md exists -> current is plan
  const beforePlan = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(beforePlan.workflow, 'task-implement');
  assert.strictEqual(beforePlan.current.step, 'plan');
  assert.strictEqual(beforePlan.current.file, 'steps/plan.md');
  assert.strictEqual(beforePlan.next.step, 'estimate');

  // 4. next-step with multi-repo approved plan -> bind-repos then estimate (reset_after: true)
  const planPath = path.join(wfItemDir, 'plan.md');
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: approved\ntest_mode: test-first\nrepos: [api, web]\n---\n# Plan\n'
  );
  const multiApproved = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(multiApproved.current.step, 'bind-repos');
  assert.strictEqual(multiApproved.current.file, 'steps/bind-repos.md');
  assert.strictEqual(multiApproved.next.step, 'estimate');
  assert.strictEqual(multiApproved.next.reset_after, true);

  // 4b. After bind-repo, next-step skips bind-repos and moves to estimate from BOTH primary and bound checkouts
  const webRepo = path.join(wfDir, 'svc.web');
  fs.mkdirSync(webRepo, { recursive: true });
  g(webRepo, 'init', '-q', '-b', 'main');
  g(webRepo, 'config', 'user.email', 'dev@example.com');
  g(webRepo, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(webRepo, 'app.js'), 'export default 1;\n');
  g(webRepo, 'add', '.');
  g(webRepo, 'commit', '-q', '-m', 'init');
  g(webRepo, 'checkout', '-q', '-b', 'feature/501-wf-test');
  const bindOut = JSON.parse(execFileSync('node', [STATE, 'bind-repo', webRepo], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(bindOut.workflow, 'task-implement');
  for (const dir of [repo, webRepo]) {
    const afterBind = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: dir, encoding: 'utf8' }));
    assert.strictEqual(afterBind.workflow, 'task-implement');
    assert.strictEqual(afterBind.current.step, 'estimate');
    assert.strictEqual(afterBind.current.reset_after, true);
    assert.strictEqual(afterBind.next.step, 'red-tests');
  }

  // 5. next-step with single repo approved plan and estimate.json present -> red-tests (test-first) vs implement (code-first)
  fs.writeFileSync(path.join(wfItemDir, 'estimate.json'), '{"size":"S"}\n');
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: approved\ntest_mode: test-first\nrepos: [api]\n---\n# Plan\n'
  );
  const tfApproved = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(tfApproved.current.step, 'red-tests');
  assert.strictEqual(tfApproved.next.step, 'implement');

  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: approved\ntest_mode: code-first\nrepos: [api]\n---\n# Plan\n'
  );
  const cfApproved = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(cfApproved.current.step, 'implement');
  assert.strictEqual(cfApproved.next.step, 'simplify');

  // 6. next-step at phase: simplify in code-first -> next is code-first-tests; at phase: tests -> current is code-first-tests, next is verify
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: simplify\ntest_mode: code-first\nrepos: [api]\n---\n# Plan\n'
  );
  const cfSimplify = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(cfSimplify.current.step, 'simplify');
  assert.strictEqual(cfSimplify.next.step, 'code-first-tests');

  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: tests\ntest_mode: code-first\nrepos: [api]\n---\n# Plan\n'
  );
  const cfTests = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(cfTests.current.step, 'code-first-tests');
  assert.strictEqual(cfTests.next.step, 'verify');

  // 7. next-step exposes loop metadata on verify/code-review and reset_after on commit
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: bug-fix\nphase: verify\ntest_mode: test-first\nrepos: [api]\n---\n# Plan\n'
  );
  const atVerify = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(atVerify.workflow, 'bug-fix');
  assert.strictEqual(atVerify.current.step, 'verify');
  assert.deepStrictEqual(atVerify.current.loop, { on: 'FAIL', run: ['implement'], then: 'verify', max: 2 });
  assert.strictEqual(atVerify.next.step, 'code-review');
  assert.deepStrictEqual(atVerify.next.loop, { on: 'FIX_NEEDED', run: ['implement', 'verify'], then: 'code-review', max: 1 });

  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: bug-fix\nphase: commit\ntest_mode: test-first\nrepos: [api]\n---\n# Plan\n'
  );
  const atCommit = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(atCommit.current.step, 'commit');
  assert.strictEqual(atCommit.current.reset_after, true);
  assert.strictEqual(atCommit.next.step, 'pr');

  // 8. Legacy plan.md + legacy item.json (no workflow field anywhere) falls back to 'deliver'
  const itemJsonPath = path.join(repo, '.git', 'dw', 'item.json');
  const legacyItem = JSON.parse(fs.readFileSync(itemJsonPath, 'utf8'));
  delete legacyItem.workflow;
  fs.writeFileSync(itemJsonPath, JSON.stringify(legacyItem, null, 2));
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nphase: implement\ntest_mode: test-first\nrepos: [api]\n---\n# Plan\n'
  );
  const legacyStatus = JSON.parse(execFileSync('node', [STATE, 'status'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(legacyStatus.workflow, 'deliver');
  const legacyNext = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(legacyNext.workflow, 'deliver');
  assert.strictEqual(legacyNext.current.step, 'implement');
  assert.strictEqual(legacyNext.next.step, 'simplify');

  // 8b. Non-strict YAML in plan.md still falls back to c.planPhase so next-step agrees with status
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\nphase: implement\n\tbad_tab: true\n---\n# Plan\n'
  );
  const tabStatus = JSON.parse(execFileSync('node', [STATE, 'status'], { cwd: repo, encoding: 'utf8' }));
  const tabNext = JSON.parse(execFileSync('node', [STATE, 'next-step'], { cwd: repo, encoding: 'utf8' }));
  assert.strictEqual(tabStatus.phase, 'implement');
  assert.strictEqual(tabNext.phase, 'implement');
  assert.strictEqual(tabNext.current.step, 'implement');

  // 9. guard-edit pre-approval deny message does not claim /dw:grill is always mandatory
  fs.writeFileSync(
    planPath,
    '---\nitem_id: 501\ntracker: github\ntype: task\nworkflow: task-implement\nphase: plan\n---\n# Plan\n'
  );
  const guardRes = run('guard-edit.js', edit(repo, path.join(repo, 'index.js')));
  assert.strictEqual(guardRes.decision, 'deny');
  assert.match(guardRes.reason, /Approve the plan in plan mode first so the workflow moves the phase to approved/);
  assert.doesNotMatch(guardRes.reason, /Finish \/dw:grill/);
});

function c_norm(p) {
  return require('../lib/common').norm(p);
}

// ---------- YAML configuration layers ----------
function configFixture() {
  const mr = fs.realpathSync.native(fs.mkdtempSync(path.join(tmp, 'cfg-')));
  const repo = path.join(mr, 'cfg');
  fs.mkdirSync(repo, { recursive: true });
  g(repo, 'init', '-q', '-b', 'main');
  g(repo, 'config', 'user.email', 'dev@example.com');
  g(repo, 'config', 'user.name', 'Dev');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'x\n');
  g(repo, 'add', '.');
  g(repo, 'commit', '-q', '-m', 'init');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  return {
    mr,
    repo,
    repoCfg: (ext, text) => write(path.join(repo, '.claude', 'dw.' + ext), text),
    overrideCfg: (ext, text) => write(path.join(mr, 'cfg-research', 'dw-repos.' + ext), text),
    homeCfg: (text) => write(path.join(mr, 'home', '.claude', 'dw.yaml'), text),
    profile: (env = {}) => {
      const home = path.join(mr, 'home');
      const r = spawnSync('node', [STATE, 'profile'], { cwd: repo, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, ...env } });
      assert.strictEqual(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    },
  };
}

test('config: .claude/dw.yaml > .json > dw-repos.yaml > ~/.claude/dw.yaml > plugin options > fallback; blocks merge, test rules add up', () => {
  const f = configFixture();
  const env = { CLAUDE_PLUGIN_OPTION_TRACKER: 'github', CLAUDE_PLUGIN_OPTION_ADO_ORG: 'env-org', CLAUDE_PLUGIN_OPTION_ADO_PROJECT: 'EnvProject', CLAUDE_PLUGIN_OPTION_TYPE_LABELS: 'bug=defect|crash' };

  const bare = f.profile();
  assert.strictEqual(bare.has_repo_profile, false);
  assert.strictEqual(bare.tracker, 'github');
  assert.deepStrictEqual(bare.ado.type_map.epic, ['Feature', 'Epic']);
  assert.deepStrictEqual(bare.github.type_labels.feature, ['enhancement', 'feature']);
  assert.deepStrictEqual(bare.workflow_defaults, { isolation: 'ask', free_text_tracking: 'ask', grill_on_child_tasks: 'skip', default_test_mode: 'ask', security_review: 'always', auto_archive: 'ask', prompt_setup_repo: true });

  const opts = f.profile(env);
  assert.strictEqual(opts.ado.org, 'env-org');
  assert.deepStrictEqual(opts.github.type_labels.bug, ['defect', 'crash']);
  assert.deepStrictEqual(opts.github.type_labels.epic, ['epic'], 'the fallback map fills the other types');

  f.homeCfg('tracker: ado\nado:\n  org: home-org\n  team: HomeTeam\n  wiki:\n    identifier: Home.wiki\n    root_path: /Home\nworkflow_defaults:\n  isolation: branch\n  auto_archive: false\n  prompt_setup_repo: false\nbuild_cmd: make home\nlint_cmd: make lint-home\nformat_cmd: make fmt-home\ntest_cmd: make test-home\ntest_globs: [home/**]\ncopy_untracked: [.env.home]\n');
  const home = f.profile(env);
  assert.strictEqual(home.tracker, 'ado', 'a file beats the plugin option');
  assert.strictEqual(home.ado.org, 'home-org');
  assert.strictEqual(home.ado.project, 'EnvProject', 'the option fills what files leave out');
  assert.strictEqual(home.has_repo_profile, false, 'a home file is not a repo profile');

  f.repoCfg('json', JSON.stringify({ build_cmd: 'make json', test_globs: ['json/**'], ado: { project: 'JsonProject' } }));
  f.overrideCfg('json', JSON.stringify({ cfg: { build_cmd: 'make repos-json', lint_cmd: 'make lint-repos-json', format_cmd: 'make fmt-repos-json', test_globs: ['repos-json/**'] } }));
  f.overrideCfg('yaml', 'cfg:\n  build_cmd: make repos\n  lint_cmd: make lint-repos\n  ado:\n    org: repos-org\n    area_path: Repos\\Area\n  workflow_defaults:\n    isolation: worktree\n  test_globs: [repos/**]\n  test_command_pattern: \'\\breposcheck\\b\'\nother:\n  build_cmd: not mine\n');
  const mid = f.profile(env);
  assert.strictEqual(mid.build_cmd, 'make json', '.claude/dw.json still beats dw-repos.yaml');
  assert.strictEqual(mid.lint_cmd, 'make lint-repos', 'dw-repos.yaml beats dw-repos.json and the home file');
  assert.strictEqual(mid.format_cmd, 'make fmt-repos-json');
  assert.strictEqual(mid.test_cmd, 'make test-home');

  f.repoCfg('yml', 'build_cmd: make yml\nbase_branch: from-yml\n');
  f.repoCfg('yaml', 'build_cmd: make yaml\nbase_branch:\nado:\n  area_path: MyProject\\Backend\n  parent_id: 12345\n  type_map:\n    task: [Chore]\n  wiki:\n    root_path: /Specs\ngithub:\n  repo: github.com/acme/cfg\n  default_labels: [good first issue]\nworkflow_defaults:\n  default_test_mode: test-first\ntest_globs: [yaml/**]\ntest_command_pattern: \'\\byamlcheck\\b\'\n');
  const p = f.profile(env);
  assert.deepStrictEqual(p.warnings, []);
  assert.strictEqual(p.has_repo_profile, true);
  assert.strictEqual(p.build_cmd, 'make yaml');
  assert.strictEqual(p.base, 'from-yml', 'an empty value does not hide a lower layer');
  assert.deepStrictEqual(p.profile_source, ['.claude/dw.yaml', '.claude/dw.yml', '.claude/dw.json', 'dw-repos.yaml', 'dw-repos.json', '~/.claude/dw.yaml']);
  assert.deepStrictEqual(
    { org: p.ado.org, project: p.ado.project, team: p.ado.team, area: p.ado.area_path, parent: p.ado.parent_id },
    { org: 'repos-org', project: 'JsonProject', team: 'HomeTeam', area: 'MyProject\\Backend', parent: 12345 }
  );
  assert.deepStrictEqual(p.ado.wiki, { identifier: 'Home.wiki', root_path: '/Specs' });
  assert.deepStrictEqual(p.ado.type_map.task, ['Chore']);
  assert.deepStrictEqual(p.ado.type_map.bug, ['Bug']);
  assert.strictEqual(p.gh_repo, 'github.com/acme/cfg', 'github.repo sets gh_repo');
  assert.strictEqual(p.github.repo, 'github.com/acme/cfg');
  assert.deepStrictEqual(p.github.default_labels, ['good first issue']);
  assert.strictEqual(p.workflow_defaults.isolation, 'worktree');
  assert.strictEqual(p.workflow_defaults.default_test_mode, 'test-first');
  assert.strictEqual(p.workflow_defaults.auto_archive, false);
  assert.strictEqual(p.workflow_defaults.prompt_setup_repo, false);
  for (const glob of ['yaml/**', 'json/**', 'repos/**', 'repos-json/**', 'home/**', '**/tests/**']) assert.ok(p.test_globs.includes(glob), glob);
  const re = new RegExp(p.test_command_pattern, 'i');
  for (const cmd of ['yamlcheck', 'reposcheck', 'pytest']) assert.ok(re.test(cmd), cmd);
  assert.deepStrictEqual(p.copy_untracked, ['.env.home']);
});

test('config: malformed YAML and invalid values warn and fall back; hooks never crash', () => {
  const f = configFixture();
  f.repoCfg('yaml', 'tracker: ado\n\tbroken: true\n');
  f.repoCfg('json', JSON.stringify({ build_cmd: 'make json' }));
  f.overrideCfg('yaml', 'cfg: just a string\n');
  const broken = f.profile();
  assert.strictEqual(broken.tracker, 'github');
  assert.strictEqual(broken.build_cmd, 'make json');
  assert.ok(broken.warnings.some((w) => /\.claude\/dw\.yaml: ignored file \(invalid YAML/.test(w)), broken.warnings.join('\n'));
  assert.ok(broken.warnings.some((w) => /dw-repos\.yaml: ignored entry/.test(w)), broken.warnings.join('\n'));

  f.repoCfg('yaml', [
    'tracker: jira',
    'base_branch: {toString: 1}',
    'stacks: [{toString: 1}]',
    'copy_untracked: {toString: 1}',
    'ado:',
    '  org: "x; rm -rf /"',
    '  project: \'$(whoami)\'',
    '  area_path: \'Trailing\\\'',
    '  parent_id: abc',
    '  type_map: nope',
    '  wiki:',
    '    root_path: ../up',
    '  colour: red',
    'github: [a]',
    'workflow_defaults:',
    '  isolation: yolo',
    '  auto_archive: maybe',
    '  prompt_setup_repo: no',
    '  security_review: off',
  ].join('\n'));
  const p = f.profile({ CLAUDE_PLUGIN_OPTION_TRACKER: 'jira' });
  assert.strictEqual(p.tracker, 'github');
  assert.strictEqual(p.ado.org, undefined);
  assert.strictEqual(p.ado.project, undefined);
  assert.strictEqual(p.ado.area_path, undefined);
  assert.strictEqual(p.workflow_defaults.isolation, 'ask');
  assert.strictEqual(p.workflow_defaults.auto_archive, 'ask');
  assert.strictEqual(p.workflow_defaults.prompt_setup_repo, true);
  assert.strictEqual(p.workflow_defaults.security_review, 'off');
  for (const field of ['tracker', 'base_branch', 'stacks', 'ado.org', 'ado.project', 'ado.area_path', 'ado.parent_id', 'ado.type_map', 'ado.wiki.root_path', 'ado.colour', 'github', 'workflow_defaults.isolation', 'workflow_defaults.auto_archive', 'workflow_defaults.prompt_setup_repo']) {
    assert.ok(p.warnings.some((w) => w.includes(`ignored ${field} (`)), field + '\n' + p.warnings.join('\n'));
  }

  f.repoCfg('yaml', 'a: "unterminated\n');
  assert.strictEqual(run('gate-bash.js', bash('pytest -q', 'implementer', f.repo)).decision, 'deny', 'test protection survives a broken file');
});

test('config: an invalid value does not hide a valid one from a lower layer', () => {
  const f = configFixture();
  fs.writeFileSync(path.join(f.repo, 'package.json'), '{}\n');
  f.overrideCfg('yaml', 'cfg:\n  single_command_shell: true\n');
  f.repoCfg('yaml', 'single_command_shell: yes please\nstacks: [Not A Preset]\n');
  const p = f.profile();
  assert.strictEqual(p.single_command_shell, true);
  assert.deepStrictEqual(p.stacks, ['node'], 'preset detection still applies');
  for (const field of ['single_command_shell', 'stacks']) assert.ok(p.warnings.some((w) => w.includes(`ignored ${field} (`)), field);
});

test('config: tracker from a config file drives dw-state init and bind-repo accepts a yaml profile', () => {
  const f = configFixture();
  f.repoCfg('yaml', 'tracker: ado\n');
  const wtree = path.join(f.mr, 'cfg-wt');
  g(f.repo, 'worktree', 'add', '-q', '-b', 'feature/77-x', wtree);
  fs.mkdirSync(path.join(wtree, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(wtree, '.claude', 'dw.yaml'), 'tracker: ado\n');
  const item = path.join(f.mr, 'cfg-research', '77-x');
  fs.mkdirSync(item, { recursive: true });
  const r = spawnSync('node', [STATE, 'init', '--id', '77', '--item-dir', item], { cwd: wtree, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(r.stdout).tracker, 'ado');
  const profiles = require(path.join(ROOT, 'hooks', 'lib', 'profiles.js'));
  assert.strictEqual(profiles.knownRepo(wtree), true);
});

test('hardening: yaml repo profiles are tamper-guarded like the json ones', () => {
  const files = [
    path.join(wt, '.claude', 'dw.yaml'),
    path.join(wt, '.claude', 'dw.yml'),
    path.join(research, 'dw-repos.yaml'),
    path.join(research, 'dw-repos.yml'),
    path.join(fakeHome, '.claude', 'dw.yaml'),
  ];
  for (const file of files) assert.strictEqual(run('guard-edit.js', edit(wt, file)).decision, 'ask', file);
  for (const cmd of ['echo x > .claude/dw.yaml', 'rm .claude/dw.yml', 'echo x >> ~/.claude/dw.yaml', 'sed -i s/a/b/ ../shop-research/dw-repos.yaml', 'cp /tmp/x ../shop-research/dw-repos.yml', `node -e "require('fs').writeFileSync('.claude/dw.yaml','x')"`]) {
    assert.strictEqual(run('gate-bash.js', bash(cmd)).decision, 'ask', cmd);
  }
  assert.strictEqual(run('gate-bash.js', bash('cat .claude/dw.yaml')).decision, 'none');
});
