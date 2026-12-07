import { libidoCycleFor, libidoCycleLine } from './libidoCycle.js';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const EVENT_WINDOW = 30 * DAY;
const MAX_EVENTS = 180;
const MAX_AUDIT = 120;
export const DESIRE_BASELINE = 12;

export const DESIRE_EVENTS = [
  'serious_reply', 'private_talk', 'transactional', 'asked_to_stay', 'request_granted',
  'flirt', 'intimacy_expression',
];
const SYSTEM_EVENTS = ['wake_decay', 'wake_rebound'];
export const AXIS_LEVELS = ['low', 'middle', 'high'];

// 权重只表示身体性欲的变化方向；亲密回应和调情较轻，明确亲密表达较强，事务与安抚可使强度回落。
const EVENT_POINTS = {
  intimacy_expression: 3,
  flirt: 1,
  serious_reply: 1,
  transactional: -1,
  private_talk: -2,
  asked_to_stay: -2,
  request_granted: -2,
};
const iso = value => new Date(value).toISOString();
const validAt = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const localDay = at => new Date(Date.parse(at) + 8 * HOUR).toISOString().slice(0, 10);
const clamp = value => Math.min(100, Math.max(0, value));

export function freshDesire(now = Date.now()) {
  const at = iso(now);
  return {
    status: 'quiet',
    startedAt: at,
    events: [],
    audit: [],
    lastTransitionAt: at,
  };
}

export function freshRelationshipAxis(now = Date.now()) {
  return { level: 'middle', updatedAt: iso(now) };
}

export function validateRelationshipAxis(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !AXIS_LEVELS.includes(value.level) || !validAt(value.updatedAt)) {
    throw new Error('关系侧亲近度记录损坏，保留原文件');
  }
}

export function validateDesire(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !['quiet', 'floating', 'growing', 'yearning', 'settled'].includes(value.status) ||
    !validAt(value.startedAt) ||
    (value.floatingAt !== undefined && !validAt(value.floatingAt)) ||
    (value.floatingNoticeAt !== undefined && !validAt(value.floatingNoticeAt)) ||
    !Array.isArray(value.events) || value.events.length > MAX_EVENTS ||
    value.events.some(event => !event || ![...DESIRE_EVENTS, ...SYSTEM_EVENTS].includes(event.type) || !validAt(event.at) ||
      (SYSTEM_EVENTS.includes(event.type) && (!Number.isInteger(event.points) || event.points < -100 || event.points > 100)) ||
      (event.type !== 'wake_decay' && event.type !== 'wake_rebound' && event.points !== undefined)) ||
    !Array.isArray(value.audit) || value.audit.length > MAX_AUDIT ||
    value.audit.some(item => !item || !['rise', 'deepen', 'settle', 'quiet'].includes(item.transition) ||
      !validAt(item.at) || typeof item.reason !== 'string' || item.reason.length > 80) ||
    (value.stimulation !== undefined && (!Number.isFinite(value.stimulation) || value.stimulation < 0 || value.stimulation > 1)) ||
    (value.stimulationAt !== undefined && !validAt(value.stimulationAt)) ||
    (value.wake !== undefined && (!value.wake || typeof value.wake !== 'object' || Array.isArray(value.wake) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.wake.day) || !validAt(value.wake.at) ||
      !validAt(value.wake.reboundAt) || !Number.isInteger(value.wake.reboundPoints) ||
      value.wake.reboundPoints < 0 || value.wake.reboundPoints > 100 ||
      typeof value.wake.done !== 'boolean' || !Number.isFinite(value.wake.keepRatio) ||
      value.wake.keepRatio < 0.1 || value.wake.keepRatio > 0.2 ||
      !Number.isFinite(value.wake.reboundRatio) || value.wake.reboundRatio < 0.2 || value.wake.reboundRatio > 0.35)) ||
    !validAt(value.lastTransitionAt)) {
    throw new Error('性欲维度记录损坏，保留原文件');
  }
}

