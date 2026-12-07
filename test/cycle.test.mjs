import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cycleAudit, cycleLabel, cyclePhaseFor, computeCycle, freshCycle, refreshCycle, renderCycle, validateCycle } from '../cycle.js';
import { renderState } from '../store.js';
import { freshDesire } from '../desire.js';

const DAY = 86400000;

test('生理期独立使用 Artemis 的周期分段，不改变性欲机制', () => {
  assert.equal(cyclePhaseFor(1, 28), 'menstrual');
  assert.equal(cyclePhaseFor(4, 28), 'menstrual');
  assert.equal(cyclePhaseFor(13, 28), 'late-follicular');
  assert.equal(cyclePhaseFor(14, 28), 'ovulation');
  assert.equal(cyclePhaseFor(22, 28), 'early-luteal');
  assert.equal(cyclePhaseFor(27, 28), 'late-luteal');
  assert.match(cycleLabel('menstrual'), /经期/);
  assert.match(cycleLabel('ovulation'), /排卵期/);
});

test('周期状态只输出文字，不把周期日和周期长度放进提示', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const cycle = freshCycle(start, 42);
  const rendered = renderCycle(cycle, start + DAY);
  assert.doesNotMatch(rendered, /\d/);
  assert.match(rendered, /^生理期：/);
  assert.ok(cycle.cycleLength >= 24 && cycle.cycleLength <= 33);
});

test('阶段变化有独立审计，读取当前周期不会修改原对象', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const cycle = freshCycle(start, 42);
  const before = JSON.stringify(cycle);
  const later = refreshCycle(cycle, start + 365 * DAY);
  assert.equal(JSON.stringify(cycle), before);
  assert.ok(Array.isArray(later.audit));
  assert.ok(cycleAudit(later).length >= 1);
  validateCycle(later);
});

test('提示词同时呈现独立生理期和性欲，周期不替换性欲状态', () => {
  const start = Date.parse('2026-11-01T00:00:00Z');
  const text = renderState({
    version: 1,
    lastFeel: null,
    lastSessionEnd: null,
    desire: freshDesire(start),
    cycle: freshCycle(start, 42),
  }, start, {});
  assert.match(text, /生理期：/);
  assert.match(text, /性欲：平静/);
  assert.doesNotMatch(text, /\d/);
});
