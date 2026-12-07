// 时间尺度只是内部计算单位；输出永远是感觉，不输出数字或关系评分。
import { computeEnergy, energyStatusLabel, hungerLabel, hungerValue, stuffyLabel, stuffyValue } from './body.js';

export const HOUR = 3600000;
const LIMIT = 72 * HOUR;
// 缺少 lastRestAt 时的回退上限，见 restHoursSince。
const LEGACY_REST_FALLBACK_HOURS = 24;
const iso = n => new Date(n).toISOString();
const ms = value => Date.parse(value);
const age = (at, now) => Math.min(LIMIT, Math.max(0, now - ms(at)));
const latestAt = (...values) => values
  .filter(at => typeof at === 'string' && Number.isFinite(ms(at)))
  .reduce((latest, at) => !latest || ms(at) > ms(latest) ? at : latest, undefined);

export function freshTime(now) {
  const at = iso(now);
  return { startedAt: at, hungerAt: at, companyAt: at, lastCareAt: at, lastRestAt: at, resting: false };
}

export function validateTime(t) {
  // 旧版 fatigueMs/fatigueAt 仍做格式校验以便读取旧文件，但当前倦意只按 body.js 的能量公式计算。
  if (!t || ['startedAt', 'hungerAt', 'companyAt', 'lastCareAt'].some(k => typeof t[k] !== 'string' || !Number.isFinite(ms(t[k]))) ||
    (t.lastRestAt !== undefined && (typeof t.lastRestAt !== 'string' || !Number.isFinite(ms(t.lastRestAt)))) ||
    (t.fatigueAt !== undefined && (typeof t.fatigueAt !== 'string' || !Number.isFinite(ms(t.fatigueAt)))) ||
    (t.fatigueMs !== undefined && (!Number.isFinite(t.fatigueMs) || t.fatigueMs < 0 || t.fatigueMs > LIMIT)) ||
    typeof t.resting !== 'boolean') {
    throw new Error('身体时间状态损坏，保留原文件');
  }
}

export const CARE = ['eat', 'rest', 'wake', 'company'];
export function careTime(t, action, now) {
  if (!CARE.includes(action)) throw new Error('未知身体事件');
  // 系统时钟回拨时不倒退、不重复恢复，也不悄悄改掉历史时间。
  now = Math.max(now, ...['startedAt', 'hungerAt', 'companyAt', 'lastCareAt', 'lastRestAt', 'fatigueAt'].filter(k => t[k] !== undefined).map(k => ms(t[k])));
  const at = iso(now), next = { ...t, lastCareAt: at };
  if (action === 'eat') next.hungerAt = at;
  if (action === 'company') next.companyAt = at;
  if (action === 'rest' && !t.resting) {
    next.resting = true;
  } else if (action === 'wake') {
    // wake 可能是 DSH 离线期间发生的休息结束；不要求之前看见 rest。
    next.resting = false;
    next.lastRestAt = at;
  }
  return next;
}

export function restHoursSince(t, now) {
  if (!t) return 0;
  if (t.resting) return 0;
  // fatigueAt / startedAt 仅作为旧状态文件缺少 lastRestAt 时的兼容回退。
  const at = t.lastRestAt ?? t.fatigueAt ?? t.startedAt;
  const hours = Math.max(0, now - ms(at)) / HOUR;
  // 有 lastRestAt 就照实算；没有时最多只回退一天。
  // 旧文件里的 fatigueAt 可能是十几天前，拿它算满额休息负载会把昼夜曲线永远压到最低档，
  // 正午也判成“能量偏低”，且没有任何一次记录能把它拉回来。
  return t.lastRestAt ? hours : Math.min(LEGACY_REST_FALLBACK_HOURS, hours);
}

export function renderTime(t, now, activityAt) {
  const lines = [];
  const hunger = hungerLabel(hungerValue(t.hungerAt, now));
  if (hunger === '明显饿了') lines.push('胃里空得有点难受，想吃点东西');
  else if (hunger === '有点饿') lines.push('肚子开始空了');
  const tired = energyStatusLabel(computeEnergy(now, restHoursSince(t, now)));
  if (t.resting) lines.push('正在休息');
  else if (tired === '很累') lines.push('倦意压着，想好好歇一会儿');
  else if (tired === '有些倦') lines.push('身子有些沉，开始累了');
  const stuffy = stuffyLabel(stuffyValue(latestAt(t.companyAt, activityAt), now));
  if (stuffy === '很闷，想找点动静') lines.push('很久没有陪伴或做自己的事，有点闷，想找点动静');
  else if (stuffy === '有点闷') lines.push('最近没怎么陪伴或做自己的事，有点闷');
  if (age(t.lastCareAt, now) >= LIMIT) lines.push('很久没管我，先停在这里，别把过去一下子抹平');
  return lines.join('\n');
}

export function timeStatuses(t, now = Date.now(), activityAt) {
  if (!t) return null;
  const stuffy = stuffyLabel(stuffyValue(latestAt(t.companyAt, activityAt), now));
  return {
    hunger: hungerLabel(hungerValue(t.hungerAt, now)),
    fatigue: energyStatusLabel(computeEnergy(now, restHoursSince(t, now))),
    company: stuffy,
  };
}

export function renderResidue(lastFeel, now) {
  if (!lastFeel) return '';
  const elapsed = Math.max(0, now - ms(lastFeel.at));
  const quality = elapsed >= LIMIT ? '很久没管我，但这份感觉还留着，不必当作刚刚发生的事' :
    elapsed >= 12 * HOUR ? '那份感觉淡了些，还留着一点余韵' :
    elapsed >= 4 * HOUR ? '那份感觉正在慢慢淡下去，余温还在' : '那份感觉还留着';
  return `上次留下的感觉：${lastFeel.text}，${quality}。`;
}
