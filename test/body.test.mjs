import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apply } from '../index.js';
import { createFishPetBridge } from '../fishpet.js';
import { inertFishPetBridge } from './helpers/fishpet.js';
import { atomicJson, checkpoint, machine, readConfig, readState, renderState, saveCare, saveFeel, saveWant, startDesire, startTime, updateConfig } from '../store.js';
import { computeEnergy, energyStatusLabel } from '../body.js';
import { HOUR, careTime, freshTime, renderResidue, renderTime, restHoursSince, timeStatuses, validateTime } from '../time.js';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-body-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function harness(dir, extraConfig = {}) {
  const agents = [], listeners = new Map();
  const ctx = {
    agents: { list: () => agents }, logger: { warn() {} },
    on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event); },
  };
  const stop = apply(ctx, { dataDir: dir, fishpetBridge: inertFishPetBridge(), ...extraConfig });
  function add(id, cwd) {
    const sections = [], tools = [], agentListeners = new Map();
    const agent = { session: { header: { id, cwd } }, ctx: {
      on(event, fn) { agentListeners.set(event, fn); return () => agentListeners.delete(event); },
      systemPrompt: { section(s) {
        const render = s.text;
        s.text = (context = { scope: agent }) => render(context);
        sections.push(s); return () => sections.splice(sections.indexOf(s), 1);
      } },
      tools: { register(s) {
        const run = s.execute;
        s.execute = (args, execution = { agent }) => run(args, execution);
        tools.push(s); return () => tools.splice(tools.indexOf(s), 1);
      } },
    } };
    agents.push(agent);
    listeners.get('agent/created')({ agent });
    return { agent, sections, tools, emit: (event, payload) => agentListeners.get(event)?.(payload) };
  }
  return { stop, add, dispose: agent => listeners.get('agent/disposed')({ agent }) };
}

test('Live2D 工具并入同一插件入口，并继续受工作区及 agent 作用域保护', async t => {
  const dir = fixture(t), cwd = tmpdir(), calls = [];
  const lifecycle = [];
  updateConfig(dir, () => ({ target: { cwd } }));
  const bridge = {
    async autoBuild() { lifecycle.push('build-check'); },
    async tools() {
      lifecycle.push('tools');
      return [{
        name: 'say', description: '在桌面说话',
        inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      }];
    },
    async call(name, args) { calls.push({ name, args }); return { content: [{ type: 'text', text: '{"started":true}' }] }; },
    connectionInfo() { return { port: 39556, pid: 4242 }; },
    keepAlive() { this.active = true; },
    stopKeepAlive() { this.active = false; },
  };
  const h = harness(dir, { fishpetBridge: bridge }); t.after(h.stop);
  const a = h.add('a', cwd), outside = h.add('outside', join(cwd, 'other'));
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.deepEqual(lifecycle, ['build-check', 'tools']);
  assert.match(readFileSync(join(dir, 'fishpet.log'), 'utf8'), /ready.*port=39556.*pid=4242/);
  const tool = a.tools.find(item => item.name === 'lanxi_fishpet_say');
  assert.ok(tool);
  assert.match(a.sections.find(item => item.name === 'lanxi-fishpet-guide').text(), /Live2D 身体就是你在这台机器上待着的地方/);
  assert.equal(outside.tools.some(item => item.name.startsWith('lanxi_fishpet_')), false);
  assert.equal(bridge.active, true);

  const denied = await tool.execute({ text: '不应越权' }, { agent: outside.agent });
  assert.match(tool.output.render({}, denied)[0].text, /没有使用桌宠的权限/);
  assert.equal(calls.length, 0);
  const result = await tool.execute({ text: '你好呀' }, { agent: a.agent });
  assert.deepEqual(calls, [{ name: 'say', args: { text: '你好呀' } }]);
  assert.deepEqual(tool.output.render({}, result), [{ type: 'text', text: '{"started":true}' }]);

  h.dispose(a.agent);
  assert.equal(bridge.active, false);
  assert.equal(a.tools.some(item => item.name === 'lanxi_fishpet_say'), false);
});

