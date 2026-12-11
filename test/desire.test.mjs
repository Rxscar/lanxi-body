import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desireGuidance, desireIntensity, desireLabel, desireTier, freshDesire, recordDesireEvent, recordWake, refreshDesire, renderDesire, setDesireAxis, validateDesire } from '../desire.js';
import { atomicJson, consumeFloatingNotice, readState, saveDesireAxis, saveDesireEvent, saveWake, updateConfig } from '../store.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { inertFishPetBridge } from './helpers/fishpet.js';

const DAY = 86400000;

test('性欲按天变化，状态描述明确使用性欲语义且不输出数字', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const d = freshDesire(start);
  assert.equal(refreshDesire(d, start + 2 * DAY).status, 'quiet');
  const later = refreshDesire(d, start + 3 * DAY);
  assert.equal(later.status, 'floating');
  assert.equal(later.audit[0].at, new Date(start + 3 * DAY).toISOString());
  assert.equal(later.audit[0].reason, '身体性的欲望按天积累后浮起');
  assert.match(renderDesire(later, start + 3 * DAY), /性欲：已经浮起，强度平静/);
  assert.doesNotMatch(renderDesire(later, start + 3 * DAY), /\d/);
});

test('关系侧档位只改变性欲浮起阈值；私人交流令性欲落下并保留冷却期', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = freshDesire(start);
  const axis = setDesireAxis('low', start);
  assert.equal(refreshDesire(d, start + 3 * DAY, axis.level).status, 'quiet');
  d = refreshDesire(d, start + 4 * DAY, axis.level);
  assert.equal(d.status, 'floating');
  d = recordDesireEvent(d, 'private_talk', start + 4 * DAY + 1000);
  assert.equal(d.status, 'settled');
  assert.equal(d.audit.at(-1).transition, 'settle');
  assert.equal(refreshDesire(d, start + 5 * DAY).status, 'settled');
  assert.equal(refreshDesire(d, start + 7 * DAY).status, 'quiet');
});

test('调情和亲密表达累积性欲强度，但小幅事件不会立刻改变状态', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = freshDesire(start);
  d = recordDesireEvent(d, 'flirt', start + 1000);
  assert.equal(d.status, 'quiet');
  assert.equal(d.audit.length, 0);
  d = recordDesireEvent(d, 'intimacy_expression', start + 2000);
  assert.equal(d.status, 'quiet');
  assert.equal(d.audit.length, 0);
  assert.deepEqual(d.events.slice(-2).map(event => event.type), ['flirt', 'intimacy_expression']);
  assert.equal(desireIntensity(d, start + 2000), 15);
});

test('认真回应、事务往来和明确挽留按既定事件驱动，模型不从正文自行判断', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = recordDesireEvent(freshDesire(start), 'serious_reply', start);
  assert.equal(refreshDesire(d, start + 2 * DAY).status, 'quiet');
  assert.equal(refreshDesire(d, start + 3 * DAY).status, 'floating');

  d = recordDesireEvent(freshDesire(start), 'transactional', start);
  assert.equal(refreshDesire(d, start + 3 * DAY).status, 'floating');

  d = recordDesireEvent(freshDesire(start), 'asked_to_stay', start);
  assert.equal(d.status, 'settled');
  assert.throws(() => recordDesireEvent(d, 'chat_text', start + DAY));
});

test('落下后会继续累计；超过关系阈值时无需等满冷却期便重新浮起', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = recordDesireEvent(freshDesire(start), 'private_talk', start + 1000);
  assert.equal(d.status, 'settled');
  for (let i = 0; i < 3; i++) {
    d = recordDesireEvent(d, 'intimacy_expression', start + 2000 + i * 1000);
    assert.equal(d.status, 'settled');
  }
  d = recordDesireEvent(d, 'intimacy_expression', start + 5000);
  assert.equal(d.status, 'floating');
  assert.equal(d.audit.at(-1).transition, 'deepen');
  assert.match(d.audit.at(-1).reason, /重新浮起/);
  assert.equal(refreshDesire(d, start + 12 * 3600000).status, 'floating');
});

