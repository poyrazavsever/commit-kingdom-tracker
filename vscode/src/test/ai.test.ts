import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { agentOf, AI_EVERY_MS, isIgnored, nextAgentBeat, OwnSaves, OWN_SAVE_MS, Throttle } from '../ai';

test('the AI agents a terminal starts are known by their program', () => {
  assert.equal(agentOf('claude'), 'Claude Code');
  assert.equal(agentOf('claude --continue'), 'Claude Code');
  assert.equal(agentOf('npx -y @anthropic-ai/claude-code'), 'Claude Code');
  assert.equal(agentOf('C:\\Users\\ada\\AppData\\Roaming\\npm\\codex.cmd exec "fix it"'), 'Codex');
  assert.equal(agentOf('aider --model sonnet'), 'Aider');
  assert.equal(agentOf('gh copilot suggest'), 'Copilot CLI');
  assert.equal(agentOf('pnpm dlx opencode'), 'opencode');
  assert.equal(agentOf('/usr/local/bin/gemini'), 'Gemini CLI');
});

test('ordinary commands are not agents', () => {
  assert.equal(agentOf('git commit -m "claude"'), null);
  assert.equal(agentOf('npm test'), null);
  assert.equal(agentOf('ls'), null);
  assert.equal(agentOf('claudette'), null);
});

test('tool output and dependencies never become heartbeats', () => {
  assert.equal(isIgnored('/home/ada/app/node_modules/x/index.js'), true);
  assert.equal(isIgnored('C:\\code\\app\\.git\\index'), true);
  assert.equal(isIgnored('/home/ada/app/dist/main.js'), true);
  assert.equal(isIgnored('/home/ada/app/pnpm-lock.yaml'), true);
  assert.equal(isIgnored('/home/ada/app/src/billing.ts'), false);
});

test("the editor's own save is not an agent's write", () => {
  const saves = new OwnSaves();
  saves.mark('/a.ts', 1_000);
  assert.equal(saves.isOwn('/a.ts', 1_000 + OWN_SAVE_MS), true);
  assert.equal(saves.isOwn('/a.ts', 1_001 + OWN_SAVE_MS), false);
  assert.equal(saves.isOwn('/b.ts', 1_000), false);
});

test('terminal agent heartbeats come unevenly, 90 to 150 seconds apart', () => {
  assert.equal(nextAgentBeat(() => 0), 90_000);
  assert.ok(nextAgentBeat(() => 0.9999999) < 150_000);
});

test('a burst of agent changes starts the CLI once every twenty seconds', () => {
  const throttle = new Throttle();
  assert.equal(throttle.take(0), true);
  assert.equal(throttle.take(1), false);
  assert.equal(throttle.take(AI_EVERY_MS - 1), false);
  assert.equal(throttle.take(AI_EVERY_MS), true);
});

test('AI heartbeats are "ai coding" with the agent lines apart from the person', async () => {
  const { aiHeartbeatArgs } = await import('../cli');
  const settings = { cliPath: '', apiUrl: '', plugin: 'vscode/1.99 tudi-vscode/0.2.0' };
  assert.deepEqual(aiHeartbeatArgs({ file: '/w/src/a.ts', aiLines: 12, isWrite: true }, settings), [
    '--entity', '/w/src/a.ts', '--ai-line-changes', '12', '--human-line-changes', '0', '--category', 'ai coding', '--plugin', settings.plugin, '--write',
  ]);
  assert.deepEqual(aiHeartbeatArgs({ agent: 'Claude Code', project: 'kingdom' }, settings), [
    '--entity', 'Claude Code', '--entity-type', 'app', '--project', 'kingdom', '--category', 'ai coding', '--plugin', settings.plugin,
  ]);
});
