import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { inertFishPetBridge } from './helpers/fishpet.js';
import { readState, updateConfig } from '../store.js';

test('多个同工作区会话同时空闲时只启动一次自主判断', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-concurrency-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : ['2026-11-21T03:00:00Z'])); }
    static now() { return RealDate.parse('2026-11-21T03:00:00Z'); }
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    return {
      ok: true,
      text: async () => '<p>Off-peak rates are half of the peak rates. Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays.</p>',
    };
  };
  t.after(() => { globalThis.Date = RealDate; globalThis.fetch = realFetch; });

  const cwd = tmpdir(), handlers = new Map(), agents = [];
  let streamCalls = 0;
  for (const id of ['first', 'second']) {
    const listeners = new Map();
    const agent = {
      session: {
        header: { id, cwd },
        requestHeader: () => ({ config: { provider: 'deepseek-official', model: 'deepseek-flash' } }),
      },
      async runMaintenance(task) { return task(new AbortController().signal); },
      ctx: {
        on(name, callback) { listeners.set(name, callback); return () => listeners.delete(name); },
        llm: {
          async *stream() {
            streamCalls++;
            await new Promise(resolve => setTimeout(resolve, 40));
            yield { type: 'text-delta', text: '{"decision":"private","idea":"接着自己的事","reason":"先安静做完"}' };
          },
        },
        systemPrompt: { section() { return () => {}; } },
        tools: { register() { return () => {}; } },
      },
    };
    agents.push(agent);
    handlers.set(agent, listeners);
  }
  updateConfig(dir, () => ({
    target: { cwd },
    autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic',
  }));
  const stop = apply({
    agents: { list: () => agents },
    on(name, callback) { handlers.set(name, callback); return () => handlers.delete(name); },
    logger: { warn() {} },
  }, { dataDir: dir, fishpetBridge: inertFishPetBridge() });
  t.after(stop);

  for (const agent of agents) handlers.get(agent).get('agent/status')({ status: 'idle' });
  for (let attempt = 0; attempt < 50 && !readState(dir).autonomousThought; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  await new Promise(resolve => setTimeout(resolve, 30));

  assert.equal(streamCalls, 1);
  assert.equal(readState(dir).autonomousThought.entries.length, 1);
});

test('工作区关闭后，正在返回的自主判断不会再写入记录', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-disabled-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : ['2026-11-21T03:00:00Z'])); }
    static now() { return RealDate.parse('2026-11-21T03:00:00Z'); }
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    text: async () => '<p>Off-peak rates are half of the peak rates. Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays.</p>',
  });
  t.after(() => { globalThis.Date = RealDate; globalThis.fetch = realFetch; });

  let markStarted, releaseStream;
  const streamStarted = new Promise(resolve => { markStarted = resolve; });
  const streamGate = new Promise(resolve => { releaseStream = resolve; });
  const cwd = tmpdir(), handlers = new Map(), agentListeners = new Map();
  const agent = {
    session: {
      header: { id: 'in-flight', cwd },
      requestHeader: () => ({ config: { provider: 'deepseek-official', model: 'deepseek-flash' } }),
    },
    async runMaintenance(task) { return task(new AbortController().signal); },
    ctx: {
      on(name, callback) { agentListeners.set(name, callback); return () => agentListeners.delete(name); },
      llm: {
        async *stream() {
          markStarted();
          await streamGate;
          yield { type: 'text-delta', text: '{"decision":"private","idea":"继续想一件私人的事","reason":"留给自己"}' };
        },
      },
      systemPrompt: { section() { return () => {}; } },
      tools: { register() { return () => {}; } },
    },
  };
  updateConfig(dir, () => ({
    target: { cwd },
    autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic',
  }));
  const stop = apply({
    agents: { list: () => [agent] },
    on(name, callback) { handlers.set(name, callback); return () => handlers.delete(name); },
    logger: { warn() {} },
  }, { dataDir: dir, fishpetBridge: inertFishPetBridge() });
  t.after(stop);

  agentListeners.get('agent/status')({ status: 'idle' });
  await streamStarted;
  updateConfig(dir, c => ({ ...c, enabled: false }));
  releaseStream();
  await new Promise(resolve => setTimeout(resolve, 30));

  assert.equal(readState(dir).autonomousThought, undefined);
});