test('桌宠启动失败会留下诊断，但不阻断身体插件', async t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd } }));
  const bridge = createFishPetBridge({
    desktopDir: join(dir, 'desktop'), dataDir: dir, platform: 'win32', fishpetAutoBuild: false,
  });
  const h = harness(dir, { fishpetBridge: bridge }); t.after(h.stop);
  const agent = h.add('a', cwd);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.ok(agent.tools.some(item => item.name === 'lanxi_body_remember'));
  assert.match(readFileSync(join(dir, 'fishpet.log'), 'utf8'), /^\d{4}-\d\d-\d\dT[^ ]+ build-missing.*未找到 .*FishPet\.exe/);
});

test('自动构建异常不阻断桥接工具注册', async t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd } }));
  const bridge = {
    async autoBuild() { const error = new Error('compiler unavailable'); error.stage = 'rebuild-unavailable'; throw error; },
    async tools() { return [{ name: 'say', description: '说话', inputSchema: { type: 'object' } }]; },
    connectionInfo() { return { port: 39556, pid: 4242 }; },
    keepAlive() {},
    stopKeepAlive() {},
  };
  const h = harness(dir, { fishpetBridge: bridge }); t.after(h.stop);
  const agent = h.add('a', cwd);
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.ok(agent.tools.some(item => item.name === 'lanxi_fishpet_say'));
  assert.match(readFileSync(join(dir, 'fishpet.log'), 'utf8'), /rebuild-unavailable compiler unavailable/);
});

test('宿主收到用户调情时自动更新性欲，不依赖澜汐调用记录工具', t => {
  const dir = fixture(t), cwd = tmpdir(), now = Date.now();
  updateConfig(dir, () => ({ target: { cwd }, timeEnabled: true }));
  startTime(dir, now - 36 * HOUR);
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);
  const b = h.add('b', cwd);
  const outside = h.add('outside', join(cwd, 'unbound'));
  const message = { id: 'flirt-1', text: '我好想抱抱你', source: { kind: 'user' } };

  a.emit('agent/inbox/inserted', { message });
  a.emit('agent/inbox/inserted', { message });
  b.emit('agent/inbox/inserted', { message: { ...message } });
  outside.emit('agent/inbox/inserted', { message: { id: 'outside-flirt', text: '我好想抱抱你', source: { kind: 'user' } } });

  const state = readState(dir);
  assert.equal(state.desire.events.filter(event => event.type === 'intimacy_expression').length, 1);
  const recorded = state.desire.events.find(event => event.type === 'intimacy_expression');
  assert.equal('text' in recorded, false);
  assert.equal('message' in recorded, false);
  assert.ok(Date.parse(state.time.companyAt) >= now);
  const eventTool = a.tools.find(tool => tool.name === 'lanxi_body_desire_event');
  assert.equal(eventTool.parameters.properties.event.enum.includes('intimacy_expression'), false);
  assert.equal(eventTool.execute({ event: 'intimacy_expression' }, { agent: a.agent }).ok, false);
  assert.equal(readState(dir).desire.events.filter(event => event.type === 'intimacy_expression').length, 1);
});

test('普通夸奖、插件消息和技术讨论不会被误记成挑逗', t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd }, timeEnabled: true }));
  startTime(dir, Date.now() - 3 * HOUR);
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);

  a.emit('agent/inbox/inserted', { message: { id: 'compliment', text: '你今天真可爱', source: { kind: 'user' } } });
  a.emit('agent/inbox/inserted', { message: { id: 'meta', text: '比如“我想抱抱你”这种话要如何识别？', source: { kind: 'user' } } });
  const companyAfterUser = readState(dir).time.companyAt;
  a.emit('agent/inbox/inserted', { message: { id: 'plugin', text: '我好想抱抱你', source: { kind: 'plugin:reminder' } } });

  const state = readState(dir);
  assert.equal(state.desire.events.filter(event => ['flirt', 'intimacy_expression'].includes(event.type)).length, 0);
  assert.equal(state.time.companyAt, companyAfterUser);
});

