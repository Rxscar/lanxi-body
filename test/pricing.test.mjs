import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cachedScheduleIsFresh, parseDeepSeekPricingPage, pricingProviderForRoute, tariffPeriod } from '../pricing.js';

const pricingHtml = `
  <p>(2) Off-peak rates are half of the peak rates. Peak hours are 01:00 - 04:00 and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public holidays. All other hours are off-peak.</p>
`;

test('parses published DeepSeek peak windows and treats unsupported text as unknown', () => {
  assert.deepEqual(parseDeepSeekPricingPage(pricingHtml)?.ranges, [[60, 240], [360, 600]]);
  assert.equal(parseDeepSeekPricingPage('Peak hours differ.'), null);
});

test('classifies UTC windows and conservatively treats weekdays as peak through the holiday exception', () => {
  const schedule = { ranges: [[60, 240], [360, 600]], fetchedAt: Date.parse('2026-11-20T00:00:00Z') };
  assert.equal(tariffPeriod(schedule, Date.parse('2026-11-20T01:00:00Z')), 'peak');
  assert.equal(tariffPeriod(schedule, Date.parse('2026-11-20T04:00:00Z')), 'off-peak');
  assert.equal(tariffPeriod(schedule, Date.parse('2026-11-21T02:00:00Z')), 'off-peak');
  assert.equal(tariffPeriod(null), 'unknown');
});

test('requires the exact official provider endpoint and fresh schedule data', () => {
  const now = Date.parse('2026-11-21T00:00:00Z');
  assert.equal(pricingProviderForRoute('deepseek-official', 'https://api.deepseek.com/anthropic'), 'deepseek-official');
  assert.equal(pricingProviderForRoute('deepseek-official', 'https://gateway.example/api'), null);
  assert.equal(pricingProviderForRoute('other', 'https://api.deepseek.com'), null);
  assert.equal(cachedScheduleIsFresh({ fetchedAt: now - 1000 }, now), true);
  assert.equal(cachedScheduleIsFresh({ fetchedAt: now - 7 * 60 * 60 * 1000 }, now), false);
});
