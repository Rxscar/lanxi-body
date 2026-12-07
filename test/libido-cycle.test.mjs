import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libidoCycleFor, libidoCycleLine } from '../libidoCycle.js';
import { freshCycle } from '../cycle.js';
import { desireGuidance, freshDesire, renderDesire } from '../desire.js';

const hk = value => Date.parse(value);

test('性欲发情期按 UTC+8 每月 18–22 日计算，且与生理期互不引用', () => {
  assert.equal(libidoCycleFor(hk('2026-11-17T15:59:00Z')).active, false);
  assert.deepEqual(libidoCycleFor(hk('2026-11-17T16:00:00Z')), { active: true, day: 1, daysUntil: 0 });
  assert.deepEqual(libidoCycleFor(hk('2026-11-22T15:59:00Z')), { active: true, day: 5, daysUntil: 0 });
  assert.equal(libidoCycleFor(hk('2026-11-22T16:00:00Z')).active, false);
  const physiology = freshCycle(hk('2026-11-01T00:00:00Z'), 42);
  assert.equal(Object.hasOwn(physiology, 'active'), false);
});

test('发情期只把建议写入提示，不写强制开口或数值', () => {
  const now = hk('2026-11-20T00:00:00Z');
  const desire = freshDesire(now);
  const rendered = renderDesire(desire, now);
  const guidance = desireGuidance(desire.status, desire, now);
  assert.match(rendered, /性欲周期：发情期中，与生理周期分别计算/);
  assert.match(guidance, /你可以/);
  assert.doesNotMatch(`${rendered}\n${guidance}`, /\d|你必须|你应该|一定要/);
});