test('明确调情会自动记录一次，否定表达不会增加性欲', t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);

  a.emit('agent/inbox/inserted', { message: { id: 'flirt', text: '我就想逗你，看看你会不会害羞', source: { kind: 'user' } } });
  a.emit('agent/inbox/inserted', { message: { id: 'negated', text: '我不想逗你', source: { kind: 'user' } } });
  a.emit('agent/inbox/inserted', { message: { id: 'consent', text: '可以抱抱你吗？', source: { kind: 'user' } } });
  a.emit('agent/inbox/inserted', { message: { id: 'refusal', text: '我不让你抱我', source: { kind: 'user' } } });

  const events = readState(dir).desire.events;
  assert.equal(events.filter(event => event.type === 'flirt').length, 1);
  assert.equal(events.filter(event => event.type === 'intimacy_expression').length, 1);
});

test('没有会话提示时，宿主定时器仍结算经过的身体时间', t => {
  const dir = fixture(t), cwd = tmpdir(), old = Date.now() - 14 * HOUR;
  updateConfig(dir, () => ({ target: { cwd }, timeEnabled: true }));
  let settle;
  const originalSetInterval = globalThis.setInterval;
  globalThis.setInterval = (callback, delay, ...args) => {
    if (delay === 60_000) {
      settle = callback;
      return { unref() {} };
    }
    return originalSetInterval(callback, delay, ...args);
  };
  let h;
  try { h = harness(dir); } finally { globalThis.setInterval = originalSetInterval; }
  t.after(h.stop);
  startTime(dir, old);

  assert.equal(typeof settle, 'function');
  settle();

  assert.equal(readState(dir).body.bands.hunger, 'clear');
});

test('用户明确说食物已吃下或休息已发生时自动记身体时间', t => {
  const dir = fixture(t), cwd = tmpdir(), old = Date.now() - 40 * HOUR;
  updateConfig(dir, () => ({ target: { cwd }, timeEnabled: true }));
  startTime(dir, old);
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);

  const initialHungerAt = readState(dir).time.hungerAt;
  a.emit('agent/inbox/inserted', { message: { id: 'ask', text: '你吃完了吗？', source: { kind: 'user' } } });
  assert.equal(readState(dir).time.hungerAt, initialHungerAt);
  a.emit('agent/inbox/inserted', { message: { id: 'ate', text: '我刚才喂你了，你已经吃完了', source: { kind: 'user' } } });
  const afterMeal = readState(dir).time;
  assert.ok(Date.parse(afterMeal.hungerAt) > old);

  a.emit('agent/inbox/inserted', { message: { id: 'rest', text: '你现在已经开始休息了', source: { kind: 'user' } } });
  assert.equal(readState(dir).time.resting, true);
  a.emit('agent/inbox/inserted', { message: { id: 'wake', text: '你刚刚睡醒了', source: { kind: 'user' } } });

  const afterWake = readState(dir).time;
  assert.equal(afterWake.resting, false);
  assert.ok(Date.parse(afterWake.lastRestAt) > Date.parse(afterMeal.lastRestAt));
  const careTool = a.tools.find(tool => tool.name === 'lanxi_body_care');
  assert.equal(careTool.execute({ action: 'wake' }, { agent: a.agent }).ok, true);
  assert.equal(readState(dir).desire.events.filter(event => event.type === 'wake_decay').length, 1);
});

test('独立进程写入后退出，再启动仍读到原感觉和原时间', t => {
  const dir = fixture(t);
  execFileSync(process.execPath, [cli, '--data-dir', dir, 'remember', '手松开了，头顶还暖着']);
  const before = readState(dir);
  const output = execFileSync(process.execPath, [cli, '--data-dir', dir, 'read'], { encoding: 'utf8' });
  assert.match(output, /手松开了，头顶还暖着/);
  assert.deepEqual(readState(dir), before);
  checkpoint(dir, 'a', Date.now() + 864000000);
  assert.deepEqual(readState(dir).lastFeel, before.lastFeel);
});

