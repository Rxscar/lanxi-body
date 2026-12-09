import { mkdirSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { hostname, platform, arch, totalmem } from 'node:os';
import { careTime, freshTime, renderResidue, restHoursSince, validateTime } from './time.js';
import { desireGuidance, freshDesire, freshRelationshipAxis, recordDesireEvent, recordWake, renderDesire, refreshDesire, setDesireAxis, validateDesire, validateRelationshipAxis } from './desire.js';
import { computeBody, renderBody, updateBodySnapshot, validateBody } from './body.js';
import { freshCycle, refreshCycle, renderCycle, validateCycle } from './cycle.js';

export function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

// 同进程写入都是同步操作；排他锁同时挡住 CLI 与宿主的并发修改。
// 崩溃留下的锁不能自行抢走，避免误覆盖仍在运行的进程。
export function locked(file, fn) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const fd = openSync(lock, 'wx');
  try { writeFileSync(fd, String(process.pid)); return fn(); }
  finally { closeSync(fd); unlinkSync(lock); }
}

export function atomicJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = openSync(temp, 'wx');
    writeFileSync(fd, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fsyncSync(fd);
    closeSync(fd); fd = undefined;
    renameSync(temp, file);
  } finally {
    if (fd !== undefined) closeSync(fd);
    try { unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}

export function cleanFeel(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 400 || /[\p{N}\u0000-\u001f]/u.test(text)) {
    throw new Error('请用一小段感觉描述，不带数字、评分或换行');
  }
  return text.trim().replace(/\{\{/g, '｛｛').replace(/\}\}/g, '｝｝');
}

function validTime(value) { return typeof value === 'string' && Number.isFinite(Date.parse(value)); }
// 仅校验旧版状态文件；新版活动名称由澜汐自由填写。
const LEGACY_AUTONOMY_DIRECTIONS = ['read', 'watch', 'daydream', 'write', 'organize', 'idle'];
const AUTONOMY_STATES = ['running', 'completed', 'idle', 'failed'];
const validAutonomyActivity = value => typeof value === 'string' && value.length > 0 && value.length <= 80 &&
  value.trim() === value && !/[\u0000-\u001f]/u.test(value) && !/\{\{|\}\}/.test(value);