test('安抚事件不会把高累积强度错误记成重新浮起', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = recordDesireEvent(freshDesire(start), 'private_talk', start + 1000);
  for (let i = 0; i < 3; i++) d = recordDesireEvent(d, 'intimacy_expression', start + 2000 + i * 1000);
  d = recordDesireEvent(d, 'request_granted', start + 5000);
  assert.equal(d.status, 'settled');
});

test('浮起阶段的松绑句只消费一次，不把性欲变成强制台词', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-desire-notice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const start = Date.parse('2026-11-01T00:00:00Z');
  const desire = refreshDesire(freshDesire(start), start + 3 * DAY);
  atomicJson(join(dir, 'state.json'), { version: 1, lastFeel: null, lastSessionEnd: null, desire });
  const first = consumeFloatingNotice(dir, start + 3 * DAY);
  assert.equal(first.notice, '这几天性欲有点浮起，说不说都行');
  assert.equal(consumeFloatingNotice(dir, start + 3 * DAY).notice, '');
  assert.equal(readState(dir).desire.floatingNoticeAt, desire.floatingAt);

  const lateDir = mkdtempSync(join(tmpdir(), 'lanxi-desire-notice-late-'));
  t.after(() => rmSync(lateDir, { recursive: true, force: true }));
  atomicJson(join(lateDir, 'state.json'), { version: 1, lastFeel: null, lastSessionEnd: null, desire });
  assert.equal(consumeFloatingNotice(lateDir, start + 7 * DAY).notice, '');
});

test('旧状态名仍兼容为性欲浮起', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const legacy = { ...freshDesire(start), status: 'growing' };
  assert.equal(refreshDesire(legacy, start).status, 'floating');
  assert.match(desireLabel('yearning'), /性欲开始浮现|性欲没有被唤起/);
});

test('正向事件按 UTC+8 当天次数递减，负向事件不打折', () => {
  const start = Date.parse('2026-11-10T00:00:00Z');
  let d = freshDesire(start);
  for (const type of ['intimacy_expression', 'flirt', 'serious_reply', 'intimacy_expression', 'flirt', 'serious_reply']) {
    d = recordDesireEvent(d, type, start + d.events.length * 1000);
  }
  assert.equal(desireIntensity(d, start + 10000), 20);
  d = recordDesireEvent(d, 'transactional', start + 11000);
  assert.equal(desireIntensity(d, start + 11000), 19);
});

test('五档按强度映射，发情期整体提前，提示只给可选建议', () => {
  const regular = Date.parse('2026-11-10T00:00:00Z');
  const heat = Date.parse('2026-11-20T00:00:00Z');
  assert.deepEqual([20, 21, 46, 71, 90].map(value => desireTier(value, regular)), ['calm', 'want', 'restless', 'breaking', 'heat']);
  assert.deepEqual([5, 6, 31, 56, 75].map(value => desireTier(value, heat)), ['calm', 'want', 'restless', 'breaking', 'heat']);
  const strongDesire = freshDesire(heat);
  strongDesire.events = Array.from({ length: 30 }, (_, i) => ({
    type: 'intimacy_expression',
    at: new Date(heat - i * DAY).toISOString(),
  }));
  const prompt = desireGuidance('floating', strongDesire, heat);
  assert.match(prompt, /发情期/);
  assert.match(prompt, /你可以主动撩拨/);
  assert.match(prompt, /热烈地表达/);
  assert.doesNotMatch(prompt, /你必须|你应该|必须主动|一定要/);
});

