import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPanelUploadHandler, guiChange, guiSnapshot, guiHandler } from '../gui.js';
import { beginAutonomy, finishAutonomy } from '../autonomy.js';
import { readConfig, readState, saveFeel, saveWant, startTime, updateConfig } from '../store.js';

test('面板读状态不落盘，保存按版本检查并保留旧感觉', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  saveFeel(dir, '旧的余温'); saveWant(dir, '还想说');
  const before = JSON.stringify(readState(dir));
  const first = guiSnapshot(dir);
  assert.equal(JSON.stringify(readState(dir)), before);
  assert.equal(first.preview, '');
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: 'C:\\work' } }));
  const bound = guiSnapshot(dir, [
    { session: { header: { id: 'a', cwd: 'c:\\WORK' } } },
    { session: { header: { id: 'b', cwd: 'C:\\work' } } },
  ]);
  assert.equal(bound.workspaces.length, 1);
  assert.match(bound.preview, /旧的余温/);
  assert.throws(() => guiChange(dir, { action: 'config', revision: 'old', patch: { enabled: false } }), /配置已变化/);
  guiChange(dir, { action: 'config', revision: bound.revision, patch: { enabled: false } });
  assert.equal(guiSnapshot(dir).preview, '');
  assert.equal(JSON.stringify(readState(dir)), before);
  const off = guiSnapshot(dir);
  guiChange(dir, { action: 'resume', revision: off.revision });
  assert.match(guiSnapshot(dir, [{ session: { header: { id: 'unrelated', cwd: 'C:\\work' } } }]).preview, /旧的余温/);
  guiChange(dir, { action: 'clear-want' });
  assert.equal(readState(dir).want, undefined);
  assert.equal(readState(dir).lastFeel.text, '旧的余温');
});

test('面板只读展示饿、累、闷、性欲和生理期文字状态且读取不写盘', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-status-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = Date.now();
  startTime(dir, now);
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: 'C:\\work' }, timeEnabled: true }));
  const snapshot = guiSnapshot(dir, [{ session: { header: { id: 'a', cwd: 'C:\\work' } } }]);
  assert.equal(snapshot.bodyStatuses.hunger, '不饿');
  assert.equal(snapshot.bodyStatuses.company, '不闷');
  assert.equal(snapshot.bodyStatuses.desire, '平静');
  assert.equal(snapshot.bodyStatuses.period, '生理期尚未启用');
  assert.ok(['精神还好', '有些倦'].includes(snapshot.bodyStatuses.fatigue));
  assert.equal(Object.hasOwn(snapshot.bodyStatuses, 'set'), false);
  assert.equal(Object.hasOwn(snapshot.bodyStatuses, 'value'), false);
  assert.equal(readState(dir).desire, undefined);
});

test('时间层关闭时面板不伪报能量状态', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-time-off-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  startTime(dir, Date.now());
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: 'C:\\work' }, timeEnabled: false }));
  const snapshot = guiSnapshot(dir, [{ session: { header: { id: 'a', cwd: 'C:\\work' } } }]);
  assert.equal(snapshot.bodyStatuses.fatigue, '时间层未启用');
});

test('几天没有对话时身体状态仍按时间变化，面板只读', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-offline-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = Date.now();
  startTime(dir, now - 60 * 60 * 60 * 1000);
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: 'C:\\work' }, timeEnabled: true }));
  const before = JSON.stringify(readState(dir));

  const snapshot = guiSnapshot(dir, [{ session: { header: { id: 'a', cwd: 'C:\\work' } } }]);

  assert.equal(snapshot.bodyStatuses.hunger, '明显饿了');
  assert.ok(['有些倦', '很累'].includes(snapshot.bodyStatuses.fatigue));
  assert.equal(snapshot.bodyStatuses.company, '很闷，想找点动静');
  assert.equal(JSON.stringify(readState(dir)), before);
});

test('面板展示同一天多段自主生活历史且不提供修改入口', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-activities-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const day = Date.now();
  beginAutonomy(dir, day, '画一张鲸鱼草图');
  finishAutonomy(dir, '读完一章，记住了一个念头', '', day + 30 * 60 * 1000);
  beginAutonomy(dir, day + 60 * 60 * 1000, '整理海边捡来的贝壳');
  finishAutonomy(dir, '看完一部电影，心里安静下来', '', day + 2 * 60 * 60 * 1000);

  const snapshot = guiSnapshot(dir);

  assert.deepEqual(snapshot.autonomyHistory.map(item => [item.activity, item.status]), [
    ['画一张鲸鱼草图', 'completed'], ['整理海边捡来的贝壳', 'completed'],
  ]);
  assert.equal(snapshot.autonomyHistory[1].memory, '看完一部电影，心里安静下来');
  assert.equal(Object.hasOwn(snapshot.autonomyHistory[0], 'edit'), false);
});

