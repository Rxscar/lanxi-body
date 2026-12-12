import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { startTime, updateConfig } from '../store.js';
import { inertFishPetBridge } from './helpers/fishpet.js';

function createHarness(dir, cwd) {
  const sections = [];
  const listeners = new Map();
  const agentListeners = new Map();
  const agent = {
    session: { header: { id: 'prompt-diagnostic-session', cwd } },
    ctx: {
      on(event, handler) {
        agentListeners.set(event, handler);
        return () => agentListeners.delete(event);
      },
      systemPrompt: {
        section(section) {
          sections.push(section);
          return () => sections.splice(sections.indexOf(section), 1);
        },
      },
      tools: {
        register(tool) {
          return () => {};
        },
      },
    },
  };
  const ctx = {
    agents: { list: () => [agent] },
    logger: { warn() {} },
    on(event, handler) {
      listeners.set(event, handler);
      return () => listeners.delete(event);
    },
  };
  return {
    agent,
    sections,
    stop: apply(ctx, { dataDir: dir, fishpetBridge: inertFishPetBridge() }),
  };
}

test('提示段诊断记录注册、回调、结果和异常，但不落盘提示正文', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-prompt-debug-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'workspace');
  updateConfig(dir, () => ({
    enabled: true,
    target: { cwd },
    timeEnabled: true,
    machineInPrompt: false,
    promptDebug: true,
  }));
  startTime(dir);

  const h = createHarness(dir, cwd);
  t.after(h.stop);
  await new Promise(resolve => setTimeout(resolve, 10));

  const body = h.sections.find(section => section.name === 'lanxi-body-residue');
  const guide = h.sections.find(section => section.name === 'lanxi-fishpet-guide');
  assert.ok(body);
  assert.ok(guide);
  assert.match(body.text({ agent: h.agent }), /【身体·此刻】/);
  assert.match(guide.text({ agent: h.agent }), /Live2D 身体就是你在这台机器上待着的地方/);

  writeFileSync(join(dir, 'state.json'), '{broken json');
  assert.equal(body.text({ agent: h.agent }), '');

  const log = readFileSync(join(dir, 'debug.log'), 'utf8');
  const entries = log.trim().split('\n').map(line => JSON.parse(line));
  assert.ok(entries.some(entry => entry.event === 'body-section-registered' && entry.order === 8810));
  assert.ok(entries.some(entry => entry.event === 'body-section-result' && entry.hasBodyMarker && entry.chars > 0));
  assert.ok(entries.some(entry => entry.event === 'fishpet-guide-registered' && entry.order === 8811));
  assert.ok(entries.some(entry => entry.event === 'fishpet-guide-result' && entry.chars > 0));
  assert.ok(entries.some(entry =>
    entry.event === 'body-section-called' &&
    entry.sessionId === 'prompt-diagnostic-session' &&
    entry.contextSessionId === 'prompt-diagnostic-session' &&
    entry.contextAgentMatches === true));
  assert.ok(entries.some(entry => entry.event === 'body-section-error' && entry.error));
  assert.doesNotMatch(log, /【身体·此刻】/);
});
