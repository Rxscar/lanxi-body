import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appendFishPetLog, createFishPetBridge, DEFAULT_FISHPET_BUILD_TIMEOUT_MS,
  DEFAULT_FISHPET_START_TIMEOUT_MS, ensureFishPetBuilt, fishpetNeedsRebuild,
  fishpetTool, fishpetToolName,
} from '../fishpet.js';

function buildFixture(root, { sourceTime = 1_800_000_000, petTime = 1_700_000_000, rendererTime = 1_700_000_000 } = {}) {
  const desktopDir = join(root, 'desktop'), dataDir = join(root, 'body-data');
  const files = [
    join(desktopDir, 'src', 'FishPet', 'Behavior.cs'),
    join(desktopDir, 'src', 'FishPet', 'PetWindow.xaml'),
    join(desktopDir, 'src', 'FishPet', 'FishPet.csproj'),
    join(desktopDir, 'renderer', 'main.cpp'),
    join(desktopDir, 'renderer', 'main.h'),
    join(desktopDir, 'renderer', 'CMakeLists.txt'),
  ];
  for (const file of files) {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '// fixture');
    utimesSync(file, sourceTime, sourceTime);
  }
  const pet = join(desktopDir, 'bin', 'FishPet.exe');
  const renderer = join(desktopDir, 'renderer', 'build', 'Release', 'l2d-render.exe');
  mkdirSync(join(pet, '..'), { recursive: true });
  mkdirSync(join(renderer, '..'), { recursive: true });
  writeFileSync(pet, 'old executable');
  writeFileSync(renderer, 'old renderer');
  utimesSync(pet, petTime, petTime);
  utimesSync(renderer, rendererTime, rendererTime);
  return { desktopDir, dataDir, pet, renderer };
}

function fakeBuildProcess({ code = 0, stdout = '', stderr = '', delay = 0 } = {}) {
  const child = new EventEmitter();
  child.pid = 999_999;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => true;
  setTimeout(() => {
    if (stdout) child.stdout.write(stdout);
    if (stderr) child.stderr.write(stderr);
    child.stdout.end();
    child.stderr.end();
    child.emit('close', code, null);
  }, delay);
  return child;
}