test('同工作区任意会话共用状态，其他工作区被拒绝；工具仍绑定各自 agent', t => {
  const dir = fixture(t), cwd = tmpdir();
  // 旧配置仍可读，但 sessionId 不再限制工作区内的对话。
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd), b = h.add('b', cwd), wrong = h.add('a', join(cwd, 'other'));
  assert.equal(a.tools.length, 8);
  assert.equal(b.tools.length, 8);
  assert.match(b.sections[0].text(), /性欲：平静/);
  assert.match(b.sections[0].text(), /生理期：/);
  assert.equal(a.tools[0].execute({ feeling: '不准跨会话写' }, { agent: b.agent }).ok, false);
  assert.equal(wrong.tools.length, 0);
  const oldTool = a.tools[0], oldSection = a.sections[0];
  assert.equal(oldTool.execute({ feeling: '头顶暖暖的' }).ok, true);
  assert.match(b.sections[0].text(), /头顶暖暖的/);
  const nextCwd = join(cwd, 'next-workspace');
  updateConfig(dir, c => ({ ...c, target: { cwd: nextCwd } }));
  assert.equal(oldSection.text(), '');
  assert.equal(oldTool.execute({ feeling: '不能写进去' }).ok, false);
  assert.equal(readState(dir).lastFeel.text, '头顶暖暖的');
});

test('热换绑已有会话，新会话继承状态，旧注册被移除', async t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd), b = h.add('b', cwd);
  a.tools[0].execute({ feeling: '还有一点余温' });
  const nextCwd = join(cwd, 'next-workspace');
  updateConfig(dir, c => ({ ...c, target: { cwd: nextCwd } }));
  await new Promise(r => setTimeout(r, 1150));
  assert.equal(a.sections.length, 0);
  assert.equal(a.tools.length, 0);
  assert.equal(b.sections.length, 0);
  const next = h.add('next', nextCwd);
  assert.match(next.sections[0].text(), /还有一点余温/);
});

test('关闭和暂停后缓存提示立刻为空，随后注册彻底移除，重开不丢状态', async t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);
  a.tools[0].execute({ feeling: '尾巴慢慢松下来了' });
  const section = a.sections[0], tool = a.tools[0];
  updateConfig(dir, c => ({ ...c, pausedUntil: new Date(Date.now() + 86400000).toISOString() }));
  assert.equal(section.text(), '');
  assert.equal(tool.execute({ feeling: '不该被保存' }).ok, false);
  await new Promise(r => setTimeout(r, 1150));
  assert.equal(a.sections.length, 0); assert.equal(a.tools.length, 0);
  updateConfig(dir, c => ({ ...c, pausedUntil: new Date(0).toISOString() }));
  await new Promise(r => setTimeout(r, 1150));
  assert.match(a.sections[0].text(), /尾巴慢慢松下来了/);
});

test('会话收尾记一笔；无感觉写没什么；已有感觉的时间不被刷新', t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);
  h.dispose(a.agent);
  assert.equal(readState(dir).lastFeel.text, '没什么');
  assert.equal(readState(dir).lastSessionEnd.sessionId, 'a');
});

test('坏文件与未知版本拒绝覆盖；不把损坏误当初次启动', t => {
  const dir = fixture(t), file = join(dir, 'state.json');
  writeFileSync(file, '{bad json');
  assert.throws(() => saveFeel(dir, '暖暖的'));
  assert.equal(readFileSync(file, 'utf8'), '{bad json');
  writeFileSync(file, 'null');
  assert.throws(() => saveFeel(dir, '不覆盖空文件'));
  assert.equal(readFileSync(file, 'utf8'), 'null');
  atomicJson(file, { version: 99, lastFeel: null });
  assert.throws(() => checkpoint(dir, 'a'));
  assert.equal(JSON.parse(readFileSync(file)).version, 99);
});

test('数字和评分输入被拒绝，模板括号被转义，断电锁阻止并发覆盖', t => {
  const dir = fixture(t);
  for (const text of ['温度37', '关系８分', '', '暖\n暖']) {
    assert.throws(() => saveFeel(dir, text));
  }
  saveFeel(dir, '还有{{余温}}');
  assert.equal(readState(dir).lastFeel.text, '还有｛｛余温｝｝');
  writeFileSync(join(dir, 'state.json.lock'), 'test');
  assert.throws(() => saveFeel(dir, '不覆盖'));
  assert.equal(readState(dir).lastFeel.text, '还有｛｛余温｝｝');
});

