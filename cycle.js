const DAY = 24 * 60 * 60 * 1000;
const MAX_AUDIT = 120;

export const CYCLE_PHASES = [
  'menstrual',
  'early-follicular',
  'late-follicular',
  'ovulation',
  'early-luteal',
  'late-luteal',
];

const iso = value => new Date(value).toISOString();
const validAt = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;

// Artemis 的周期长度扰动保留在独立的生理期层，不进入性欲计算。
function seededRand(seed, salt) {
  const value = Math.sin(seed * 9301.13 + salt * 49297.71) * 233280;
  return value - Math.floor(value);
}

export function cycleLengthForSeed(seed = 42) {
  return 24 + Math.floor(seededRand(Number.isFinite(seed) ? seed : 42, 7) * 10);
}

function dayOfYear(now) {
  const date = new Date(now);
  const start = Date.UTC(date.getFullYear(), 0, 1);
  const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((current - start) / DAY) + 1;
}

export function cycleDayFor(seed = 42, now = Date.now(), cycleLength = cycleLengthForSeed(seed)) {
  return mod(dayOfYear(now) + Math.trunc(Number.isFinite(seed) ? seed : 42), cycleLength) + 1;
}

export function cyclePhaseFor(cycleDay, cycleLength) {
  const ovulationDay = cycleLength - 14;
  if (cycleDay <= 4) return 'menstrual';
  if (cycleDay <= ovulationDay - 5) return 'early-follicular';
  if (cycleDay <= ovulationDay - 1) return 'late-follicular';
  if (cycleDay <= ovulationDay + 1) return 'ovulation';
  if (cycleDay <= ovulationDay + 8) return 'early-luteal';
  return 'late-luteal';
}

export function computeCycle(seed = 42, now = Date.now(), cycleLength = cycleLengthForSeed(seed)) {
  const length = Number.isInteger(cycleLength) && cycleLength >= 24 && cycleLength <= 40
    ? cycleLength
    : cycleLengthForSeed(seed);
  const cycleDay = cycleDayFor(seed, now, length);
  return {
    cycleDay,
    cycleLength: length,
    phase: cyclePhaseFor(cycleDay, length),
  };
}

export function freshCycle(now = Date.now(), seed = 42) {
  const computed = computeCycle(seed, now);
  return {
    seed: Math.trunc(Number.isFinite(seed) ? seed : 42),
    cycleDay: computed.cycleDay,
    cycleLength: computed.cycleLength,
    phase: computed.phase,
    lastTransitionAt: iso(now),
    audit: [{
      transition: computed.phase,
      at: iso(now),
      reason: '开始记录生理周期',
    }],
  };
}

export function validateCycle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !Number.isSafeInteger(value.seed) ||
    !Number.isInteger(value.cycleDay) || value.cycleDay < 1 ||
    !Number.isInteger(value.cycleLength) || value.cycleLength < 24 || value.cycleLength > 40 ||
    !CYCLE_PHASES.includes(value.phase) ||
    !validAt(value.lastTransitionAt) ||
    !Array.isArray(value.audit) || value.audit.length > MAX_AUDIT ||
    value.audit.some(item => !item || !CYCLE_PHASES.includes(item.transition) ||
      !validAt(item.at) || typeof item.reason !== 'string' || item.reason.length > 120)) {
    throw new Error('生理期状态损坏，保留原文件');
  }
}

export function refreshCycle(value, now = Date.now()) {
  validateCycle(value);
  const next = structuredClone(value);
  const computed = computeCycle(next.seed, now, next.cycleLength);
  if (next.phase !== computed.phase) {
    next.phase = computed.phase;
    next.lastTransitionAt = iso(now);
    next.audit.push({
      transition: next.phase,
      at: next.lastTransitionAt,
      reason: `进入${cyclePhaseLabel(next.phase)}`,
    });
    next.audit = next.audit.slice(-MAX_AUDIT);
  }
  next.cycleDay = computed.cycleDay;
  next.cycleLength = computed.cycleLength;
  return next;
}

function cyclePhaseLabel(phase) {
  return ({
    menstrual: '经期',
    'early-follicular': '卵泡期',
    'late-follicular': '卵泡期',
    ovulation: '排卵期',
    'early-luteal': '黄体期',
    'late-luteal': '黄体期',
  })[phase] ?? '生理周期';
}

export function cycleLabel(phase) {
  return ({
    menstrual: '生理期：经期进行中。',
    'early-follicular': '生理期：卵泡期。',
    'late-follicular': '生理期：卵泡期。',
    ovulation: '生理期：排卵期。',
    'early-luteal': '生理期：黄体期。',
    'late-luteal': '生理期：黄体期。',
  })[phase] ?? '生理期：周期状态正在记录。';
}

export function renderCycle(value, now = Date.now()) {
  return cycleLabel(refreshCycle(value, now).phase);
}

export function cycleAudit(value, limit = 20) {
  return value?.audit?.slice(-limit).map(item => ({ ...item })) ?? [];
}

export { DAY };