test('桌宠桥只从本机 api.json 读取口令，并转接说话工具', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');

  const apiFile = join(desktopDir, 'api.json');
  const bodyStateFile = join(dataDir, 'state.json');
  const token = 'a'.repeat(32);
  const requests = [];
  const timeouts = [];
  let started;
  const bridge = createFishPetBridge({
    desktopDir, dataDir, emotionStateFile: join(folder, 'emotion.json'), platform: 'win32',
    timeoutSignal(ms) { timeouts.push(ms); return { testTimeoutMs: ms }; },
    spawn(executable, args, options) {
      started = { executable, args, options };
      writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token }));
      return Object.assign(new EventEmitter(), { unref() {} });
    },
    async fetchImpl(url, options) {
      requests.push({ url, options });
      if (url.endsWith('/health')) return { ok: true, async json() { return { ready: true, bodyStateFile, pid: 4242, port: 39556 }; } };
      if (url.endsWith('/tools')) return { ok: true, async json() { return [{ name: 'say', description: '说话', inputSchema: { type: 'object' } }]; } };
      if (url.endsWith('/call/say')) return { ok: true, async json() { return { content: [{ type: 'text', text: '已开始' }] }; } };
      if (url.endsWith('/panel/state')) return { ok: true, async json() { return { scale: 1 }; } };
      if (url.endsWith('/panel/action')) return { ok: true, async json() { return { scale: 1.5 }; } };
      throw new Error('unexpected path');
    },
  });

  const definitions = await bridge.tools();
  assert.equal(definitions[0].name, 'say');
  assert.equal(started.executable, join(desktopDir, 'bin', 'FishPet.exe'));
  assert.ok(started.options.detached);
  assert.equal(started.options.stdio, 'ignore');
  assert.deepEqual(started.args.slice(0, 2), ['--body-state', join(dataDir, 'state.json')]);
  assert.deepEqual(started.args.slice(2, 4), ['--emotion-state', join(folder, 'emotion.json')]);
  assert.deepEqual(started.args.slice(4), ['--parent-pid', String(process.pid)]);
  assert.deepEqual(bridge.connectionInfo(), { port: 39556, pid: 4242 });

  const result = await bridge.call('say', { text: '你好呀' });
  assert.deepEqual(result.content, [{ type: 'text', text: '已开始' }]);
  assert.equal(timeouts.at(-1), 200_000);
  assert.deepEqual(await bridge.panel('state'), { scale: 1 });
  assert.deepEqual(await bridge.panel('set-scale', { scale: 1.5 }), { scale: 1.5 });
  assert.equal(timeouts.at(-1), 60_000);
  assert.deepEqual(JSON.parse(requests.find(item => item.url.endsWith('/panel/action')).options.body), {
    action: 'set-scale', payload: { scale: 1.5 },
  });
  assert.deepEqual(await bridge.panel('set-appearance', { shape: 'full', expressions: ['Smile'] }), { scale: 1.5 });
  assert.deepEqual(JSON.parse(requests.filter(item => item.url.endsWith('/panel/action')).at(-1).options.body), {
    action: 'set-appearance', payload: { shape: 'full', expressions: ['Smile'] },
  });
  assert.deepEqual(await bridge.panel('play-motion', { sourcePath: 'C:\\models\\motion.motion3.json' }), { scale: 1.5 });
  assert.deepEqual(JSON.parse(requests.filter(item => item.url.endsWith('/panel/action')).at(-1).options.body), {
    action: 'play-motion', payload: { sourcePath: 'C:\\models\\motion.motion3.json' },
  });
  assert.deepEqual(await bridge.panel('pose-from-motion', {
    sourcePath: 'C:\\models\\motion.motion3.json',
    transitionSeconds: 1.15,
    hold: true,
  }), { scale: 1.5 });
  assert.deepEqual(JSON.parse(requests.filter(item => item.url.endsWith('/panel/action')).at(-1).options.body), {
    action: 'pose-from-motion',
    payload: { sourcePath: 'C:\\models\\motion.motion3.json', transitionSeconds: 1.15, hold: true },
  });
  await assert.rejects(bridge.panel('unapproved-command'), /操作无效/);
  assert.ok(requests.every(item => item.options.headers.authorization === `Bearer ${token}`));
  assert.equal(requests.find(item => item.url.endsWith('/call/say')).options.signal.testTimeoutMs, 200_000);
  assert.equal(JSON.stringify(bridge).includes(token), false);
  assert.equal(fishpetToolName('say'), 'lanxi_fishpet_say');
  assert.throws(() => fishpetToolName('../say'));

  const tool = fishpetTool(definitions[0], bridge, execution => execution?.agent?.id === 'allowed');
  assert.equal(tool.name, 'lanxi_fishpet_say');
  assert.deepEqual(tool.output.render({}, { payload: JSON.stringify({
    content: [{ type: 'text', text: 'ok' }, { type: 'image', data: 'aW1n', mimeType: 'image/png' }],
  }) }), [
    { type: 'text', text: 'ok' },
    { type: 'image', data: 'aW1n', mimeType: 'image/png' },
  ]);
  const denied = await tool.execute({ text: 'x' }, { agent: { id: 'outside' } });
  assert.match(tool.output.render({}, denied)[0].text, /没有使用桌宠的权限/);
  bridge.keepAlive();
  bridge.stopKeepAlive();
});

test('没构建或平台不支持时不试着启动本机桌宠', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-missing-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const bridge = createFishPetBridge({
    desktopDir: folder, dataDir: folder, platform: 'linux',
    fetchImpl: async () => { throw new Error('should not fetch'); },
  });
  await assert.rejects(bridge.tools(), /Windows/);
});

test('桌宠默认启动等待为三分钟，延迟 750ms 健康时成功启动', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-delayed-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');
  const apiFile = join(desktopDir, 'api.json');
  const bodyStateFile = join(dataDir, 'state.json');
  let elapsed = 0;
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32',
    sleep: async ms => { elapsed += ms; },
    spawn() {
      writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token: 'b'.repeat(32) }));
      return new EventEmitter();
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) {
        return { ok: true, async json() {
          return elapsed >= 750
            ? { ready: true, bodyStateFile, pid: 4242, port: 39556 }
            : { ready: false };
        } };
      }
      if (url.endsWith('/tools')) return { ok: true, async json() { return []; } };
      throw new Error('unexpected path');
    },
  });

  assert.equal(DEFAULT_FISHPET_START_TIMEOUT_MS, 180_000);
  assert.equal(bridge.startTimeoutMs, DEFAULT_FISHPET_START_TIMEOUT_MS);
  assert.equal((await bridge.tools()).length, 0);
  assert.equal(elapsed, 750);
});

