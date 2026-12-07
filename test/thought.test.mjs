import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canThink, latestThought, recordThought } from '../thought.js';
import { atomicJson, readState, saveFeel } from '../store.js';

test('records auditable decisions and caps event-triggered checks without scheduling them', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const start = Date.parse('2026-11-21T03:00:00Z');
  assert.equal(canThink(readState(dir), start), true);
  recordThought(dir, { decision: 'private', idea: '把没写完的段落接着整理', reason: '先自己完成，不打扰主人' }, start);
  assert.equal(latestThought(readState(dir)).decision, 'private');
  assert.equal(canThink(readState(dir), start - 60 * 60 * 1000), false);
  assert.equal(canThink(readState(dir), start + 60 * 60 * 1000), false);
  assert.equal(canThink(readState(dir), start + 4 * 60 * 60 * 1000), true);
  for (let n = 1; n < 4; n++) {
    recordThought(dir, { decision: 'none', idea: '', reason: '暂时没有具体想法' }, start + n * 4 * 60 * 60 * 1000);
  }
  assert.equal(canThink(readState(dir), start + 16 * 60 * 60 * 1000), false);
});

test('fails closed on malformed decision records', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => recordThought(dir, { decision: 'send', idea: '打扰主人', reason: '无效决定' }));
});

test('unrelated writes do not overwrite a damaged thought audit', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-thought-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  atomicJson(join(dir, 'state.json'), {
    version: 1,
    lastFeel: null,
    lastSessionEnd: null,
    autonomousThought: { day: 'bad', checksToday: 1, lastAt: null, entries: [] },
  });
  const before = readFileSync(join(dir, 'state.json'), 'utf8');
  assert.throws(() => saveFeel(dir, '不能覆盖坏记录'));
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), before);
});
