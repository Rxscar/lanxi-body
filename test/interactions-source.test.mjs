import test from 'node:test';
import assert from 'node:assert/strict';
import { isHumanSource, messageSource } from '../interactions.js';

test('白名单：自己打字和 QQ 通道都算人说的', () => {
  for (const kind of ['user', 'aurabot', '']) {
    assert.equal(isHumanSource(kind), true, kind);
  }
});

test('不认识的来源一律不认，宁可放过也不误判', () => {
  for (const kind of ['runtime-context', 'time-sampled', 'system', 'speak-up', 'plugin:aurabot', 'wechat', 'unknown']) {
    assert.equal(isHumanSource(kind), false, kind);
  }
});

test('messageSource 读不出标记时返回空串，不是 undefined', () => {
  assert.equal(messageSource({}), '');
  assert.equal(messageSource({ source: { kind: 'aurabot' } }), 'aurabot');
});