test('桌宠启动超时会带已等待秒数和诊断日志路径', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-timeout-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');
  const apiFile = join(desktopDir, 'api.json');
  let spawnCount = 0;
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32', fishpetStartTimeoutMs: 1000,
    sleep: async () => {},
    spawn() {
      spawnCount++;
      writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token: 'c'.repeat(32) }));
      return new EventEmitter();
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() { return { ready: false }; } };
      throw new Error('unexpected path');
    },
  });

  assert.equal(bridge.startTimeoutMs, 1000);
  await assert.rejects(bridge.tools(), error =>
    error.stage === 'timeout' &&
    /1\.0 秒/.test(error.message) &&
    error.message.includes(join(dataDir, 'fishpet.log')));
  assert.equal(spawnCount, 1, 'timeout must not spawn repeatedly or kill the started process');
});

test('等待时限到点会再检查一次健康状态', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-final-probe-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');
  const apiFile = join(desktopDir, 'api.json');
  const bodyStateFile = join(dataDir, 'state.json');
  let elapsed = 0;
  const checkedAt = [];
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32', fishpetStartTimeoutMs: 500,
    sleep: async ms => { elapsed += ms; },
    spawn() {
      writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token: 'e'.repeat(32) }));
      return new EventEmitter();
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) {
        checkedAt.push(elapsed);
        return { ok: true, async json() {
          return elapsed >= 500 ? { ready: true, bodyStateFile, pid: 4242, port: 39556 } : { ready: false };
        } };
      }
      if (url.endsWith('/tools')) return { ok: true, async json() { return []; } };
      throw new Error('unexpected path');
    },
  });

  assert.equal((await bridge.tools()).length, 0);
  assert.equal(elapsed, 500);
  assert.deepEqual(checkedAt, [0, 250, 500], 'the last health check runs at the timeout boundary');
});

test('损坏 api.json 归类为 api-invalid 并保留原始错误', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-invalid-api-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');
  writeFileSync(join(desktopDir, 'api.json'), '{');
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32', fishpetStartTimeoutMs: 250,
    sleep: async () => {},
    spawn() { return new EventEmitter(); },
    async fetchImpl() { throw new Error('api.json should be rejected before fetch'); },
  });

  await assert.rejects(bridge.tools(), error =>
    error.stage === 'api-invalid' &&
    /配置不是有效 JSON/.test(error.message) &&
    error.message.includes(join(dataDir, 'fishpet.log')));
});

test('桌宠进程启动错误归类为 spawn-failed 并保留系统错误', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-spawn-failed-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop');
  mkdirSync(join(desktopDir, 'bin'), { recursive: true });
  writeFileSync(join(desktopDir, 'bin', 'FishPet.exe'), 'test executable');
  const bridge = createFishPetBridge({
    desktopDir, dataDir: join(folder, 'body-data'), platform: 'win32',
    spawn() { throw new Error('access denied'); },
    async fetchImpl() { throw new Error('should not fetch'); },
  });

  await assert.rejects(bridge.tools(), error =>
    error.stage === 'spawn-failed' && /access denied/.test(error.message));
});

test('拒绝复用连接到另一份身体状态文件的桌宠', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-mismatch-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(desktopDir, { recursive: true });
  writeFileSync(join(desktopDir, 'api.json'), JSON.stringify({
    url: 'http://127.0.0.1:39556', token: 'd'.repeat(32),
  }));
  let spawnCount = 0;
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32',
    spawn() { spawnCount++; throw new Error('must not launch another instance'); },
    async fetchImpl() {
      return { ok: true, async json() {
        return { ready: true, bodyStateFile: join(folder, 'old-state.json'), pid: 4242, port: 39556 };
      } };
    },
  });

  await assert.rejects(bridge.tools(), error =>
    error.stage === 'state-mismatch' && /不同的身体状态文件/.test(error.message));
  assert.equal(spawnCount, 0);
});

