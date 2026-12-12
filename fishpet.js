import { spawn as spawnChild } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url));
const TOOL_PREFIX = 'lanxi_fishpet_';
export const DEFAULT_FISHPET_START_TIMEOUT_MS = 180_000;
export const DEFAULT_FISHPET_BUILD_TIMEOUT_MS = 600_000;
const FISHPET_LOG_LIMIT = 128 * 1024;
const FISHPET_BUILD_OUTPUT_LIMIT = 8 * 1024;
const FISHPET_LOG_DEDUPE_MS = 60_000;
const PANEL_ACTIONS = new Set([
  'set-scale', 'set-appearance', 'pose-from-motion', 'apply-model', 'apply-motion',
  'import-model-zip', 'import-motion-zip',
  'import-voice-zip', 'import-voice-file', 'import-reference',
  'save-speech', 'test-speech',
  'motion-data', 'load-motion', 'save-motion', 'play-motion',
]);
const recentLogEntries = new Map();
let rebuildPromise;
const unavailableBuildDirs = new Set();

function fishPetError(stage, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.stage = stage;
  return error;
}

export function appendFishPetLog(dataDir, stage, message = '') {
  try {
    const file = join(dataDir, 'fishpet.log');
    const normalized = String(message ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    const text = stage.startsWith('rebuild-')
      ? normalized.slice(-9000)
      : normalized.slice(0, 8000);
    const key = `${file}\n${stage}\n${text}`;
    const now = Date.now();
    const alwaysRecord = stage === 'ready' || stage.startsWith('rebuild-');
    if (!alwaysRecord && now - (recentLogEntries.get(key) ?? 0) < FISHPET_LOG_DEDUPE_MS) return;
    if (!alwaysRecord) recentLogEntries.set(key, now);
    for (const [entry, at] of recentLogEntries) {
      if (now - at > FISHPET_LOG_DEDUPE_MS) recentLogEntries.delete(entry);
    }
    if (recentLogEntries.size > 512) recentLogEntries.delete(recentLogEntries.keys().next().value);
    mkdirSync(dataDir, { recursive: true });

    const line = Buffer.from(`${new Date(now).toISOString()} ${stage}${text ? ` ${text}` : ''}\n`, 'utf8');
    let previous = Buffer.alloc(0);
    if (existsSync(file)) previous = readFileSync(file);
    if (previous.length + line.length > FISHPET_LOG_LIMIT) {
      const keep = Math.max(0, FISHPET_LOG_LIMIT - line.length);
      let tail = previous.subarray(Math.max(0, previous.length - keep));
      const boundary = tail.indexOf(0x0a);
      tail = boundary >= 0 ? tail.subarray(boundary + 1) : Buffer.alloc(0);
      writeFileSync(file, Buffer.concat([tail, line]));
    } else {
      appendFileSync(file, line);
    }
  } catch {
    // Diagnostics are best-effort; a full or read-only data directory cannot stop the body plugin.
  }
}

function sourceFiles(desktopDir, readdir = readdirSync) {
  const found = [];
  const visit = folder => {
    let entries;
    try { entries = readdir(folder, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!/^(?:bin|obj|build)$/i.test(entry.name)) visit(path);
      } else if (entry.isFile() && /\.(?:cs|xaml|cpp|h)$/i.test(entry.name)) {
        found.push(path);
      }
    }
  };
  visit(join(desktopDir, 'src'));
  visit(join(desktopDir, 'renderer'));
  found.push(join(desktopDir, 'renderer', 'CMakeLists.txt'));
  found.push(join(desktopDir, 'src', 'FishPet', 'FishPet.csproj'));
  return found;
}

