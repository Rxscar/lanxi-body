import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { inertFishPetBridge } from './helpers/fishpet.js';
import { readState, updateConfig } from '../store.js';

test('idle event uses the current official route in runMaintenance and audits a private decision', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-integration-'));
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

  const events = new Map();
  const agentEvents = new Map();
  const agent = {
    session: {
      header: { id: 'bound-session', cwd: tmpdir() },
      requestHeader: () => ({ config: { provider: 'deepseek-official', model: 'deepseek-flash' } }),
    },
    status: 'idle',
    async runMaintenance(task) {
      const controller = new AbortController();
      return task(controller.signal);
    },
    ctx: {
      on(name, callback) { agentEvents.set(name, callback); return () => agentEvents.delete(name); },
      llm: {
        async *stream(options) {
          assert.equal(options.provider, 'deepseek-official');
          assert.equal(options.model, 'deepseek-flash');
          assert.equal(options.maxTokens, 180);
          yield { type: 'text-delta', text: '{"decision":"private","idea":"把没写完的段落接着整理","reason":"先自己完成，不打扰主人"}' };
        },
      },
      systemPrompt: { section() { return () => {}; } },
      tools: { register() { return () => {}; } },
    },
  };
  updateConfig(dir, () => ({
    target: { sessionId: 'bound-session', cwd: tmpdir() },
    autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic',
  }));
  const stop = apply({
    agents: { list: () => [agent] },
    on(name, callback) { events.set(name, callback); return () => events.delete(name); },
    logger: { warn(error) { throw error; } },
  }, { dataDir: dir, fishpetBridge: inertFishPetBridge() });
  t.after(stop);

  agentEvents.get('agent/status')({ status: 'idle' });
  for (let attempt = 0; attempt < 50 && !readState(dir).autonomousThought; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(readState(dir).autonomousThought.entries[0].decision, 'private');
  assert.equal(events.has('agent/created'), true);
});