test('健康接口不报告状态路径时按可用处理，不拒绝复用', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-nopath-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const desktopDir = join(folder, 'desktop'), dataDir = join(folder, 'body-data');
  mkdirSync(desktopDir, { recursive: true });
  writeFileSync(join(desktopDir, 'api.json'), JSON.stringify({
    url: 'http://127.0.0.1:39556', token: 'e'.repeat(32),
  }));
  let spawnCount = 0;
  const bridge = createFishPetBridge({
    desktopDir, dataDir, platform: 'win32',
    spawn() { spawnCount++; throw new Error('must not launch another instance'); },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() { return { ready: true, pid: 41556 }; } };
      if (url.endsWith('/tools')) return { ok: true, async json() { return []; } };
      throw new Error('unexpected path');
    },
  });

  assert.equal((await bridge.tools()).length, 0);
  assert.equal(spawnCount, 0);
});

test('桌宠诊断日志超过 128 KB 时保留尾部并继续追加', t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-log-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const log = join(folder, 'fishpet.log');
  const rows = Array.from({ length: 10_000 }, (_, i) => `old-row-${i}\n`);
  rows.push('last-old-row\n');
  writeFileSync(log, rows.join(''));

  appendFishPetLog(folder, 'build-missing', 'tail marker');
  const result = readFileSync(log, 'utf8');
  assert.ok(Buffer.byteLength(result, 'utf8') <= 128 * 1024);
  assert.match(result, /last-old-row/);
  assert.match(result, /build-missing tail marker/);
});

test('自动构建按源码与两个产物的修改时间判断，并忽略生成目录', t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-mtime-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const newer = buildFixture(folder, { sourceTime: 1_800_000_000, petTime: 1_700_000_000, rendererTime: 1_810_000_000 });
  const generated = join(newer.desktopDir, 'src', 'FishPet', 'obj', 'generated.cs');
  const rendererBuild = join(newer.desktopDir, 'renderer', 'build', 'new.cpp');
  mkdirSync(join(generated, '..'), { recursive: true });
  mkdirSync(join(rendererBuild, '..'), { recursive: true });
  writeFileSync(generated, '// generated'); utimesSync(generated, 1_900_000_000, 1_900_000_000);
  writeFileSync(rendererBuild, '// generated'); utimesSync(rendererBuild, 1_900_000_000, 1_900_000_000);
  assert.equal(fishpetNeedsRebuild(newer.desktopDir), true, 'a source newer than either artifact requests a rebuild');

  const current = buildFixture(join(folder, 'current'), {
    sourceTime: 1_700_000_000, petTime: 1_810_000_000, rendererTime: 1_820_000_000,
  });
  assert.equal(fishpetNeedsRebuild(current.desktopDir), false);

  const missing = buildFixture(join(folder, 'missing'));
  rmSync(missing.pet);
  assert.equal(fishpetNeedsRebuild(missing.desktopDir), true, 'missing executable requests a rebuild');
});

test('产物比源码新时不构建，也不写 rebuild 日志', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-current-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder, {
    sourceTime: 1_700_000_000, petTime: 1_810_000_000, rendererTime: 1_820_000_000,
  });
  let builds = 0, stops = 0;
  const result = await ensureFishPetBuilt({
    ...fixture, platform: 'win32',
    stopExistingPet: async () => { stops++; return true; },
    spawn() { builds++; throw new Error('should stay idle'); },
  });
  assert.equal(result.status, 'current');
  assert.equal(builds, 0);
  assert.equal(stops, 0);
  assert.equal(existsSync(join(fixture.dataDir, 'fishpet.log')), false);
});

test('构建超时会结束进程树、记录超时并使用默认十分钟上限', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-timeout-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder);
  let command, killedPid;
  const resultPromise = ensureFishPetBuilt({
    ...fixture, platform: 'win32', timeoutMs: 25,
    stopExistingPet: async () => true,
    spawn(file, args, options) {
      command = { file, args, options };
      return Object.assign(new EventEmitter(), { pid: 4321, stdout: new PassThrough(), stderr: new PassThrough(), kill() {} });
    },
    async killProcessTree(pid) { killedPid = pid; return true; },
  });
  const result = await resultPromise;
  assert.equal(DEFAULT_FISHPET_BUILD_TIMEOUT_MS, 600_000);
  assert.equal(result.status, 'timeout');
  assert.equal(command.file, 'powershell');
  assert.deepEqual(command.args, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'setup.ps1', '-BuildOnly']);
  assert.equal(command.options.cwd, fixture.desktopDir);
  assert.equal(command.options.windowsHide, true);
  assert.equal(killedPid, 4321);
  assert.match(readFileSync(join(fixture.dataDir, 'fishpet.log'), 'utf8'), /rebuild-timeout/);
});

