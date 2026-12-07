import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autonomyHistory, beginAutonomy, failAutonomy, finishAutonomy, readAutonomy } from '../autonomy.js';
import { readState } from '../store.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-autonomy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('自主生活可以不预设活动，仍留下自然语言记忆', t => {
  const dir = fixture(t), day = Date.parse('2026-11-16T04:00:00Z');
  const started = beginAutonomy(dir, day);
  assert.equal(started.ok, true);
  assert.equal(finishAutonomy(dir, '今天没想干什么', '', day + 1000).ok, true);
  assert.equal(readAutonomy(dir).memory, '今天没想干什么');
  assert.equal(beginAutonomy(dir, day + 3600000, '整理模型草图').ok, true);
});

test('一天里可以接着做另一件自己的事，历史按次保留', t => {
  const dir = fixture(t), day = Date.parse('2026-11-16T04:00:00Z');
  beginAutonomy(dir, day, '整理模型草图');
  assert.equal(finishAutonomy(dir, '读完了那篇文章，记下一个想法', '', day + 30 * 60 * 1000).ok, true);

  const second = beginAutonomy(dir, day + 60 * 60 * 1000, '练习3D鲸鱼的线稿');
  assert.equal(second.ok, true);
  assert.equal(finishAutonomy(dir, '看完一部电影，心情安静下来', '', day + 2 * 60 * 60 * 1000).ok, true);

  assert.equal(readAutonomy(dir).activity, '练习3D鲸鱼的线稿');
  assert.equal(readAutonomy(dir).memory, '看完一部电影，心情安静下来');
});

test('未完成事项跨日续接，执行失败不写完成记忆', t => {
  const dir = fixture(t), first = Date.parse('2026-11-16T04:00:00Z'), next = Date.parse('2026-11-17T04:00:00Z');
  beginAutonomy(dir, first, '写一段故事');
  assert.equal(finishAutonomy(dir, '写到一半先停下来', '还没想完这一段', first + 1000).ok, true);
  const resumed = beginAutonomy(dir, next);
  assert.equal(resumed.state.activity, '写一段故事');
  assert.equal(resumed.state.continuation, '还没想完这一段');
  assert.equal(failAutonomy(dir, next + 1000).ok, true);
  assert.equal(readAutonomy(dir).status, 'failed');
  assert.equal(readAutonomy(dir).memory, undefined);
});

test('活动名可自由填写，拒绝空白和换行', t => {
  const dir = fixture(t), now = Date.parse('2026-11-16T04:00:00Z');
  assert.throws(() => beginAutonomy(dir, now, '   '));
  assert.throws(() => beginAutonomy(dir, now, '想做的事\n另一行'));
  assert.throws(() => beginAutonomy(dir, now, '这'.repeat(81)));
  assert.throws(() => finishAutonomy(dir, '今天完成了2件事'));
  assert.equal(failAutonomy(dir, now).ok, false);
});

test('旧版本方向记录仍能读成活动名称', t => {
  const dir = fixture(t), day = '2026-11-16', startedAt = '2026-11-16T04:00:00.000Z', endedAt = '2026-11-16T04:30:00.000Z';
  writeFileSync(join(dir, 'state.json'), JSON.stringify({
    version: 1, lastFeel: null, lastSessionEnd: null,
    autonomy: { day, status: 'completed', direction: 'read', startedAt, endedAt, memory: '读完一章', continuation: '' },
    autonomyHistory: [{ day, direction: 'watch', status: 'completed', startedAt, endedAt, memory: '看完一部电影' }],
  }));
  assert.equal(readAutonomy(dir).activity, '阅读');
  assert.equal(autonomyHistory(readState(dir))[0].activity, '看片');
});