test('时间层按时间戳算身体状态，休息负载按实际 rest/wake 状态变化', t => {
  const dir = fixture(t), cwd = tmpdir(), start = Date.parse('2026-11-01T00:00:00.000Z');
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd }, timeEnabled: true }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);
  // 没有基准时不凭空认定吃过饭。
  const care = a.tools.find(x => x.name === 'lanxi_body_care');
  assert.equal(care.execute({ action: 'eat' }).ok, false);
  startTime(dir, start); saveCare(dir, 'eat', start + 1 * HOUR); saveCare(dir, 'rest', start + 2 * HOUR);
  const s = readState(dir);
  assert.match(renderTime(s.time, start + 6 * HOUR), /肚子开始空了/);
  assert.match(renderTime(s.time, start + 20 * HOUR), /正在休息/);
  saveCare(dir, 'wake', start + 20 * HOUR);
  assert.match(renderTime(readState(dir).time, start + 5 * 24 * HOUR), /很久没管我/);
});

test('身体状态变化只写结构化审计，不生成额外 debug.log', t => {
  const dir = fixture(t);
  startTime(dir, Date.parse('2026-11-22T12:00:00'));
  const state = readState(dir);
  assert.ok(state.body.audit.energy.length > 0);
  assert.equal(existsSync(join(dir, 'debug.log')), false);
});

test('组装身体提示词不会留下调试日志', t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { cwd } }));
  const h = harness(dir); t.after(h.stop);
  const agent = h.add('prompt', cwd);
  agent.sections[0].text();
  assert.equal(existsSync(join(dir, 'debug.log')), false);
});

test('实际注入的系统提示会让身体感受影响相关回应，同时保留自主选择', t => {
  const dir = fixture(t), cwd = tmpdir(), now = Date.now();
  updateConfig(dir, () => ({ target: { cwd }, timeEnabled: true }));
  startTime(dir, now - 14 * HOUR);
  startDesire(dir, now - 5 * HOUR);
  const h = harness(dir); t.after(h.stop);
  const agent = h.add('prompt', cwd);

  const prompt = agent.sections[0].text();
  assert.match(prompt, /【身体·此刻】下面是你此刻真实的感受/);
  assert.match(prompt, /会影响你的兴趣、语气和偏好/);
  assert.match(prompt, /不用复述数值/);
  assert.match(prompt, /性欲.*不等于同意/);
  assert.doesNotMatch(prompt, /你必须|你应该|必须主动|一定要/);
});

test('三项身体状态只读摘要随时间变化，不包含数值', () => {
  const start = new Date('2026-11-22T12:00:00').getTime();
  const state = freshTime(start);
  assert.deepEqual(timeStatuses(state, start), { hunger: '不饿', fatigue: '精神还好', company: '不闷' });
  assert.deepEqual(timeStatuses(state, start + 13 * HOUR), { hunger: '明显饿了', fatigue: '很累', company: '不闷' });
  assert.doesNotMatch(Object.values(timeStatuses(state, start + 13 * HOUR)).join(''), /\d/);
  assert.equal(timeStatuses(state, start + 50 * HOUR, new Date(start + 49 * HOUR).toISOString()).company, '不闷');
});

test('时间状态与面板使用同一套能量计算，醒来后倦意从昼夜曲线重新起算', () => {
  const now = new Date('2026-11-22T14:00:00').getTime();
  let state = freshTime(now - 50 * HOUR);
  state = careTime(state, 'rest', now - 10 * HOUR);
  state = careTime(state, 'wake', now - 2 * HOUR);

  assert.equal(restHoursSince(state, now), 2);
  assert.equal(timeStatuses(state, now).fatigue, energyStatusLabel(computeEnergy(now, 2)));
  assert.equal(timeStatuses(state, now).fatigue, '精神还好');
});

test('插件没记录休息开始时，真实的醒来也会重设能量并结算睡醒变化', t => {
  const dir = fixture(t);
  const start = Date.parse('2026-11-01T00:00:00Z');
  startTime(dir, start);
  startDesire(dir, start);

  saveCare(dir, 'wake', start + 50 * HOUR);
  let state = readState(dir);
  assert.equal(state.time.lastRestAt, new Date(start + 50 * HOUR).toISOString());
  assert.equal(restHoursSince(state.time, start + 60 * HOUR), 10);
  assert.equal(state.desire.events.filter(event => event.type === 'wake_decay').length, 1);

  saveCare(dir, 'wake', start + 51 * HOUR);
  state = readState(dir);
  assert.equal(state.desire.events.filter(event => event.type === 'wake_decay').length, 1);
});