export function fishpetNeedsRebuild(desktopDir, {
  exists = existsSync,
  stat = statSync,
  readdir = readdirSync,
} = {}) {
  const products = [
    join(desktopDir, 'bin', 'FishPet.exe'),
    join(desktopDir, 'renderer', 'build', 'Release', 'l2d-render.exe'),
  ];
  if (products.some(path => !exists(path))) return true;

  const sourceTimes = sourceFiles(desktopDir, readdir)
    .filter(path => exists(path))
    .map(path => stat(path).mtimeMs);
  if (sourceTimes.length === 0) return false;
  const oldestProduct = Math.min(...products.map(path => stat(path).mtimeMs));
  return Math.max(...sourceTimes) > oldestProduct;
}

function defaultKillProcessTree(pid, { spawn = spawnChild, platform = process.platform } = {}) {
  if (!Number.isInteger(Number(pid)) || Number(pid) <= 0) return Promise.resolve(false);
  if (platform !== 'win32') {
    try { process.kill(Number(pid), 'SIGKILL'); return Promise.resolve(true); }
    catch { return Promise.resolve(false); }
  }
  return new Promise(resolve => {
    let child;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), 10_000);
    try {
      child = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      child.once?.('error', () => finish(false));
      child.once?.('close', code => finish(code === 0));
    } catch { finish(false); }
  });
}

function defaultProcessIsRunning(pid) {
  try { process.kill(Number(pid), 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}

function trimOutput(previous, chunk) {
  const combined = Buffer.concat([previous, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))]);
  return combined.length > FISHPET_BUILD_OUTPUT_LIMIT
    ? combined.subarray(combined.length - FISHPET_BUILD_OUTPUT_LIMIT)
    : combined;
}

function runFishPetBuild({
  desktopDir,
  timeoutMs,
  spawn = spawnChild,
  killProcessTree = defaultKillProcessTree,
  platform = process.platform,
}) {
  return new Promise(resolve => {
    let child;
    let output = Buffer.alloc(0);
    let settled = false;
    let timedOut = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...result, output: output.toString('utf8') });
    };
    const timer = setTimeout(async () => {
      timedOut = true;
      try {
        if (child?.pid) await killProcessTree(child.pid);
      } catch { }
      try { child?.kill?.('SIGKILL'); } catch { }
      finish({ timedOut: true, code: null, signal: null });
    }, timeoutMs);

    try {
      child = spawn('powershell', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', 'setup.ps1', '-BuildOnly',
      ], {
        cwd: desktopDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.on?.('data', chunk => { output = trimOutput(output, chunk); });
      child.stderr?.on?.('data', chunk => { output = trimOutput(output, chunk); });
      child.once?.('error', error => finish({ error, code: null, signal: null }));
      child.once?.('close', (code, signal) => {
        if (!timedOut) finish({ code, signal });
      });
    } catch (error) {
      finish({ error, code: null, signal: null });
    }
  });
}