test('最近的自主活动会让面板里的闷意回落，但不会写成陪伴', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-stuffy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = Date.now();
  const workspace = 'C:\\work';
  startTime(dir, now - 50 * 60 * 60 * 1000);
  updateConfig(dir, () => ({ target: { sessionId: 'a', cwd: workspace }, timeEnabled: true }));
  beginAutonomy(dir, now - 3 * 60 * 60 * 1000, '读书');
  finishAutonomy(dir, '读完一章', '', now - 60 * 60 * 1000);

  const snapshot = guiSnapshot(dir, [{ session: { header: { id: 'a', cwd: workspace } } }]);

  assert.equal(snapshot.bodyStatuses.company, '不闷');
  assert.equal(readState(dir).time.companyAt, new Date(now - 50 * 60 * 60 * 1000).toISOString());
});

test('面板拒绝非法字段和远程请求', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const revision = guiSnapshot(dir).revision;
  assert.throws(() => guiChange(dir, { action: 'config', revision, patch: { target: { sessionId: 'a', cwd: 'relative' } } }));
  assert.throws(() => guiChange(dir, { action: 'config', revision, patch: { unexpected: true } }));
  assert.throws(() => guiChange(dir, { action: 'config', revision, patch: { autonomyPricingEndpoint: 'https://gateway.example/api' } }));
  assert.throws(() => guiChange(dir, { action: 'config', revision, patch: { autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic?key=secret' } }));
  guiChange(dir, { action: 'config', revision, patch: { autonomyThoughtEnabled: true, autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic' } });
  assert.equal(readConfig(dir).autonomyPricingEndpoint, 'https://api.deepseek.com/anthropic');
  let status;
  await guiHandler({ agents: { list: () => [] } }, dir)({ headers: { host: 'localhost', 'x-lanxi-body': 'panel' }, socket: { remoteAddress: '192.0.2.1' }, method: 'GET' }, { writeHead: code => { status = code; }, end() {} });
  assert.equal(status, 403);
  assert.deepEqual(readConfig(dir), { autonomyThoughtEnabled: true, autonomyPricingEndpoint: 'https://api.deepseek.com/anthropic' });
});

test('DSH 面板只把当前选中的动作播放请求转给桌宠桥', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-play-motion-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let called;
  const handler = guiHandler({ agents: { list: () => [] } }, dir, {
    async panel(operation, payload) { called = { operation, payload }; return { ok: true, message: '正在播放动作。' }; },
  });
  let status, response;
  await handler({
    method: 'POST',
    headers: { host: 'localhost:3000', 'x-lanxi-body': 'panel', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({
      action: 'desktop', operation: 'play-motion', payload: { sourcePath: 'C:\\models\\wave.motion3.json' },
    })); },
  }, {
    writeHead(code) { status = code; },
    end(value) { response = JSON.parse(value); },
  });
  assert.equal(status, 200);
  assert.deepEqual(called, { operation: 'play-motion', payload: { sourcePath: 'C:\\models\\wave.motion3.json' } });
  assert.deepEqual(response, { ok: true, message: '正在播放动作。' });
});

test('DSH 面板把通用终点姿势请求转给桌宠桥', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-set-pose-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let called;
  const handler = guiHandler({ agents: { list: () => [] } }, dir, {
    async panel(operation, payload) { called = { operation, payload }; return { ok: true, pose: 'selected motion end' }; },
  });
  let status, response;
  await handler({
    method: 'POST',
    headers: { host: 'localhost:3000', 'x-lanxi-body': 'panel', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({
        action: 'desktop',
        operation: 'pose-from-motion',
        payload: { sourcePath: 'C:\\models\\motion.motion3.json', transitionSeconds: 1.15, hold: true },
      }));
    },
  }, {
    writeHead(code) { status = code; },
    end(value) { response = JSON.parse(value); },
  });
  assert.equal(status, 200);
  assert.deepEqual(called, {
    operation: 'pose-from-motion',
    payload: { sourcePath: 'C:\\models\\motion.motion3.json', transitionSeconds: 1.15, hold: true },
  });
  assert.deepEqual(response, { ok: true, pose: 'selected motion end' });
});

test('DSH 面板分块上传只接受本机 ZIP，并在桌宠导入后清理暂存文件', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-panel-upload-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const desktopDir = join(dir, 'desktop');
  let received;
  const uploads = createPanelUploadHandler({
    desktopDir,
    fishpet: {
      async panel(operation, payload) {
        received = { operation, content: readFileSync(payload.path, 'utf8') };
        return { imported: 'C:\\models\\new.model3.json' };
      },
    },
  });
  t.after(() => uploads.dispose());

  const send = async (method, action, body = '', headers = {}) => {
    let status;
    let response;
    const request = {
      method,
      headers: { host: 'localhost:3000', 'x-lanxi-body': 'panel', 'x-panel-upload-action': action, ...headers },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (body.length) yield Buffer.isBuffer(body) ? body : Buffer.from(body); },
    };
    await uploads.handler(request, {
      writeHead(code) { status = code; },
      end(value) { response = JSON.parse(value); },
    });
    return { status, response };
  };

  const started = await send('POST', 'start', JSON.stringify({ kind: 'model-zip', name: 'model.zip', size: 6 }), { 'content-type': 'application/json' });
  assert.equal(started.status, 200);
  const uploadId = started.response.uploadId;
  assert.match(uploadId, /^[0-9a-f-]{36}$/i);
  const first = await send('PUT', 'chunk', 'abc', {
    'x-panel-upload-id': uploadId, 'x-panel-upload-offset': '0',
    'content-type': 'application/octet-stream', 'content-length': '3',
  });
  assert.deepEqual(first.response, { uploaded: 3, total: 6 });
  const wrongOffset = await send('PUT', 'chunk', 'def', {
    'x-panel-upload-id': uploadId, 'x-panel-upload-offset': '1',
    'content-type': 'application/octet-stream', 'content-length': '3',
  });
  assert.equal(wrongOffset.status, 400);
  const second = await send('PUT', 'chunk', 'def', {
    'x-panel-upload-id': uploadId, 'x-panel-upload-offset': '3',
    'content-type': 'application/octet-stream', 'content-length': '3',
  });
  assert.equal(second.status, 200);
  const finished = await send('POST', 'finish', '', { 'x-panel-upload-id': uploadId });
  assert.equal(finished.status, 200);
  assert.equal(received.operation, 'import-model-zip');
  assert.equal(received.content, 'abcdef');
  assert.equal(existsSync(join(desktopDir, '.panel-imports', uploadId)), false);

  let remoteStatus;
  await uploads.handler({
    method: 'POST',
    headers: { host: 'localhost:3000', 'x-lanxi-body': 'panel', 'x-panel-upload-action': 'start', 'content-type': 'application/json' },
    socket: { remoteAddress: '192.0.2.8' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ kind: 'model-zip', name: 'model.zip', size: 6 })); },
  }, {
    writeHead(code) { remoteStatus = code; },
    end() {},
  });
  assert.equal(remoteStatus, 403);
  const invalid = await send('POST', 'start', JSON.stringify({ kind: 'model-zip', name: 'payload.exe', size: 4 }), { 'content-type': 'application/json' });
  assert.equal(invalid.status, 400);
});