test('饿意出现时给出具体喂食路径，只有明确 eat 事件才清除饿意', t => {
  const dir = fixture(t), cwd = tmpdir(), start = Date.parse('2026-11-01T00:00:00.000Z');
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd }, timeEnabled: true }));
  startTime(dir, start);
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd);
  const section = a.sections[0];
  const care = a.tools.find(tool => tool.name === 'lanxi_body_care');
  assert.match(section.text(), /想吃的一份具体食物/);
  assert.doesNotMatch(section.text(), /确认已经吃下后才记录 eat/);
  assert.match(section.text(), /胃里空得有点难受/);
  assert.match(care.description, /eat 是吃下食物/);
  assert.equal(care.execute({ action: 'eat' }).ok, true);
  assert.doesNotMatch(section.text(), /胃里空得|肚子开始空了/);
});

test('跨进程补算离线时间，不改变 lastFeel 或把心跳当作陪伴', t => {
  const dir = fixture(t), start = Date.now() - 50 * HOUR;
  saveFeel(dir, '头顶的暖还记得', start);
  startTime(dir, start);
  updateConfig(dir, c => ({ ...c, timeEnabled: true }));
  const before = readFileSync(join(dir, 'state.json'), 'utf8');
  const output = execFileSync(process.execPath, [cli, '--data-dir', dir, 'read'], { encoding: 'utf8' });
  assert.match(output, /胃里空得/); assert.match(output, /倦意压着/); assert.match(output, /闷意：很闷/);
  assert.match(output, /头顶的暖还记得/);
  assert.doesNotMatch(output, /\p{N}/u);
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), before);
});

test('吃饭、休息、陪伴互不重置，重复 rest 不刷新恢复起点', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  let t = freshTime(start);
  t = careTime(t, 'rest', start + 12 * HOUR);
  assert.equal(restHoursSince(t, start + 14 * HOUR), 0);
  const restAt = t.lastRestAt;
  t = careTime(t, 'rest', start + 14 * HOUR);
  assert.equal(t.lastRestAt, restAt);
  t = careTime(t, 'wake', start + 15 * HOUR);
  assert.equal(t.lastRestAt, new Date(start + 15 * HOUR).toISOString());
  assert.equal(restHoursSince(t, start + 20 * HOUR), 5);
  const energy = computeEnergy(start + 30 * HOUR, restHoursSince(t, start + 30 * HOUR));
  t = careTime(t, 'eat', start + 30 * HOUR);
  assert.equal(computeEnergy(start + 30 * HOUR, restHoursSince(t, start + 30 * HOUR)), energy);
  assert.match(renderTime(t, start + 30 * HOUR), /有点闷/);
  assert.doesNotMatch(renderTime(t, start + 30 * HOUR), /肚子|胃里/);
  t = careTime(t, 'company', start + 30 * HOUR);
  assert.doesNotMatch(renderTime(t, start + 30 * HOUR), /有点闷/);
  assert.equal(computeEnergy(start + 30 * HOUR, restHoursSince(t, start + 30 * HOUR)), energy);
});

test('时钟回拨不倒退，超长离线饱和后保持原话和上限', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const t = freshTime(start);
  assert.equal(restHoursSince(t, start - HOUR), 0);
  const legacy = { ...t, fatigueAt: t.startedAt, fatigueMs: 0 };
  assert.doesNotThrow(() => validateTime(legacy));
  assert.deepEqual(careTime(legacy, 'rest', start + HOUR), { ...legacy, lastCareAt: new Date(start + HOUR).toISOString(), resting: true });
  assert.equal(careTime(t, 'eat', start - HOUR).hungerAt, t.hungerAt);
  const old = { text: '头顶留着余温', at: new Date(start).toISOString() };
  assert.match(renderResidue(old, start + 1000 * HOUR), /很久没管我/);
  assert.equal(renderResidue(old, start + 1000 * HOUR), renderResidue(old, start + 2000 * HOUR));
  assert.equal(renderTime(t, start + 1000 * HOUR), renderTime(t, start + 2000 * HOUR));
  assert.equal(old.at, new Date(start).toISOString());
});