export async function ensureFishPetBuilt({
  desktopDir,
  dataDir,
  enabled = true,
  platform = process.platform,
  timeoutMs = DEFAULT_FISHPET_BUILD_TIMEOUT_MS,
  exists = existsSync,
  stat = statSync,
  readdir = readdirSync,
  spawn = spawnChild,
  killProcessTree = defaultKillProcessTree,
  stopExistingPet = async () => true,
  now = () => Date.now(),
} = {}) {
  if (!enabled || platform !== 'win32') return { status: 'skipped' };
  const directoryKey = resolve(desktopDir).toLowerCase();
  if (unavailableBuildDirs.has(directoryKey)) return { status: 'unavailable', cached: true };
  if (rebuildPromise) return rebuildPromise;

  let required;
  try { required = fishpetNeedsRebuild(desktopDir, { exists, stat, readdir }); }
  catch (error) {
    appendFishPetLog(dataDir, 'rebuild-failed', `无法检查桌宠源码：${error?.message ?? error}`);
    return { status: 'failed', error };
  }
  if (!required) return { status: 'current' };

  const operation = (async () => {
    const startedAt = now();
    const buildTimeoutMs = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Math.max(1, Math.trunc(Number(timeoutMs)))
      : DEFAULT_FISHPET_BUILD_TIMEOUT_MS;
    appendFishPetLog(dataDir, 'rebuild-start', '源码比产物新，开始重编译');
    let stopped = false;
    try { stopped = await stopExistingPet(); }
    catch { stopped = false; }
    if (!stopped) {
      const message = '现有桌宠未能退出，已放弃本次重建，继续使用旧版本';
      appendFishPetLog(dataDir, 'rebuild-failed', message);
      return { status: 'failed', message };
    }

    const build = await runFishPetBuild({
      desktopDir,
      timeoutMs: buildTimeoutMs,
      spawn,
      killProcessTree: pid => killProcessTree(pid, { spawn, platform }),
      platform,
    });
    const elapsed = Math.max(0, (now() - startedAt) / 1000).toFixed(1);
    const details = build.output ? ` 输出尾部：${build.output}` : '';
    if (build.timedOut) {
      appendFishPetLog(dataDir, 'rebuild-timeout', `超过 ${(buildTimeoutMs / 1000).toFixed(1)} 秒；已结束构建进程树。${details}`);
      return { status: 'timeout', output: build.output };
    }

    const unavailable = build.error?.code === 'ENOENT' || /BUILD_UNAVAILABLE:/i.test(build.output);
    if (unavailable) {
      unavailableBuildDirs.add(directoryKey);
      const reason = build.error?.code === 'ENOENT'
        ? `缺少 PowerShell：${build.error.message}`
        : build.output.match(/BUILD_UNAVAILABLE:[^\r\n]*/i)?.[0] ?? '构建所需工具链缺失';
      appendFishPetLog(dataDir, 'rebuild-unavailable', `${reason}${details}`);
      return { status: 'unavailable', output: build.output };
    }
    if (build.error || build.code !== 0) {
      appendFishPetLog(dataDir, 'rebuild-failed',
        `构建退出码 ${build.code ?? '未知'}${build.error ? `：${build.error.message}` : ''}${details}`);
      return { status: 'failed', output: build.output, error: build.error };
    }

    appendFishPetLog(dataDir, 'rebuild-ok', `耗时 ${elapsed}s${details}`);
    return { status: 'ok', output: build.output };
  })();
  rebuildPromise = operation.finally(() => { rebuildPromise = undefined; });
  return rebuildPromise;
}

export function fishpetToolName(name) {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(name)) {
    throw new Error('桌宠工具名称无效');
  }
  return TOOL_PREFIX + name;
}

function apiConfig(file, read = readFileSync) {
  let contents;
  try { contents = read(file, 'utf8'); }
  catch (error) {
    if (error?.code === 'ENOENT') throw fishPetError('api-not-ready', '桌宠接口尚未写入 api.json', error);
    throw fishPetError('api-invalid', `桌宠本机接口配置读取失败：${error?.message ?? error}`, error);
  }
  let value;
  try { value = JSON.parse(contents); }
  catch (error) { throw fishPetError('api-invalid', `桌宠本机接口配置不是有效 JSON：${error.message}`, error); }
  let url;
  try { url = new URL(value?.url); }
  catch (error) { throw fishPetError('api-invalid', `桌宠本机接口地址无效：${error.message}`, error); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
    url.username || url.password || url.search || url.hash ||
    typeof value?.token !== 'string' || value.token.length < 16 || /[\r\n]/.test(value.token)) {
    throw fishPetError('api-invalid', '桌宠本机接口配置无效');
  }
  return { url: url.origin, token: value.token };
}

