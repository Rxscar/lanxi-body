import { join } from 'node:path';
import { atomicJson, locked, readState } from './store.js';

const ACTIVITY_STATUSES = ['completed', 'idle', 'failed'];
const LEGACY_DIRECTIONS = {
  read: '阅读', watch: '看片', daydream: '发呆', write: '写作', organize: '整理', idle: '空过',
};

function dayKey(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cleanText(value, label, max = 400) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\p{N}\u0000-\u001f]/u.test(value)) throw new Error(`${label}必须是一小段不带数字或换行的自然语言`);
  return value.trim().replace(/\{\{/g, '｛｛').replace(/\}\}/g, '｝｝');
}

function cleanActivity(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || /[\u0000-\u001f]/u.test(value)) {
    throw new Error('活动名称请用一小句话，不要留空或换行');
  }
  return value.trim().replace(/\{\{/g, '｛｛').replace(/\}\}/g, '｝｝');
}

function validActivity(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 80 &&
    value.trim() === value && !/[\u0000-\u001f]/u.test(value) && !/\{\{|\}\}/.test(value);
}

export function autonomyActivity(value) {
  if (typeof value?.activity === 'string' && value.activity) return value.activity;
  return LEGACY_DIRECTIONS[value?.direction] ?? '';
}

function withActivity(value) {
  const { direction, ...rest } = value;
  const activity = autonomyActivity(value);
  return activity ? { ...rest, activity } : rest;
}

function validateAutonomy(a) {
  if (a === undefined) return undefined;
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('自主生活状态损坏，保留原文件');
  for (const key of ['day', 'status', 'direction', 'activity', 'memory', 'continuation', 'startedAt', 'endedAt']) if (a[key] !== undefined && typeof a[key] !== 'string') throw new Error('自主生活状态损坏，保留原文件');
  if (a.day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) throw new Error('自主生活日期无效，保留原文件');
  if (a.status !== undefined && !['running', ...ACTIVITY_STATUSES].includes(a.status)) throw new Error('自主生活状态无效，保留原文件');
  if (a.direction !== undefined && a.direction !== null && !Object.hasOwn(LEGACY_DIRECTIONS, a.direction)) throw new Error('自主生活方向无效，保留原文件');
  if (a.activity !== undefined && !validActivity(a.activity)) throw new Error('自主生活活动名称无效，保留原文件');
  for (const key of ['startedAt', 'endedAt']) if (a[key] !== undefined && !Number.isFinite(Date.parse(a[key]))) throw new Error('自主生活时间无效，保留原文件');
  for (const key of ['memory', 'continuation']) if (a[key] !== undefined && (typeof a[key] !== 'string' || a[key].length > 400)) throw new Error('自主生活文字无效，保留原文件');
  for (const key of ['memory', 'continuation']) if (a[key] !== undefined && /[\p{N}\u0000-\u001f]/u.test(a[key])) throw new Error('自主生活文字不应包含数字或换行，保留原文件');
  return a;
}

function validateHistory(history) {
  if (history === undefined) return [];
  if (!Array.isArray(history) || history.some(entry =>
    !entry || typeof entry !== 'object' || Array.isArray(entry) ||
    typeof entry.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.day) ||
    !Number.isFinite(Date.parse(entry.startedAt)) || !Number.isFinite(Date.parse(entry.endedAt)) ||
    !ACTIVITY_STATUSES.includes(entry.status) ||
    (entry.direction !== undefined && entry.direction !== null && !Object.hasOwn(LEGACY_DIRECTIONS, entry.direction)) ||
    (entry.activity !== undefined && !validActivity(entry.activity)) ||
    (entry.activity === undefined && entry.direction === undefined) ||
    (entry.memory !== undefined && (typeof entry.memory !== 'string' || entry.memory.length > 400 || /[\p{N}\u0000-\u001f]/u.test(entry.memory))) ||
    (entry.continuation !== undefined && (typeof entry.continuation !== 'string' || entry.continuation.length > 400 || /[\p{N}\u0000-\u001f]/u.test(entry.continuation)))
  )) throw new Error('自主生活历史损坏，保留原文件');
  return history;
}

export function readAutonomy(dir) {
  const value = validateAutonomy(readState(dir).autonomy);
  return value ? withActivity(value) : null;
}

export function autonomyHistory(state) {
  return validateHistory(state?.autonomyHistory).map(withActivity);
}

// 不替她排班，也不给活动列清单；未完事项续接时沿用她上次写下的活动名。
function chooseActivity(a) {
  if (a?.continuation && a?.direction !== 'idle') return autonomyActivity(a) || undefined;
  return undefined;
}

export function beginAutonomy(dir, now = Date.now(), activity) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir), current = validateAutonomy(s.autonomy), day = dayKey(now);
    if (current?.status === 'running') return { ok: false, reason: 'running', state: current };
    const selectedActivity = activity === undefined ? chooseActivity(current) : cleanActivity(activity);
    const next = {
      day, status: 'running', ...(selectedActivity ? { activity: selectedActivity } : {}),
      continuation: current?.continuation ?? '',
      startedAt: new Date(now).toISOString(),
    };
    s.autonomy = next; atomicJson(file, s); return { ok: true, state: withActivity(next) };
  });
}

export function finishAutonomy(dir, memory, continuation = '', now = Date.now()) {
  const file = join(dir, 'state.json');
  const text = cleanText(memory, '自主生活记忆');
  if (continuation !== '') continuation = cleanText(continuation, '未完成事项');
  return locked(file, () => {
    const s = readState(dir), a = validateAutonomy(s.autonomy);
    if (!a || a.status !== 'running') return { ok: false, reason: 'no-running-session', state: a };
    const legacyIdle = !a.activity && a.direction === 'idle';
    const activity = autonomyActivity(a) || '自己的时间';
    delete a.direction;
    a.activity = activity;
    a.status = legacyIdle ? 'idle' : 'completed';
    a.endedAt = new Date(now).toISOString();
    a.memory = text;
    a.continuation = continuation;
    s.autonomyHistory = [...validateHistory(s.autonomyHistory), {
      day: a.day, activity, status: a.status,
      startedAt: a.startedAt ?? a.endedAt, endedAt: a.endedAt,
      memory: a.memory, ...(a.continuation ? { continuation: a.continuation } : {}),
    }];
    s.autonomy = a; atomicJson(file, s); return { ok: true, state: a };
  });
}

export function failAutonomy(dir, now = Date.now()) {
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const s = readState(dir), a = validateAutonomy(s.autonomy);
    if (!a || a.status !== 'running') return { ok: false, reason: 'no-running-session', state: a };
    const activity = autonomyActivity(a) || '自己的时间';
    delete a.direction;
    a.activity = activity;
    a.status = 'failed';
    a.endedAt = new Date(now).toISOString();
    s.autonomyHistory = [...validateHistory(s.autonomyHistory), {
      day: a.day, activity, status: 'failed',
      startedAt: a.startedAt ?? a.endedAt, endedAt: a.endedAt,
      ...(a.continuation ? { continuation: a.continuation } : {}),
    }];
    s.autonomy = a; atomicJson(file, s); return { ok: true, state: a };
  });
}

export function autonomySummary(a, now = Date.now()) {
  if (!a) return { status: 'never', day: null, activity: null, memory: null, continuation: null };
  return { ...withActivity(a), today: a.day === dayKey(now) };
}