test('DSH 面板只把白名单桌宠操作转给本机桥接', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-desktop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = [];
  const handler = guiHandler({ agents: { list: () => [] } }, dir, {
    async panel(operation, payload) {
      calls.push({ operation, payload });
      return operation === 'set-appearance' ? { shape: payload.shape } : { scale: payload.scale };
    },
  });
  const send = async body => {
    let status;
    let response;
    const request = {
      method: 'POST',
      headers: { host: 'localhost:3000', 'x-lanxi-body': 'panel', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); },
    };
    await handler(request, { writeHead(code) { status = code; }, end(value) { response = JSON.parse(value); } });
    return { status, response };
  };
  assert.deepEqual(await send({ action: 'desktop', operation: 'set-scale', payload: { scale: 1.5 } }), {
    status: 200, response: { scale: 1.5 },
  });
  assert.deepEqual(await send({
    action: 'desktop', operation: 'set-appearance',
    payload: { shape: 'chibi', expressions: ['Coat', 'Blue Eyes'] },
  }), { status: 200, response: { shape: 'chibi' } });
  assert.equal((await send({ action: 'desktop', operation: 'delete-everything', payload: {} })).status, 400);
  assert.deepEqual(calls, [
    { operation: 'set-scale', payload: { scale: 1.5 } },
    { operation: 'set-appearance', payload: { shape: 'chibi', expressions: ['Coat', 'Blue Eyes'] } },
  ]);
});

test('工作区绑定不要求会话 ID，保存旧绑定时迁移为工作区配置', t => {
  const dir = mkdtempSync(join(tmpdir(), 'lanxi-gui-workspace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  updateConfig(dir, () => ({ target: { sessionId: 'legacy-session', cwd: 'C:\\work' } }));
  const snapshot = guiSnapshot(dir);
  guiChange(dir, {
    action: 'config', revision: snapshot.revision,
    patch: { target: { cwd: 'C:\\work' } },
  });
  assert.deepEqual(readConfig(dir).target, { cwd: 'C:\\work' });
});