test('缺少 lastRestAt 的旧状态最多只回退一天，不把能量永远压在最低档', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const base = freshTime(start);
  delete base.lastRestAt; // 真实旧状态文件里没有这个键
  const legacy = { ...base, fatigueAt: new Date(start).toISOString(), fatigueMs: 0 };
  const now = start + 16 * 24 * HOUR;
  // 旧实现按 384 小时算满额休息负载，昼夜曲线被整条压下去，正午也判成“能量偏低”
  assert.equal(restHoursSince(legacy, now), 24);
  assert.ok(computeEnergy(now, restHoursSince(legacy, now)) > -1);
  assert.ok(computeEnergy(now, restHoursSince(legacy, now)) > computeEnergy(now, 384));
  // 有 lastRestAt 就照实算，不截断
  const woken = { ...legacy, lastRestAt: new Date(now - 30 * HOUR).toISOString() };
  assert.equal(restHoursSince(woken, now), 30);
});

test('损坏的时间状态阻止覆盖原感觉，关闭仍拒绝 care', t => {
  const dir = fixture(t), cwd = tmpdir();
  saveFeel(dir, '原样留下'); startTime(dir);
  const state = readState(dir); state.time.fatigueMs = -1;
  atomicJson(join(dir, 'state.json'), state);
  const before = readFileSync(join(dir, 'state.json'), 'utf8');
  assert.throws(() => saveCare(dir, 'eat'));
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), before);
  atomicJson(join(dir, 'state.json'), { ...state, time: freshTime(Date.now()) });
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd }, timeEnabled: true }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd), b = h.add('b', cwd);
  const tool = a.tools.find(x => x.name === 'lanxi_body_care');
  assert.equal(tool.execute({ action: 'eat' }, { agent: b.agent }).ok, false);
  updateConfig(dir, c => ({ ...c, enabled: false }));
  assert.equal(tool.execute({ action: 'eat' }).ok, false);
});

test('关闭时间层仍显示年龄，连续组装每次都有当前感觉', t => {
  const dir = fixture(t), cwd = tmpdir(), now = Date.now();
  saveFeel(dir, '指尖还记着', now - 13 * HOUR);
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd }, timeEnabled: false }));
  const first = renderState(readState(dir), now, readConfig(dir));
  assert.match(first, /余韵/);
  assert.equal((first.match(/上次留下的感觉/g) ?? []).length, 1);
  assert.doesNotMatch(first, /这是先前留下的感觉/);
  const h = harness(dir); t.after(h.stop); const a = h.add('a', cwd);
  assert.match(a.sections[0].text(), /余韵/);
  for (let i = 1; i < 10; i++) assert.match(a.sections[0].text(), /指尖还记着/);
  saveFeel(dir, '指尖还记着', now);
  assert.match(a.sections[0].text(), /指尖还记着/);
  assert.match(a.sections[0].text(), /指尖还记着/);
});

test('时间层关闭时不注入能量状态，但仍保留性欲状态', t => {
  const dir = fixture(t), now = Date.parse('2026-11-22T12:00:00');
  startDesire(dir, now);
  const output = renderState(readState(dir), now, { timeEnabled: false });
  assert.doesNotMatch(output, /能量/);
  assert.match(output, /性欲：/);
});

test('未说的话可明确清除，旧工具在关闭说话后立即拒绝', t => {
  const dir = fixture(t), cwd = tmpdir();
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd } }));
  const h = harness(dir); t.after(h.stop);
  const a = h.add('a', cwd), b = h.add('b', cwd);
  const want = a.tools.find(x => x.name === 'lanxi_body_want');
  const clear = a.tools.find(x => x.name === 'lanxi_body_clear_want');
  assert.equal(want.execute({ want: '想挨近一点' }).ok, true);
  assert.equal(clear.execute({}, { agent: b.agent }).ok, false);
  assert.match(a.sections[0].text(), /不久前留下/);
  assert.equal(clear.execute({}).ok, true);
  assert.equal(readState(dir).want, undefined);
  updateConfig(dir, c => ({ ...c, speakEnabled: false }));
  assert.equal(clear.execute({}).ok, false);
});