test('构建日志只保留输出尾部 8 KB', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-output-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder);
  const result = await ensureFishPetBuilt({
    ...fixture, platform: 'win32',
    stopExistingPet: async () => true,
    spawn() {
      return fakeBuildProcess({ stdout: `EARLY_OUTPUT_MARKER${'x'.repeat(12_000)}TAIL_OUTPUT_MARKER` });
    },
  });
  const log = readFileSync(join(fixture.dataDir, 'fishpet.log'), 'utf8');
  const loggedOutput = log.split('输出尾部：')[1]?.trimEnd();
  assert.equal(result.status, 'ok');
  assert.ok(loggedOutput);
  assert.doesNotMatch(loggedOutput, /EARLY_OUTPUT_MARKER/);
  assert.match(loggedOutput, /TAIL_OUTPUT_MARKER/);
  assert.ok(Buffer.byteLength(loggedOutput, 'utf8') <= 8 * 1024);
});

test('优先调用 /quit，接口不支持时用 taskkill；进程仍在就放弃重建', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-stop-before-build-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  const graceful = buildFixture(join(folder, 'graceful'));
  mkdirSync(graceful.desktopDir, { recursive: true });
  writeFileSync(join(graceful.desktopDir, 'api.json'), JSON.stringify({
    url: 'http://127.0.0.1:39555', token: 'i'.repeat(32),
  }));
  let runningGracefully = true, quitRequested = false, forceKilled = false;
  const gracefulBridge = createFishPetBridge({
    ...graceful, platform: 'win32',
    isProcessRunning() { return runningGracefully; },
    async killProcessTree() { forceKilled = true; return false; },
    sleep: async () => { runningGracefully = false; },
    spawn(file) {
      assert.equal(runningGracefully, false);
      if (file === 'powershell') return fakeBuildProcess();
      throw new Error('the test only runs the build step');
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() {
        return { ready: true, bodyStateFile: join(graceful.dataDir, 'state.json'), pid: 4310 };
      } };
      if (url.endsWith('/quit')) {
        quitRequested = true;
        return { ok: true, async json() { return { stopping: true }; } };
      }
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.equal((await gracefulBridge.autoBuild()).status, 'ok');
  assert.equal(quitRequested, true);
  assert.equal(forceKilled, false);

  const successful = buildFixture(join(folder, 'kill-fallback'));
  const apiFile = join(successful.desktopDir, 'api.json');
  mkdirSync(successful.desktopDir, { recursive: true });
  writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token: 'g'.repeat(32) }));
  let running = true, killedPid, buildStartedAfterExit = false;
  const bridge = createFishPetBridge({
    ...successful, platform: 'win32',
    isProcessRunning() { return running; },
    async killProcessTree(pid) { killedPid = pid; running = false; return true; },
    sleep: async () => {},
    spawn(file) {
      if (file === 'powershell') {
        buildStartedAfterExit = !running;
        return fakeBuildProcess();
      }
      throw new Error('the test only runs the build step');
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() {
        return { ready: true, bodyStateFile: join(successful.dataDir, 'state.json'), pid: 4321 };
      } };
      if (url.endsWith('/quit')) return { ok: false, status: 404, async json() { return { error: 'old API' }; } };
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.equal((await bridge.autoBuild()).status, 'ok');
  assert.equal(killedPid, 4321);
  assert.equal(buildStartedAfterExit, true);

  const blocked = buildFixture(join(folder, 'kill-failed'));
  const blockedApi = join(blocked.desktopDir, 'api.json');
  mkdirSync(blocked.desktopDir, { recursive: true });
  writeFileSync(blockedApi, JSON.stringify({ url: 'http://127.0.0.1:39557', token: 'h'.repeat(32) }));
  let attemptedBuild = false;
  const blockedBridge = createFishPetBridge({
    ...blocked, platform: 'win32',
    isProcessRunning() { return true; },
    async killProcessTree() { return false; },
    sleep: async () => {},
    spawn() { attemptedBuild = true; throw new Error('must abandon while the exe is running'); },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() {
        return { ready: true, bodyStateFile: join(blocked.dataDir, 'state.json'), pid: 5432 };
      } };
      if (url.endsWith('/quit')) return { ok: false, status: 404, async json() { return { error: 'old API' }; } };
      throw new Error(`unexpected request ${url}`);
    },
  });
  assert.equal((await blockedBridge.autoBuild()).status, 'failed');
  assert.equal(attemptedBuild, false);
  assert.match(readFileSync(join(blocked.dataDir, 'fishpet.log'), 'utf8'), /rebuild-failed.*未能退出/);
});

