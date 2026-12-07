import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBody, computeEnergy, renderBody, stuffyBand, stuffyValue, updateBodySnapshot } from '../body.js';
import { freshTime } from '../time.js';
import { currentBodyState, renderState, readState } from '../store.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function localHour(hour) {
  const date = new Date('2026-11-22T00:00:00');
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

test('能量只由昼夜正弦和距上次休息负载组成', () => {
  const midnight = computeEnergy(localHour(2), 0);
  const morning = computeEnergy(localHour(9), 0);
  const afternoon = computeEnergy(localHour(14), 0);
  const evening = computeEnergy(localHour(21), 0);
  assert.ok(midnight < morning);
  assert.ok(morning < afternoon);
  assert.ok(afternoon > evening);
  assert.ok(computeEnergy(localHour(14), 0) > computeEnergy(localHour(14), 8));
  assert.ok(computeEnergy(localHour(14), 8) > computeEnergy(localHour(14), 24));
  assert.ok(computeEnergy(localHour(14), 50) <= -0.4);
  assert.ok(computeEnergy(localHour(14), 100) >= -1);
  assert.ok(computeEnergy(localHour(14), 100) <= 1);
});

test('四维纯函数输出浮点，渲染只输出文字和你可以指导', () => {
  const now = Date.parse('2026-11-22T12:00:00Z');
  const state = computeBody(42, now, 20, {
    lastMealAt: new Date(now - 10 * 3600000).toISOString(),
    lastCompanyAt: new Date(now - 50 * 3600000).toISOString(),
    desireStatus: 'growing',
  });
  assert.deepEqual(Object.keys(state), ['energy', 'hunger', 'stuffy', 'desire']);
  assert.match(renderBody(state, now), /你可以/);
  assert.doesNotMatch(renderBody(state, now), /\d/);
  assert.doesNotMatch(renderBody(state, now), /你应该/);
});

test('自己的活动和陪伴一样能缓解闷意，但仍是不同记录', () => {
  const start = Date.parse('2026-11-01T00:00:00.000Z');
  const now = start + 50 * 3600000;
  const state = {
    time: freshTime(start),
    autonomyHistory: [{
      day: '2026-11-03',
      activity: '读书',
      status: 'completed',
      startedAt: new Date(now - 3 * 3600000).toISOString(),
      endedAt: new Date(now - 3600000).toISOString(),
    }],
  };

  assert.equal(stuffyBand(currentBodyState(state, now).body.stuffy), 'none');

  state.autonomyHistory = [];
  state.autonomy = {
    status: 'running',
    activity: '画画',
    startedAt: new Date(now - 2 * 3600000).toISOString(),
  };
  assert.equal(stuffyBand(currentBodyState(state, now).body.stuffy), 'none');
});

test('闷意在约一天后升一档、约两天后再升一档', () => {
  const now = Date.parse('2026-11-22T12:00:00Z');
  const hours = value => value * 3600000;

  assert.equal(stuffyBand(stuffyValue(new Date(now - hours(24)).toISOString(), now)), 'none');
  assert.equal(stuffyBand(stuffyValue(new Date(now - hours(24.5)).toISOString(), now)), 'rising');
  assert.equal(stuffyBand(stuffyValue(new Date(now - hours(48.25)).toISOString(), now)), 'clear');
});

test('四维快照只在文字档位变化时审计，旧状态没有 body 也能继续读取', () => {
  const now = Date.parse('2026-11-22T12:00:00Z');
  const first = updateBodySnapshot(undefined, now, {
    restHours: 0,
    hungerAt: new Date(now).toISOString(),
    stuffyAt: new Date(now).toISOString(),
    desireStatus: 'quiet',
  });
  assert.equal(first.changes.length, 4);
  const same = updateBodySnapshot(first.snapshot, now + 60 * 1000, {
    restHours: 0,
    hungerAt: new Date(now).toISOString(),
    stuffyAt: new Date(now).toISOString(),
    desireStatus: 'quiet',
  });
  assert.equal(same.changes.length, 0);
  const changed = updateBodySnapshot(first.snapshot, now + 10 * 3600000, {
    restHours: 10,
    hungerAt: new Date(now - 10 * 3600000).toISOString(),
    stuffyAt: new Date(now - 60 * 3600000).toISOString(),
    desireStatus: 'yearning',
  });
  assert.ok(changed.changes.length >= 2);
  assert.ok(changed.snapshot.audit.energy.length >= 1);
  assert.ok(changed.snapshot.audit.hunger.length >= 1);
  assert.ok(changed.snapshot.audit.stuffy.length >= 1);
  assert.ok(changed.snapshot.audit.desire.length >= 1);

  const dir = mkdtempSync(join(tmpdir(), 'lanxi-body-model-'));
  try {
    writeFileSync(join(dir, 'state.json'), JSON.stringify({
      version: 1,
      lastFeel: null,
      lastSessionEnd: null,
      time: freshTime(now),
    }));
    assert.equal(readState(dir).body, undefined);
    const prompt = renderState(readState(dir), now, { timeEnabled: true });
    assert.doesNotMatch(prompt, /\d/);
    assert.doesNotMatch(renderState(readState(dir), now, {
      timeEnabled: true,
      machineInPrompt: true,
      target: { cwd: 'C:\\synthetic' },
    }), /\d/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
