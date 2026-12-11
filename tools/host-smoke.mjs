// 只加载本机的真实 DSH 服务，不启动 DSH、不接触真实会话。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { apply } from '../index.js';
import { saveFeel, startTime, updateConfig } from '../store.js';
import { inertFishPetBridge } from '../test/helpers/fishpet.js';

const root = process.argv[2];
if (!root) throw new Error('需要 DSH app 目录');
const load = name => import(pathToFileURL(join(root, 'node_modules', '@deepseek-ai', name, 'lib', 'index.js')).href);
const { Context } = await load('cordis');
const { SystemPrompt, renderPrompt } = await load('dsh-system-prompt');
const { ToolRuntime } = await load('dsh-tools');
const { createScope } = await load('dsh-scope');
const dir = mkdtempSync(join(tmpdir(), 'lanxi-host-smoke-'));
const ctx = new Context();
let stop;
const owned = [];
try {
  owned.push(ctx.plugin(SystemPrompt, {}));
  owned.push(ctx.plugin(ToolRuntime, {}));
  await new Promise(r => setTimeout(r, 50));
  let injected;
  owned.push(ctx.plugin({ inject: ['systemPrompt', 'tools'], apply(c) { injected = c; } }));
  await new Promise(r => setTimeout(r, 50));
  const a = { session: { header: { id: 'a', cwd: tmpdir() } } };
  const b = { session: { header: { id: 'b', cwd: tmpdir() } } };
  const scopeA = createScope(injected, a), scopeB = createScope(injected, b);
  owned.push(scopeA, scopeB);
  a.ctx = scopeA.ctx; b.ctx = scopeB.ctx;
  // 先验宿主空串语义：动态段为空时不会沿用上次内容。
  let probeText = 'empty-section-probe';
  const removeProbe = a.ctx.systemPrompt.section({ name: 'lanxi-empty-probe', order: 8811, text: () => probeText });
  assert.match(renderPrompt(await ctx.systemPrompt.assemble({ scope: a })), /empty-section-probe/);
  probeText = '';
  assert.doesNotMatch(renderPrompt(await ctx.systemPrompt.assemble({ scope: a })), /empty-section-probe/);
  removeProbe();
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: tmpdir() } }));
  saveFeel(dir, '头顶还留着余温');
  stop = apply({ agents: { list: () => [a, b] }, on: () => () => {}, logger: console },
    { dataDir: dir, fishpetBridge: inertFishPetBridge() });
  const own = await ctx.systemPrompt.assemble({ scope: a });
  const other = await ctx.systemPrompt.assemble({ scope: b });
  assert.match(own.sections.find(s => s.name === 'lanxi-body-residue').text, /余温/);
  for (let round = 1; round < 10; round++) {
    const repeat = await ctx.systemPrompt.assemble({ scope: a });
    assert.match(repeat.sections.find(s => s.name === 'lanxi-body-residue').text, /头顶还留着余温/);
    assert.match(renderPrompt(repeat), /头顶还留着余温/);
  }
  assert.match(other.sections.find(s => s.name === 'lanxi-body-residue').text, /头顶还留着余温/);
  assert.equal(other.tools.some(s => s.name === 'lanxi_body_remember'), true);
  const tool = ctx.tools.get('lanxi_body_remember', a);
  assert.equal((await tool.execute({ feeling: '尾巴松下来了' }, { agent: a })).ok, true);
  assert.equal((await tool.execute({ feeling: '越界' }, { agent: b })).ok, false);
  const otherTool = ctx.tools.get('lanxi_body_remember', b);
  assert.equal((await otherTool.execute({ feeling: '同工作区的另一条会话' }, { agent: b })).ok, true);
  startTime(dir, Date.now() - 50 * 3600000);
  updateConfig(dir, c => ({ ...c, timeEnabled: true }));
  const timed = await ctx.systemPrompt.assemble({ scope: a });
  assert.match(timed.sections.find(s => s.name === 'lanxi-body-residue').text, /胃里空得/);
  const care = ctx.tools.get('lanxi_body_care', a);
  assert.equal((await care.execute({ action: 'eat' }, { agent: b })).ok, false);
  assert.equal((await care.execute({ action: 'eat' }, { agent: a })).ok, true);
  updateConfig(dir, c => ({ ...c, enabled: false }));
  const paused = await ctx.systemPrompt.assemble({ scope: a });
  assert.equal(paused.sections.find(s => s.name === 'lanxi-body-residue').text, '');
  assert.equal((await care.execute({ action: 'company' }, { agent: a })).ok, false);
  console.log('真实 DSH Cordis / SystemPrompt / ToolRuntime：工作区共享、agent 执行隔离、写入和关闭验证通过');
} finally {
  stop?.();
  for (const item of owned.reverse()) await item.dispose();
  rmSync(dir, { recursive: true, force: true });
}