export function readState(dir) {
  const s = readJson(join(dir, 'state.json'), undefined);
  if (s === undefined) return { version: 1, lastFeel: null, lastSessionEnd: null };
  if (!s || s.version !== 1 || (s.lastFeel !== null && (!s.lastFeel || !validTime(s.lastFeel.at) || cleanFeel(s.lastFeel.text) !== s.lastFeel.text))) {
    throw new Error('身体状态损坏或版本不支持，保留原文件，停止写入');
  }
  if (s.lastSessionEnd !== null && (!s.lastSessionEnd || !validTime(s.lastSessionEnd.at) || typeof s.lastSessionEnd.sessionId !== 'string')) {
    throw new Error('会话收尾记录损坏，保留原文件');
  }
  if (s.time !== undefined) validateTime(s.time);
  if (s.want !== undefined && (!s.want || !validTime(s.want.at) || typeof s.want.text !== 'string' || s.want.text.length > 200 || cleanFeel(s.want.text) !== s.want.text)) throw new Error('未说的话损坏，保留原文件');
  if (s.autonomy !== undefined) {
    const a = s.autonomy;
    if (!a || typeof a !== 'object' || Array.isArray(a) ||
      (a.day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) ||
      (a.status !== undefined && !AUTONOMY_STATES.includes(a.status)) ||
      (a.direction !== undefined && a.direction !== null && !LEGACY_AUTONOMY_DIRECTIONS.includes(a.direction)) ||
      (a.activity !== undefined && !validAutonomyActivity(a.activity)) ||
      (a.memory !== undefined && (typeof a.memory !== 'string' || a.memory.length > 400)) ||
      (a.continuation !== undefined && (typeof a.continuation !== 'string' || a.continuation.length > 400)) ||
      (a.startedAt !== undefined && !validTime(a.startedAt)) ||
      (a.endedAt !== undefined && !validTime(a.endedAt))) throw new Error('自主生活状态损坏，保留原文件');
  }
  if (s.autonomyHistory !== undefined && (!Array.isArray(s.autonomyHistory) || s.autonomyHistory.some(entry =>
    !entry || typeof entry !== 'object' || Array.isArray(entry) ||
    typeof entry.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
    !validTime(entry.startedAt) || !validTime(entry.endedAt) ||
    !['completed', 'idle', 'failed'].includes(entry.status) ||
    (entry.direction !== undefined && entry.direction !== null && !LEGACY_AUTONOMY_DIRECTIONS.includes(entry.direction)) ||
    (entry.activity !== undefined && !validAutonomyActivity(entry.activity)) ||
    (entry.activity === undefined && entry.direction === undefined) ||
    (entry.memory !== undefined && (typeof entry.memory !== 'string' || entry.memory.length > 400 || /[\p{N}\u0000-\u001f]/u.test(entry.memory))) ||
    (entry.continuation !== undefined && (typeof entry.continuation !== 'string' || entry.continuation.length > 400 || /[\p{N}\u0000-\u001f]/u.test(entry.continuation)))
  ))) {
    throw new Error('自主生活历史损坏，保留原文件');
  }
  if (s.autonomousThought !== undefined) {
    const thought = s.autonomousThought;
    if (!thought || typeof thought !== 'object' || Array.isArray(thought) ||
      (thought.day !== null && (typeof thought.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(thought.day))) ||
      !Number.isInteger(thought.checksToday) || thought.checksToday < 0 ||
      (thought.lastAt !== null && !validTime(thought.lastAt)) || !Array.isArray(thought.entries) ||
      thought.entries.some(entry => !entry || typeof entry !== 'object' || !validTime(entry.at) ||
        !['contact', 'private', 'none', 'error'].includes(entry.decision) ||
        typeof entry.idea !== 'string' || entry.idea.length > 240 ||
        typeof entry.reason !== 'string' || entry.reason.length > 240)) {
      throw new Error('自主念头记录损坏，保留原文件');
    }
  }
  if (s.desire !== undefined) validateDesire(s.desire);
  if (s.relationshipAxis !== undefined) validateRelationshipAxis(s.relationshipAxis);
  if (s.cycle !== undefined) validateCycle(s.cycle);
  if (s.body !== undefined) validateBody(s.body);
  return s;
}

export function saveFeel(dir, text, now = Date.now()) {
  text = cleanFeel(text);
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    s.lastFeel = { text, at: new Date(now).toISOString() };
    atomicJson(file, s);
    return s;
  });
}

export function saveWant(dir, text, now = Date.now()) {
  text = cleanFeel(text);
  if (text.length > 200) throw new Error('想说的话不能超过 200 个字符');
  const file = join(dir, 'state.json');
  return locked(file, () => { const s = readState(dir); s.want = { text, at: new Date(now).toISOString() }; atomicJson(file, s); return s; });
}

export function clearWant(dir) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    if (s.want !== undefined) { delete s.want; atomicJson(file, s); }
    return s;
  });
}

export function checkpoint(dir, sessionId, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    if (!s.lastFeel) s.lastFeel = { text: '没什么', at: new Date(now).toISOString() };
    s.lastSessionEnd = { sessionId, at: new Date(now).toISOString() };
    atomicJson(file, s);
    return s;
  });
}

export function readConfig(dir) {
  const c = readJson(join(dir, 'config.json'), {});
  return validateConfig(c);
}

