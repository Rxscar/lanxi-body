import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { inertFishPetBridge } from './helpers/fishpet.js';
import { readState, updateConfig } from '../store.js';

test('DSH 自主生活工具支持多项日常活动并把每一段分别留档', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-autonomy-tools-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tools = new Map(), events = new Map();
  const agent = {
    session: { header: { id: 'session', cwd: tmpdir() } },
    ctx: {
      on(name, callback) { events.set(name, callback); return () => events.delete(name); },
      systemPrompt: { section: () => () => {} },
      tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name); } },
    },
  };
  updateConfig(dir, () => ({
    target: { cwd: tmpdir() },
    rememberEnabled: false,
  }));
  const stop = apply({
    agents: { list: () => [agent] },
    on(name, callback) { events.set(name, callback); return () => events.delete(name); },
  }, { dataDir: dir, fishpetBridge: inertFishPetBridge() });
  t.after(stop);

  const begin = tools.get('lanxi_body_autonomy_begin');
  const finish = tools.get('lanxi_body_autonomy_finish');
  assert.equal(begin.parameters.properties.activity.type, 'string');
  assert.equal(begin.parameters.properties.activity.maxLength, 80);
  assert.equal(begin.parameters.properties.direction, undefined);
  assert.match(begin.description, /不设固定清单/);
  assert.doesNotMatch(begin.description, /阅读、看片、发呆、写作、整理/);

  for (const [activity, memory] of [
    ['重新整理模型草图', '把散落的想法收成了一张草图'],
    ['练习3D鲸鱼的轮廓', '画出了鲸鱼头部的几条线'],
  ]) {
    assert.equal(begin.execute({ activity }, { agent }).ok, true);
    assert.equal(finish.execute({ memory }, { agent }).ok, true);
  }
  assert.deepEqual(readState(dir).autonomyHistory.map(item => item.activity), ['重新整理模型草图', '练习3D鲸鱼的轮廓']);
});