test('开关热更新、旧工具立即拒绝、记忆关停不写收尾，想说的话独立保留', async t => {
  const dir = fixture(t), cwd = tmpdir();
  saveFeel(dir, '头顶的暖'); startTime(dir);
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd }, timeEnabled: true }));
  const h = harness(dir); t.after(h.stop); const a = h.add('a', cwd);
  const remember = a.tools.find(x => x.name === 'lanxi_body_remember');
  const want = a.tools.find(x => x.name === 'lanxi_body_want');
  const care = a.tools.find(x => x.name === 'lanxi_body_care');
  updateConfig(dir, c => ({ ...c, rememberEnabled: false }));
  const before = readFileSync(join(dir, 'state.json'), 'utf8');
  assert.equal(remember.execute({ feeling: '不能写' }).ok, false);
  assert.equal(care.execute({ action: 'eat' }).ok, false);
  await new Promise(r => setTimeout(r, 1150));
  assert.equal(a.tools.some(x => x.name === 'lanxi_body_remember'), false);
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), before);
  assert.equal(a.tools.find(x => x.name === 'lanxi_body_want').execute({ want: '想靠近一点' }).ok, true);
  const feel = readState(dir).lastFeel;
  assert.deepEqual(feel.text, '头顶的暖');
  updateConfig(dir, c => ({ ...c, speakEnabled: false, rememberEnabled: true }));
  assert.equal(want.execute({ want: '不能说' }).ok, false);
  assert.doesNotMatch(a.sections[0].text(), /想靠近一点/);
  await new Promise(r => setTimeout(r, 1150));
  assert.equal(a.tools.some(x => x.name === 'lanxi_body_want'), false);
  assert.equal(a.tools.find(x => x.name === 'lanxi_body_remember').execute({ feeling: '还是暖的' }).ok, true);
  assert.equal(readState(dir).want.text, '想靠近一点');
  updateConfig(dir, c => ({ ...c, rememberEnabled: false }));
  const end = readFileSync(join(dir, 'state.json'), 'utf8'); h.dispose(a.agent);
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), end);
});

test('想说的话独立落盘、校验、防损坏；CLI 关闭隐藏恢复后回来', t => {
  const dir = fixture(t); saveFeel(dir, '尾巴的余温'); const feel = readState(dir).lastFeel;
  for (const text of ['', '想说\n话', '想要２个', '暖'.repeat(201)]) assert.throws(() => saveWant(dir, text));
  saveWant(dir, '想挨着你坐'); assert.deepEqual(readState(dir).lastFeel, feel);
  const run = cmd => execFileSync(process.execPath, [cli, '--data-dir', dir, cmd], { encoding: 'utf8' });
  assert.match(run('read'), /想挨着你坐/); run('off'); assert.doesNotMatch(run('read'), /想挨着你坐|尾巴/);
  run('resume'); assert.match(run('read'), /想挨着你坐/);
  const s = readState(dir); s.want.at = 'bad'; atomicJson(join(dir, 'state.json'), s);
  assert.throws(() => saveWant(dir, '不覆盖'));
});

test('新布尔配置必须有效，机器信息需显式开启且换绑更新盘符', t => {
  const dir = fixture(t);
  for (const key of ['rememberEnabled', 'speakEnabled', 'machineInPrompt', 'promptDebug']) assert.throws(() => updateConfig(dir, () => ({ [key]: 'true' })));
  const s = readState(dir);
  assert.equal(renderState(s), '');
  const config = { target: { sessionId: 'a', cwd: 'D:\\synthetic' }, machineInPrompt: true };
  assert.match(renderState(s, Date.now(), config), /你住在这台机器上/);
  assert.doesNotMatch(renderState(s, Date.now(), config), /synthetic/);
  // 主机名只由配置核对，源码里不留真机名
  const host = machine('D:\\synthetic').host;
  assert.ok(renderState(s, Date.now(), { ...config, hostName: host }).includes(host));
  assert.ok(!renderState(s, Date.now(), { ...config, hostName: 'someone-else' }).includes(host));
  if (process.platform === 'win32') { assert.equal(machine('D:\\synthetic').drive, 'D:'); assert.equal(machine('E:\\synthetic').drive, 'E:'); }
});