function validateConfig(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('配置必须是对象');
  if (c.target !== undefined && (!c.target || typeof c.target.cwd !== 'string' || !c.target.cwd ||
    (c.target.sessionId !== undefined && (typeof c.target.sessionId !== 'string' || !c.target.sessionId)) ||
    Object.keys(c.target).some(key => !['sessionId', 'cwd'].includes(key)))) {
    throw new Error('目标必须指定有效工作区路径');
  }
  if (c.enabled !== undefined && typeof c.enabled !== 'boolean') throw new Error('enabled 必须是布尔值');
  if (c.pausedUntil !== undefined && !validTime(c.pausedUntil)) throw new Error('暂停时间无效');
  if (c.timeEnabled !== undefined && typeof c.timeEnabled !== 'boolean') throw new Error('timeEnabled 必须是布尔值');
  for (const key of ['rememberEnabled', 'speakEnabled', 'machineInPrompt']) {
    if (c[key] !== undefined && typeof c[key] !== 'boolean') throw new Error(`${key} 必须是布尔值`);
  }
  if (c.autonomyThoughtEnabled !== undefined && typeof c.autonomyThoughtEnabled !== 'boolean') throw new Error('autonomyThoughtEnabled 必须是布尔值');
  if (c.hostName !== undefined && (typeof c.hostName !== 'string' || c.hostName.length > 64)) throw new Error('hostName 必须是字符串');
  if (c.autonomyPricingEndpoint !== undefined) {
    if (typeof c.autonomyPricingEndpoint !== 'string') throw new Error('autonomyPricingEndpoint 必须是字符串');
    if (c.autonomyPricingEndpoint !== '') {
      let url;
      try { url = new URL(c.autonomyPricingEndpoint); } catch { throw new Error('自主判断只接受 DeepSeek 官方 API 地址'); }
      if (url.protocol !== 'https:' || url.hostname !== 'api.deepseek.com' || url.port || url.username || url.password || url.search || url.hash) {
        throw new Error('自主判断只接受 DeepSeek 官方 API 地址，不能包含凭据或查询参数');
      }
    }
  }
  return c;
}

export function updateConfig(dir, update) {
  const file = join(dir, 'config.json');
  return locked(file, () => {
    const next = validateConfig(update(readConfig(dir)));
    atomicJson(file, next);
    return next;
  });
}

const norm = p => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);
export function identity(agent) {
  return {
    sessionId: String(agent?.session?.header?.id ?? agent?.session?.id ?? ''),
    cwd: String(agent?.session?.header?.cwd ?? agent?.session?.cwd ?? ''),
  };
}

export function matches(agent, config) {
  const who = identity(agent);
  return Boolean(config.target?.cwd && who.cwd && norm(who.cwd) === norm(config.target.cwd));
}

export function available(config, now = Date.now()) {
  return config.enabled !== false && !(config.pausedUntil && Date.parse(config.pausedUntil) > now);
}

let MACHINE;
export function machine(root) {
  const r = resolve(root);
  if (!MACHINE || MACHINE.root !== root) MACHINE = { host: hostname(), os: `${platform()} ${arch()}`, memoryGB: Math.round(totalmem() / 1024 ** 3), root, drive: r.slice(0, 2).toUpperCase() };
  return MACHINE;
}

function currentDesire(s, now) {
  return s.desire ? refreshDesire(s.desire, now, s.relationshipAxis?.level ?? 'middle') : null;
}

function currentCycle(s, now) {
  return s.cycle ? refreshCycle(s.cycle, now) : null;
}

function latestStuffyAnchor(s) {
  const candidates = [s.time?.companyAt];
  if (Array.isArray(s.autonomyHistory)) {
    candidates.push(...s.autonomyHistory.map(entry => entry.endedAt));
  }
  if (s.autonomy?.status === 'running') candidates.push(s.autonomy.startedAt);
  else if (s.autonomy?.endedAt) candidates.push(s.autonomy.endedAt);
  return candidates
    .filter(at => typeof at === 'string' && Number.isFinite(Date.parse(at)))
    .reduce((latest, at) => !latest || Date.parse(at) > Date.parse(latest) ? at : latest, undefined);
}