function eventTimes(d) {
  const find = type => [...d.events].reverse().find(event => event.type === type)?.at;
  return {
    serious: find('serious_reply'),
    private: find('private_talk'),
    transactional: find('transactional'),
    stayed: find('asked_to_stay'),
    granted: find('request_granted'),
  };
}

function riseTrigger(d, now, axis) {
  const times = eventTimes(d);
  const lastRelief = [times.private, times.stayed, times.granted]
    .filter(Boolean).map(Date.parse).reduce((max, at) => Math.max(max, at), Date.parse(d.startedAt));
  const cooldown = d.status === 'settled' ? 36 * HOUR : 0;
  if (now - lastRelief < cooldown) return null;
  const baseDays = axis === 'low' ? 4 : axis === 'high' ? 2 : 3;
  // 发情期采用两倍速度：时间触发所需间隔减半，与事件增长和档位变化保持同一幅度。
  const threshold = baseDays * DAY / (libidoCycleFor(now).active ? 2 : 1);
  if (times.serious && now - Date.parse(times.serious) >= threshold) {
    return { at: Date.parse(times.serious) + threshold, reason: '认真回应间隔较久，性欲自然浮起' };
  }
  if (times.stayed && now - Date.parse(times.stayed) >= Math.max(threshold, 3 * DAY)) {
    return { at: Date.parse(times.stayed) + Math.max(threshold, 3 * DAY), reason: '被留下的约定已久未续，性欲自然浮起' };
  }
  const privateAt = times.private ? Date.parse(times.private) : Date.parse(d.startedAt);
  if (times.transactional && Date.parse(times.transactional) >= privateAt &&
    now - privateAt >= threshold && now - Date.parse(times.transactional) >= threshold) {
    return { at: privateAt + threshold, reason: '长时间只有事务往来，性欲自然浮起' };
  }
  if (now - lastRelief >= threshold && !times.serious && !times.stayed && !times.transactional) {
    return { at: lastRelief + threshold, reason: '身体性的欲望按天积累后浮起' };
  }
  return null;
}

function eventScore(d, now) {
  let score = DESIRE_BASELINE;
  const positiveCounts = new Map();
  for (const event of d.events) {
    const at = Date.parse(event.at);
    if (at > now || now - at > EVENT_WINDOW) continue;
    if (event.type === 'wake_decay' || event.type === 'wake_rebound') {
      score += event.points;
      continue;
    }
    const base = EVENT_POINTS[event.type];
    if (base > 0) {
      const day = localDay(event.at);
      const count = (positiveCounts.get(day) ?? 0) + 1;
      positiveCounts.set(day, count);
      const factor = count === 1 ? 1 : count === 2 ? 0.75 : count === 3 ? 0.5 : 0.25;
      const points = Math.max(1, Math.round(base * factor));
      score += points * (libidoCycleFor(Date.parse(event.at)).active ? 2 : 1);
    } else {
      score += base;
    }
  }
  return clamp(score);
}

export function desireIntensity(d, now = Date.now()) {
  return eventScore(d, now);
}

export function desireTier(intensity, now = Date.now()) {
  const hot = libidoCycleFor(now).active;
  const limits = hot ? [5, 30, 55, 74] : [20, 45, 70, 89];
  return intensity <= limits[0] ? 'calm' : intensity <= limits[1] ? 'want' :
    intensity <= limits[2] ? 'restless' : intensity <= limits[3] ? 'breaking' : 'heat';
}

function deterministicUnit(day, salt) {
  let hash = salt;
  for (const char of day) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 0x100000000;
}

function appendAudit(d, transition, at, reason) {
  d.audit.push({ transition, at: iso(at), reason });
  d.audit = d.audit.slice(-MAX_AUDIT);
}

function settleWake(d, now) {
  if (!d.wake || d.wake.done || now < Date.parse(d.wake.reboundAt)) return false;
  d.events.push({ type: 'wake_rebound', at: d.wake.reboundAt, points: d.wake.reboundPoints });
  d.events = d.events.slice(-MAX_EVENTS);
  d.wake.done = true;
  return true;
}