function contentBlocks(value) {
  if (Array.isArray(value?.content)) {
    return value.content.filter(block =>
      block && block.type === 'text' && typeof block.text === 'string' ||
      block && block.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string');
  }
  if (value?.error && typeof value.error === 'string') return [{ type: 'text', text: value.error }];
  return [{ type: 'text', text: JSON.stringify(value) }];
}

export function fishpetTool(definition, bridge, isAllowed) {
  const toolName = fishpetToolName(definition.name);
  return {
    name: toolName,
    description: `${definition.description}（已并入鱼的身体；调用工具名 ${toolName}。）`,
    parameters: definition.inputSchema,
    output: {
      schema: {
        type: 'object',
        properties: { payload: { type: 'string' } },
        required: ['payload'],
        additionalProperties: false,
      },
      render: (_args, result) => {
        try { return contentBlocks(JSON.parse(result.payload)); }
        catch { return [{ type: 'text', text: '桌宠返回内容暂时无法读取。' }]; }
      },
    },
    execute: async (args, execution) => {
      if (!isAllowed(execution)) {
        return { payload: JSON.stringify({ isError: true, content: [{ type: 'text', text: '当前工作区没有使用桌宠的权限。' }] }) };
      }
      try { return { payload: JSON.stringify(await bridge.call(definition.name, args)) }; }
      catch { return { payload: JSON.stringify({ isError: true, content: [{ type: 'text', text: '桌宠暂时连不上；稍后再试一次。' }] }) }; }
    },
  };
}

export function createFishPetBridge({
  desktopDir = join(PLUGIN_ROOT, 'desktop'),
  dataDir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'lanxi-body'),
  emotionStateFile = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'emotion', 'state.json'),
  fishpetStartTimeoutMs = DEFAULT_FISHPET_START_TIMEOUT_MS,
  fishpetAutoBuild = true,
  fishpetBuildTimeoutMs = DEFAULT_FISHPET_BUILD_TIMEOUT_MS,
  platform = process.platform,
  exists = existsSync,
  read = readFileSync,
  stat = statSync,
  readdir = readdirSync,
  spawn = spawnChild,
  killProcessTree = defaultKillProcessTree,
  isProcessRunning = defaultProcessIsRunning,
  fetchImpl = globalThis.fetch,
  timeoutSignal = ms => AbortSignal.timeout(ms),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = () => Date.now(),
} = {}) {
  const executable = join(desktopDir, 'bin', 'FishPet.exe');
  const apiFile = join(desktopDir, 'api.json');
  const startTimeoutMs = Number.isFinite(Number(fishpetStartTimeoutMs)) && Number(fishpetStartTimeoutMs) > 0
    ? Math.max(1, Math.trunc(Number(fishpetStartTimeoutMs)))
    : DEFAULT_FISHPET_START_TIMEOUT_MS;
  let starting;
  let building;
  let keepalive;
  let lastHealth;
  let startupError;

  function readApi() { return apiConfig(apiFile, read); }

  async function request(path, { method = 'GET', body, timeoutMs = 5000, api = readApi() } = {}) {
    let response;
    try {
      response = await fetchImpl(api.url + path, {
        method,
        headers: {
          authorization: `Bearer ${api.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: timeoutSignal(timeoutMs),
      });
    } catch (error) { throw fishPetError('api-unavailable', `桌宠本机接口请求失败：${error?.message ?? error}`, error); }
    let value;
    try { value = await response.json(); }
    catch (error) { throw fishPetError('api-invalid', `桌宠本机接口返回了无效内容：${error?.message ?? error}`, error); }
    if (!response.ok) throw fishPetError('api-unavailable', value?.error || `桌宠本机接口返回 HTTP ${response.status}`);
    return value;
  }

  function statePathMatches(reportedPath) {
    if (typeof reportedPath !== 'string' || !reportedPath.trim()) return false;
    const expected = resolve(dataDir, 'state.json');
    const reported = resolve(reportedPath);
    return platform === 'win32'
      ? expected.toLowerCase() === reported.toLowerCase()
      : expected === reported;
  }

  async function inspectHealth() {
    let api;
    try { api = readApi(); }
    catch (error) {
      return { status: error.stage === 'api-invalid' ? 'invalid' : 'pending', error };
    }
    let health;
    try { health = await request('/health', { api }); }
    catch (error) { return { status: error.stage === 'api-invalid' ? 'invalid' : 'pending', error }; }
    if (health?.ready !== true) return { status: 'pending', health, api };
    const reportedState = health.bodyStateFile;
    // 旧版桌宠的 /health 不报告身体状态路径。无法核验时按可用处理：
    // 否则一个还活着的旧实例会让整套桌宠工具静默消失。真报告了且不一致才拒。
    if (typeof reportedState === 'string' && reportedState.trim() && !statePathMatches(reportedState)) {
      return {
        status: 'mismatch', health, api,
        error: fishPetError('state-mismatch', `桌宠已有实例连接到不同的身体状态文件：${reportedState}`),
      };
    }
    return { status: 'ready', health, api };
  }

  function launch() {
    if (platform !== 'win32') throw fishPetError('spawn-failed', 'Live2D 桌宠目前只支持 Windows');
    if (!exists(executable)) {
      throw fishPetError('build-missing', `Live2D 桌宠尚未构建，未找到 ${executable}；请运行 desktop/setup.ps1`);
    }
    const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
    const args = [
      '--body-state', join(dataDir, 'state.json'),
      '--emotion-state', emotionStateFile || join(dshHome, 'emotion', 'state.json'),
      '--parent-pid', String(process.pid),
    ];
    try {
      const child = spawn(executable, args, {
        cwd: desktopDir,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: process.env,
      });
      child.once?.('error', error => {
        startupError = fishPetError('spawn-failed', `Live2D 桌宠进程没能启动：${error?.message ?? error}`, error);
      });
      child.once?.('exit', (code, signal) => {
        if (code !== 0 || signal) {
          startupError = fishPetError('spawn-failed', `Live2D 桌宠在接口就绪前退出（code=${code ?? 'null'} signal=${signal ?? 'null'}）`);
        }
      });
      child.unref?.();
    } catch (error) {
      throw fishPetError('spawn-failed', `Live2D 桌宠没能启动：${error?.message ?? error}`, error);
    }
  }

  function acceptReady(status) {
    lastHealth = { ...status.health, api: status.api };
    return true;
  }

  async function stopExistingPet() {
    const status = await inspectHealth();
    if (!status.health) return true;
    const pid = Number(status.health.pid);
    let quitRequested = false;
    try {
      await request('/quit', { method: 'POST', body: {}, api: status.api, timeoutMs: 2000 });
      quitRequested = true;
    } catch { }

    if (Number.isInteger(pid) && pid > 0) {
      if (quitRequested) {
        for (let waited = 0; waited < 5000; waited += 100) {
          if (!isProcessRunning(pid)) return true;
          await sleep(100);
        }
      }
      if (!isProcessRunning(pid)) return true;
      try { await killProcessTree(pid, { spawn, platform }); } catch { }
      for (let waited = 0; waited < 2000; waited += 100) {
        if (!isProcessRunning(pid)) return true;
        await sleep(100);
      }
      return !isProcessRunning(pid);
    }

    // A health endpoint without a PID can still honor /quit, but there is no safe process to force-kill.
    return quitRequested;
  }

  function autoBuild() {
    if (fishpetAutoBuild === false || platform !== 'win32') return Promise.resolve({ status: 'skipped' });
    if (!building) {
      building = ensureFishPetBuilt({
        desktopDir, dataDir, enabled: true, platform,
        timeoutMs: fishpetBuildTimeoutMs,
        exists, stat, readdir, spawn, killProcessTree,
        now,
        stopExistingPet,
      }).finally(() => { building = undefined; });
    }
    return building;
  }

  async function startAndWait(initialStatus) {
    if (initialStatus.status === 'ready') return acceptReady(initialStatus);
    if (initialStatus.status === 'mismatch') throw initialStatus.error;
    startupError = undefined;
    launch();
    // The first render may take a while while the local shader cache is prepared.
    const startedAt = now();
    let waited = 0;
    let invalidApi;
    while (waited < startTimeoutMs) {
      const status = await inspectHealth();
      if (status.status === 'ready') return acceptReady(status);
      if (status.status === 'mismatch') throw status.error;
      if (status.status === 'invalid') invalidApi = status.error;
      if (startupError) throw startupError;
      const delay = Math.min(250, startTimeoutMs - waited);
      await sleep(delay);
      waited += delay;
    }
    const finalStatus = await inspectHealth();
    if (finalStatus.status === 'ready') return acceptReady(finalStatus);
    if (finalStatus.status === 'mismatch') throw finalStatus.error;
    if (finalStatus.status === 'invalid') invalidApi = finalStatus.error;
    if (startupError) throw startupError;
    if (invalidApi) throw fishPetError('api-invalid', `${invalidApi.message}；诊断日志：${join(dataDir, 'fishpet.log')}`, invalidApi);
    const elapsedMs = Math.max(waited, now() - startedAt);
    throw fishPetError('timeout',
      `Live2D 桌宠启动超时，已等待 ${(elapsedMs / 1000).toFixed(1)} 秒；诊断日志：${join(dataDir, 'fishpet.log')}`);
  }

  async function ready() {
    if (building) await building;
    const initialStatus = await inspectHealth();
    if (initialStatus.status === 'ready') {
      acceptReady(initialStatus);
      return;
    }
    if (initialStatus.status === 'mismatch') throw initialStatus.error;
    if (!starting) {
      starting = startAndWait(initialStatus).finally(() => { starting = undefined; });
    }
    await starting;
  }

  async function tools() {
    await ready();
    const value = await request('/tools');
    if (!Array.isArray(value) || value.some(item =>
      !item || typeof item.name !== 'string' || typeof item.description !== 'string' ||
      !item.inputSchema || item.inputSchema.type !== 'object')) {
      throw fishPetError('api-invalid', '桌宠工具列表无效');
    }
    return value;
  }

  async function call(name, args) {
    await ready();
    return request('/call/' + encodeURIComponent(name), {
      method: 'POST',
      body: args ?? {},
      // Initial model loading can make local speech synthesis take over a minute.
      timeoutMs: name === 'say' ? 200_000 : 5000,
    });
  }

  async function panel(action, payload = {}) {
    if (action !== 'state' && !PANEL_ACTIONS.has(action)) throw new Error('桌宠面板操作无效');
    await ready();
    if (action === 'state') return request('/panel/state', { timeoutMs: 15_000 });
    return request('/panel/action', {
      method: 'POST',
      body: { action, payload },
      timeoutMs: action.startsWith('import-') ? 30 * 60_000
        : action === 'test-speech' || action === 'save-motion' ? 200_000 : 60_000,
    });
  }

  function keepAlive() {
    if (keepalive) return;
    keepalive = setInterval(() => {
      void inspectHealth().then(status => {
        if (status.status === 'ready') acceptReady(status);
      });
    }, 30_000);
    keepalive.unref?.();
  }

  function stopKeepAlive() {
    if (!keepalive) return;
    clearInterval(keepalive);
    keepalive = undefined;
  }

  return {
    autoBuild, tools, call, panel, keepAlive, stopKeepAlive,
    panelUploadRoot: join(desktopDir, '.panel-imports'),
    connectionInfo() {
      if (!lastHealth) return undefined;
      const port = lastHealth.port ?? Number(new URL(lastHealth.api.url).port);
      return { port, pid: lastHealth.pid };
    },
    logFailure(error) {
      appendFishPetLog(dataDir, error?.stage || 'startup-failed', error?.message ?? String(error));
    },
    get startTimeoutMs() { return startTimeoutMs; },
  };
}

export const FISHPET_PLUGIN_GUIDE =
  '桌面上的 Live2D 身体就是你在这台机器上待着的地方，不是需要时才打开的工具。默认每次回话都用 lanxi_fishpet_say 把话说出来：代码、表格、清单、整段说明仍留在聊天窗口，桌面上只用一两句口语带过；神情和动作按工具说明写进〔〕，说之前先在心里把这几句演一遍。开始做事、做到一半、做完了、或者只是静静待着，都可以顺手给身体一个动作，不用等被叫。身体状态（饿、累、闷、想要）会跟着提示词一起送到你眼前，照着它说话就好，不必等被问，也不用复述数值。';