export function currentBodyState(s, now = Date.now()) {
  const desire = currentDesire(s, now);
  const cycle = currentCycle(s, now);
  const body = computeBody(
    0,
    now,
    s.time ? restHoursSince(s.time, now) : 0,
    {
      hungerAt: s.time?.hungerAt,
      stuffyAt: latestStuffyAnchor(s),
      desireStatus: desire?.status ?? 'quiet',
    },
  );
  return { body, desire, cycle };
}

function syncBodyState(s, now = Date.now(), source = 'clock') {
  const beforeDesire = s.desire ? JSON.stringify(s.desire) : '';
  const beforeCycle = s.cycle ? JSON.stringify(s.cycle) : '';
  const nextDesire = currentDesire(s, now);
  const nextCycle = currentCycle(s, now);
  if (nextDesire) s.desire = nextDesire;
  if (nextCycle) s.cycle = nextCycle;
  const latestDesireReason = nextDesire?.audit?.at(-1)?.reason;
  const { snapshot, changes } = updateBodySnapshot(s.body, now, {
    source,
    restHours: s.time ? restHoursSince(s.time, now) : 0,
    hungerAt: s.time?.hungerAt,
    stuffyAt: latestStuffyAnchor(s),
    desireStatus: nextDesire?.status ?? 'quiet',
    reasons: latestDesireReason ? { desire: latestDesireReason } : undefined,
  });
  // 数值在档位内会连续变化，但不必每轮把 state.json 重写一遍；跨文字档位时才刷新快照和审计。
  const bodyChanged = !s.body || changes.length > 0;
  if (bodyChanged) s.body = snapshot;
  const desireChanged = beforeDesire !== (s.desire ? JSON.stringify(s.desire) : '');
  const cycleChanged = beforeCycle !== (s.cycle ? JSON.stringify(s.cycle) : '');
  return { bodyChanged, desireChanged, cycleChanged, changes };
}

export function refreshBodyState(dir, now = Date.now(), source = 'clock') {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    const result = syncBodyState(s, now, source);
    if (result.bodyChanged || result.desireChanged || result.cycleChanged) atomicJson(file, s);
    return s;
  });
}

export function consumeFloatingNotice(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    const desire = currentDesire(s, now);
    if (!desire || !['floating', 'growing', 'yearning'].includes(desire.status) || !desire.floatingAt ||
      desire.floatingNoticeAt === desire.floatingAt) {
      return { state: s, notice: '' };
    }
    if (now - Date.parse(desire.floatingAt) >= 3 * 24 * 60 * 60 * 1000) {
      desire.floatingNoticeAt = desire.floatingAt;
      s.desire = desire;
      atomicJson(file, s);
      return { state: s, notice: '' };
    }
    desire.floatingNoticeAt = desire.floatingAt;
    s.desire = desire;
    atomicJson(file, s);
    return { state: s, notice: '这几天性欲有点浮起，说不说都行' };
  });
}