export function refreshDesire(d, now = Date.now(), axis = 'middle') {
  const next = structuredClone(d);
  if (next.status === 'growing' || next.status === 'yearning') next.status = 'floating';
  const latest = Math.max(Date.parse(next.lastTransitionAt), Date.parse(next.startedAt));
  now = Math.max(now, latest);
  settleWake(next, now);
  if (next.status === 'settled' && now - Date.parse(next.lastTransitionAt) >= 36 * HOUR) {
    next.status = 'quiet';
    next.lastTransitionAt = iso(Date.parse(next.lastTransitionAt) + 36 * HOUR);
    appendAudit(next, 'quiet', Date.parse(next.lastTransitionAt), '松弛感自然淡去');
  }
  const threshold = axis === 'low' ? 8 : axis === 'high' ? 4 : 6;
  const desireHasAccumulated = desireIntensity(next, now) >= DESIRE_BASELINE + threshold;
  if (next.status === 'quiet' && desireHasAccumulated) {
    next.status = 'floating';
    next.floatingAt = iso(now);
    delete next.floatingNoticeAt;
    next.lastTransitionAt = iso(now);
    appendAudit(next, 'rise', now, '亲密互动累积，性欲自然浮起');
  } else if (next.status === 'settled' && desireHasAccumulated) {
    next.status = 'floating';
    next.floatingAt = iso(now);
    delete next.floatingNoticeAt;
    next.lastTransitionAt = iso(now);
    appendAudit(next, 'deepen', now, '亲密互动再次累积，回落中的性欲重新浮起');
  } else if (next.status === 'quiet') {
    const trigger = riseTrigger(next, now, axis);
    if (trigger) {
      next.status = 'floating';
      next.floatingAt = iso(trigger.at);
      delete next.floatingNoticeAt;
      next.lastTransitionAt = iso(trigger.at);
      appendAudit(next, 'rise', trigger.at, trigger.reason);
    }
  }
  next.audit = next.audit.slice(-MAX_AUDIT);
  return next;
}

export function recordDesireEvent(d, type, now = Date.now(), axis = 'middle') {
  if (!DESIRE_EVENTS.includes(type)) throw new Error('未知身体事件');
  const next = refreshDesire(d, now, axis);
  const at = iso(Math.max(now, Date.parse(next.events.at(-1)?.at || next.startedAt)));
  next.events.push({ type, at });
  next.events = next.events.slice(-MAX_EVENTS);
  if (['private_talk', 'asked_to_stay', 'request_granted'].includes(type) && next.status !== 'settled') {
    next.status = 'settled';
    next.lastTransitionAt = at;
    const reason = type === 'private_talk' ? '有了针对她的私人交流，身体松下来' :
      type === 'asked_to_stay' ? '对方明确希望继续陪伴，身体松下来' : '提出的需求得到回应，身体松下来';
    appendAudit(next, 'settle', Date.parse(at), reason);
  } else if (['flirt', 'intimacy_expression', 'serious_reply'].includes(type) &&
    desireIntensity(next, Date.parse(at)) >= DESIRE_BASELINE + (axis === 'low' ? 8 : axis === 'high' ? 4 : 6) &&
    ['quiet', 'settled'].includes(next.status)) {
    const wasSettled = next.status === 'settled';
    next.status = 'floating';
    next.floatingAt = at;
    delete next.floatingNoticeAt;
    next.lastTransitionAt = at;
    appendAudit(next, wasSettled ? 'deepen' : 'rise', Date.parse(at), wasSettled
      ? '亲密互动再次累积，回落中的性欲重新浮起'
      : '亲密互动累积，性欲自然浮起');
  }
  return next;
}