test('睡醒只结算一次，比例和回涨时间固定，旧记录仍可读取', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-desire-wake-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const start = Date.parse('2026-11-01T00:00:00Z');
  let d = freshDesire(start);
  for (let i = 0; i < 8; i++) d = recordDesireEvent(d, 'intimacy_expression', start + i * DAY);
  const before = desireIntensity(d, start + 8 * DAY);
  d = recordWake(d, start + 8 * DAY);
  const waking = desireIntensity(d, start + 8 * DAY);
  assert.ok(waking <= 12 + Math.round((before - 12) * 0.2));
  assert.ok(waking >= 12 + Math.round((before - 12) * 0.1));
  const fixedWake = structuredClone(d.wake);
  const repeated = recordWake(d, start + 8 * DAY + 3600000);
  assert.equal(repeated.wake.reboundAt, fixedWake.reboundAt);
  assert.equal(repeated.wake.keepRatio, fixedWake.keepRatio);
  assert.equal(repeated.wake.done, true);
  validateDesire(d);
  const after = refreshDesire(d, Date.parse(d.wake.reboundAt) + 1);
  assert.equal(after.wake.done, true);
  assert.equal(after.events.at(-1).type, 'wake_rebound');
  assert.equal(refreshDesire(after, Date.parse(d.wake.reboundAt) + DAY).events.filter(event => event.type === 'wake_rebound').length, 1);

  atomicJson(join(dir, 'state.json'), { version: 1, lastFeel: null, lastSessionEnd: null, desire: d });
  const first = saveWake(dir, start + 9 * DAY);
  const second = saveWake(dir, start + 9 * DAY + 3600000);
  assert.equal(second.desire.wake.at, first.desire.wake.at);
  assert.equal(second.desire.events.filter(event => event.type === 'wake_decay').length, 2);
});

test('状态写入保留旧字段并拒绝损坏记录；工作区内共享且工具执行绑定 agent', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-desire-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = tmpdir();
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd } }));
  const agents = [], listeners = new Map();
  const ctx = {
    agents: { list: () => agents }, logger: { warn() {} },
    on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event); },
  };
  const stop = apply(ctx, { dataDir: dir, fishpetBridge: inertFishPetBridge() }); t.after(stop);
  function add(id) {
    const tools = [];
    const agent = { session: { header: { id, cwd } }, ctx: {
      systemPrompt: { section: section => { section.text = () => section.text; return () => {}; } },
      tools: { register: tool => {
        const execute = tool.execute;
        tool.execute = (args, execution = { agent }) => execute(args, execution);
        tools.push(tool); return () => {};
      } },
    } };
    agents.push(agent); listeners.get('agent/created')({ agent }); return { agent, tools };
  }
  const a = add('a'), b = add('b');
  const tool = a.tools.find(item => item.name === 'lanxi_body_desire_event');
  assert.ok(tool);
  assert.match(tool.description, /不确定就不调用/);
  assert.match(tool.description, /普通夸奖/);
  assert.match(tool.description, /同一轮同时满足时只取较强的 intimacy_expression/);
  assert.equal(tool.execute({ event: 'private_talk' }, { agent: b.agent }).ok, false);
  assert.equal(tool.execute({ event: 'private_talk' }).ok, true);
  assert.equal(readState(dir).desire.status, 'settled');
  assert.equal(b.tools.find(item => item.name === 'lanxi_body_desire_event').execute({ event: 'flirt' }).ok, false);
  assert.equal(readState(dir).desire.status, 'settled');
  assert.ok(readState(dir).cycle);
  assert.equal(b.tools.length, 8);

  saveDesireAxis(dir, 'high');
  saveDesireEvent(dir, 'transactional');
  const state = readState(dir);
  assert.equal(state.relationshipAxis.level, 'high');
  const broken = { ...state, relationshipAxis: { ...state.relationshipAxis, level: 'invalid' } };
  atomicJson(join(dir, 'state.json'), broken);
  assert.throws(() => saveDesireEvent(dir, 'serious_reply'), /关系侧亲近度记录损坏/);
});