test('构建失败保留旧 exe，并继续用旧桌宠启动工具', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-failed-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder), apiFile = join(fixture.desktopDir, 'api.json');
  const stateFile = join(fixture.dataDir, 'state.json');
  const oldExe = readFileSync(fixture.pet);
  let oldExeLaunches = 0;
  const bridge = createFishPetBridge({
    ...fixture, platform: 'win32', fishpetBuildTimeoutMs: 1000,
    spawn(file, args, options) {
      if (file === 'powershell') return fakeBuildProcess({ code: 1, stderr: 'error CS1002: ; expected' });
      oldExeLaunches++;
      writeFileSync(apiFile, JSON.stringify({ url: 'http://127.0.0.1:39556', token: 'f'.repeat(32) }));
      return Object.assign(new EventEmitter(), { unref() {} });
    },
    async fetchImpl(url) {
      if (url.endsWith('/health')) return { ok: true, async json() { return { ready: true, bodyStateFile: stateFile, pid: 4242, port: 39556 }; } };
      if (url.endsWith('/tools')) return { ok: true, async json() { return []; } };
      throw new Error(`unexpected request ${url}`);
    },
  });

  assert.equal((await bridge.autoBuild()).status, 'failed');
  assert.deepEqual(readFileSync(fixture.pet), oldExe);
  assert.deepEqual(await bridge.tools(), []);
  assert.equal(oldExeLaunches, 1, 'the bridge starts the preserved old exe after the build fails');
  const log = readFileSync(join(fixture.dataDir, 'fishpet.log'), 'utf8');
  assert.match(log, /rebuild-failed.*error CS1002/);
});

test('同一进程内并发 attach 共用一次重建', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-shared-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder);
  let releaseStop;
  const stopped = new Promise(resolve => { releaseStop = resolve; });
  let builds = 0;
  const options = {
    ...fixture, platform: 'win32',
    stopExistingPet: () => stopped,
    spawn() { builds++; return fakeBuildProcess(); },
  };
  const first = ensureFishPetBuilt(options);
  const second = ensureFishPetBuilt({ ...options, stopExistingPet: async () => { throw new Error('must share'); } });
  releaseStop(true);
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map(item => item.status), ['ok', 'ok']);
  assert.equal(builds, 1);
});

test('关闭自动构建时完全跳过检查和日志', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-disabled-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder);
  let builds = 0;
  const result = await ensureFishPetBuilt({
    ...fixture, enabled: false, platform: 'win32',
    spawn() { builds++; throw new Error('should not build'); },
  });
  assert.equal(result.status, 'skipped');
  assert.equal(builds, 0);
  assert.equal(existsSync(join(fixture.dataDir, 'fishpet.log')), false);
});

test('工具链缺失会记 unavailable 且当前进程不再重复尝试', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'lanxi-fishpet-build-unavailable-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const fixture = buildFixture(folder);
  let builds = 0;
  const options = {
    ...fixture, platform: 'win32',
    stopExistingPet: async () => true,
    spawn() { builds++; return fakeBuildProcess({ code: 1, stdout: 'BUILD_UNAVAILABLE: 缺少 .NET 10 SDK' }); },
  };
  assert.equal((await ensureFishPetBuilt(options)).status, 'unavailable');
  assert.deepEqual(await ensureFishPetBuilt(options), { status: 'unavailable', cached: true });
  assert.equal(builds, 1);
  assert.match(readFileSync(join(fixture.dataDir, 'fishpet.log'), 'utf8'), /rebuild-unavailable.*.NET 10 SDK/);
});