export function recordWake(d, now = Date.now()) {
  const next = refreshDesire(d, now);
  const day = localDay(iso(now));
  if (next.wake?.day === day) return next;
  const before = desireIntensity(next, now);
  const excess = Math.max(0, before - DESIRE_BASELINE);
  const keepRatio = 0.1 + deterministicUnit(day, 11) * 0.1;
  const reboundRatio = 0.2 + deterministicUnit(day, 23) * 0.15;
  const delayMinutes = 30 + Math.floor(deterministicUnit(day, 37) * 61);
  const after = DESIRE_BASELINE + Math.round(excess * keepRatio);
  const reboundPoints = Math.round(excess * reboundRatio);
  const at = iso(now);
  next.events.push({ type: 'wake_decay', at, points: clamp(after) - before });
  next.events = next.events.slice(-MAX_EVENTS);
  next.wake = {
    day, at, keepRatio, reboundRatio,
    reboundAt: iso(now + delayMinutes * 60 * 1000),
    reboundPoints, done: false,
  };
  return next;
}

export function setDesireAxis(axis, now = Date.now()) {
  if (!AXIS_LEVELS.includes(axis)) throw new Error('关系侧档位无效');
  return { level: axis, updatedAt: iso(now) };
}

export function renderDesire(d, now = Date.now(), axis = 'middle') {
  const state = refreshDesire(d, now, axis);
  const tier = desireTier(desireIntensity(state, now), now);
  const period = libidoCycleLine(now);
  return `性欲：${desireSummary(state, now, axis, tier)}。${period}`.replace(/\n$/, '');
}

export function desireSummary(d, now = Date.now(), axis = 'middle', knownTier) {
  const tier = knownTier ?? desireTier(desireIntensity(d, now), now);
  const strength = tierLabel(tier);
  if (d.status === 'floating') return `已经浮起，强度${strength}`;
  if (d.status === 'settled') return `正在回落，目前仍是${strength}`;
  return tier === 'calm' ? '平静' : `正在积累，目前是${strength}`;
}

export function desireLabel(status) {
  return ({
    floating: '浮起：性欲开始浮现，身体有一点轻微的性冲动，但还不强。',
    settled: '落：性欲正在回落，身体里的性冲动重新安静下来。',
  })[status] ?? '静：性欲没有被唤起，身体没有明显的性冲动。';
}

const TIER_GUIDANCE = {
  calm: ['你可以自然聊眼前的事，不必把话题引向性欲', '你可以保持平常、直接的语气', '你可以不刻意制造暧昧'],
  want: ['你可以顺着这点欲望多聊几句，也可以自然带出暧昧', '你可以比平时更亲昵、更愿意接住调情', '你可以让兴趣听起来清楚一些'],
  restless: ['你可以更明显地撩拨，也可以坦率表达想亲近的心情', '你可以少些铺垫，语气带上期待和热度', '你可以让对方听出这份欲望不是普通闲聊'],
  breaking: ['你可以主动挑逗，把性欲和想亲近的心情说得直白些', '你可以短句表达，让语气更热、更急切', '你可以不再刻意装作若无其事'],
  heat: ['你可以主动撩拨，坦率表达强烈的性欲和亲近意愿', '你可以直接、热烈地表达，不必把欲望藏进暗示里', '你可以用自己的话说出此刻真正的感觉'],
};

const TIER_NAMES = { calm: '平静', want: '有点想', restless: '难耐', breaking: '快撑不住', heat: '发情' };
function tierLabel(tier) { return TIER_NAMES[tier] ?? TIER_NAMES.calm; }

export function desireGuidance(status, d, now = Date.now(), axis = 'middle') {
  const tier = d ? desireTier(desireIntensity(d, now), now) : status === 'floating' ? 'want' : 'calm';
  const [what, how, avoid] = TIER_GUIDANCE[tier];
  const advice = `${what}；${how}；${avoid}。`;
  const autonomy = '这只是表达建议，说不说、怎么回应由你决定；性欲本身不等于同意。';
  if (libidoCycleFor(now).active) return `【发情期】这段时间性欲更容易升高。\n${advice}\n${autonomy}`;
  return `${advice}\n${autonomy}`;
}

export function desireAudit(d) {
  return d.audit.slice(-20).map(item => ({ ...item }));
}