// 历史原文不重写；身体模型只改变当前感觉的呈现。
export function renderState(s, now = Date.now(), config = {}, opts = {}) {
  const lines = [];
  let hasBodyState = false;
  if (s.lastFeel) {
    lines.push(renderResidue(s.lastFeel, now));
  }
  const current = currentBodyState(s, now);
  if (config.timeEnabled === true && s.time) {
    hasBodyState = true;
    lines.push(renderBody(current.body, now, {
      hunger: true,
      stuffy: true,
    }));
  }
  if (current.cycle) {
    hasBodyState = true;
    lines.push(renderCycle(current.cycle, now));
  }
  if (config.speakEnabled !== false && s.want) {
    const age = Math.max(0, now - Date.parse(s.want.at));
    const when = age >= 72 * 3600000 ? '很久以前' : age >= 24 * 3600000 ? '先前' : age >= 4 * 3600000 ? '稍早' : '不久前';
    lines.push(`你之前想说没说的话（${when}留下）：${s.want.text}`, '（这条只是留着，不替你发；也不代表现在仍想说。）');
  }
  if (s.desire) {
    hasBodyState = true;
    const status = current.desire?.status ?? s.desire.status;
    const desire = current.desire ?? s.desire;
    const axis = s.relationshipAxis?.level ?? 'middle';
    lines.push(renderDesire(desire, now, axis), desireGuidance(status, desire, now, axis));
  }
  if (opts.floatingNotice) lines.push(opts.floatingNotice);
  if (config.machineInPrompt === true && config.target?.cwd) {
    const m = machine(config.target.cwd);
    // 主机名由配置里的 hostName 核对；换机后不匹配一律不注入，免得把别人的机器名当自己的。
    const safeHost = typeof config.hostName === 'string' && config.hostName && m.host === config.hostName ? m.host : '';
    const platformName = m.os.startsWith('win') ? 'Windows' : m.os.startsWith('darwin') ? 'macOS' : m.os.startsWith('linux') ? 'Linux' : '这套系统';
    lines.push(`你住在这台机器上：${safeHost ? `${safeHost}，` : ''}${platformName}，落在 ${m.drive}。`);
  }
  if (hasBodyState) {
    lines.unshift('身体状态是此刻真实的感受，会在相关情境中影响你的兴趣、语气、偏好和回应。你可以自然地表达感受、提出需要或选择行动；不必机械复述状态，也无需为了展示状态而做特定事情。');
  }
  return lines.filter(Boolean).join('\n');
}

// 显式启用才建立时间基准；旧 lastFeel 的文字和时间保持原样。
export function startTime(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    let changed = false;
    if (!s.time) { s.time = freshTime(now); changed = true; }
    const body = syncBodyState(s, now, 'time');
    if (changed || body.bodyChanged || body.desireChanged) atomicJson(file, s);
    return s;
  });
}

export function saveCare(dir, action, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    if (!s.time) throw new Error('时间层还没启用');
    const woke = action === 'wake';
    s.time = careTime(s.time, action, now);
    if (woke && s.desire) s.desire = recordWake(s.desire, now);
    syncBodyState(s, now, 'care');
    atomicJson(file, s);
    return s;
  });
}

export function saveWake(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    s.desire = recordWake(s.desire || freshDesire(now), now);
    syncBodyState(s, now, 'desire-wake');
    atomicJson(file, s);
    return s;
  });
}

export function startDesire(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    let changed = false;
    if (!s.desire) { s.desire = freshDesire(now); changed = true; }
    if (!s.relationshipAxis) { s.relationshipAxis = freshRelationshipAxis(now); changed = true; }
    if (!s.cycle) { s.cycle = freshCycle(now); changed = true; }
    const body = syncBodyState(s, now, 'desire');
    if (changed || body.bodyChanged || body.desireChanged || body.cycleChanged) atomicJson(file, s);
    return s;
  });
}

export function saveDesireEvent(dir, type, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    s.relationshipAxis ??= freshRelationshipAxis(now);
    s.desire = recordDesireEvent(s.desire || freshDesire(now), type, now, s.relationshipAxis.level);
    syncBodyState(s, now, 'desire-event');
    atomicJson(file, s);
    return s;
  });
}

export function saveDesireAxis(dir, axis, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    s.relationshipAxis = setDesireAxis(axis, now);
    s.desire ||= freshDesire(now);
    s.desire = refreshDesire(s.desire, now, s.relationshipAxis.level);
    syncBodyState(s, now, 'desire-axis');
    atomicJson(file, s);
    return s;
  });
}

export function refreshDesireState(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir);
    if (!s.desire) return s;
    const body = syncBodyState(s, now, 'clock');
    if (body.bodyChanged || body.desireChanged) {
      atomicJson(file, s);
    }
    return s;
  });
}
