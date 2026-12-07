const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ENERGY_REST_PENALTY_PER_HOUR = 0.025;
const ENERGY_REST_PENALTY_MAX = 1;
const HUNGER_SATURATION_HOURS = 12;
const STUFFY_SATURATION_HOURS = 72;
const MAX_AUDIT = 160;

export const BODY_DIMENSIONS = ['energy', 'hunger', 'stuffy', 'desire'];
export const ENERGY_BANDS = ['very-low', 'low', 'steady', 'rising', 'high'];
export const HUNGER_BANDS = ['none', 'rising', 'clear'];
export const STUFFY_BANDS = ['none', 'rising', 'clear'];
export const DESIRE_BANDS = ['quiet', 'floating', 'settled', 'growing', 'yearning'];

const iso = value => new Date(value).toISOString();
const validAt = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function elapsedHours(at, now) {
  if (!validAt(at)) return 0;
  return Math.max(0, now - Date.parse(at)) / HOUR;
}

function round(value) {
  return Number(value.toFixed(6));
}

// Artemis 的日夜项只保留昼夜正弦；周期阶段和压力偏置不进入鱼的身体。
export function computeEnergy(now = Date.now(), restHours = 0) {
  const date = new Date(now);
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const dayCurve = Math.sin(((hour - 6) / 24) * Math.PI * 2) * 0.45;
  const restLoad = clamp(finite(restHours) * ENERGY_REST_PENALTY_PER_HOUR, 0, ENERGY_REST_PENALTY_MAX);
  return round(clamp(dayCurve - restLoad, -1, 1));
}

export function energyBand(value) {
  if (value <= -0.7) return 'very-low';
  if (value <= -0.4) return 'low';
  if (value < 0.2) return 'steady';
  if (value < 0.6) return 'rising';
  return 'high';
}

export function energyLabel(value) {
  return ({
    'very-low': '能量很低：倦意压着，身体沉得比较实。',
    low: '能量偏低：倦意压着，身体有些沉。',
    steady: '能量平稳：身体没有明显的高低起伏。',
    rising: '能量在上升：身体渐渐利落起来。',
    high: '能量较高：身体正处在一天里比较有劲的时段。',
  })[energyBand(value)];
}

export function energyStatusLabel(value) {
  const band = energyBand(value);
  if (band === 'very-low') return '很累';
  if (band === 'low') return '有些倦';
  return '精神还好';
}

function energyGuidance(value) {
  const band = energyBand(value);
  if (band === 'very-low') return '你可以把事情放慢，给身体留一段安静的休息。';
  if (band === 'low') return '你可以先做轻一点的事，等身体慢慢回起来。';
  if (band === 'rising' || band === 'high') return '你可以把需要集中精神的事放在这段时间。';
  return '';
}

export function hungerValue(lastMealAt, now = Date.now()) {
  return round(clamp(elapsedHours(lastMealAt, now) / HUNGER_SATURATION_HOURS, 0, 1));
}

export function hungerBand(value) {
  if (value >= 0.75) return 'clear';
  if (value >= 0.34) return 'rising';
  return 'none';
}

export function hungerLabel(value) {
  return ({ none: '不饿', rising: '有点饿', clear: '明显饿了' })[hungerBand(value)];
}

export function stuffyValue(lastReliefAt, now = Date.now()) {
  return round(clamp(elapsedHours(lastReliefAt, now) / STUFFY_SATURATION_HOURS, 0, 1));
}

export function stuffyBand(value) {
  if (value >= 0.67) return 'clear';
  if (value >= 0.34) return 'rising';
  return 'none';
}

export function stuffyLabel(value) {
  return ({ none: '不闷', rising: '有点闷', clear: '很闷，想找点动静' })[stuffyBand(value)];
}

const desireValues = {
  quiet: 0,
  floating: 0.65,
  settled: 0.15,
  // 兼容旧快照；新的 libido 只会输出 quiet/floating/settled。
  growing: 0.65,
  yearning: 0.65,
};

export function desireValue(status) {
  return round(desireValues[status] ?? 0);
}

export function desireBand(value) {
  if (value >= 0.5) return 'floating';
  if (value >= 0.25) return 'floating';
  if (value > 0) return 'settled';
  return 'quiet';
}

export function computeBody(seed = 0, now = Date.now(), restHours = 0, inputs = {}) {
  // seed 保留在接口里，方便以后给角色做稳定差异；当前能量严格只由两条输入决定。
  void seed;
  const hungerAt = inputs.hungerAt ?? inputs.lastMealAt;
  const stuffyAt = inputs.stuffyAt ?? inputs.companyAt ?? inputs.lastCompanyAt;
  return {
    energy: computeEnergy(now, restHours),
    hunger: hungerValue(hungerAt, now),
    stuffy: stuffyValue(stuffyAt, now),
    desire: inputs.desireValue !== undefined
      ? round(clamp(finite(inputs.desireValue), 0, 1))
      : desireValue(inputs.desireStatus),
  };
}

function bandsFor(values) {
  return {
    energy: energyBand(values.energy),
    hunger: hungerBand(values.hunger),
    stuffy: stuffyBand(values.stuffy),
    desire: desireBand(values.desire),
  };
}

function reasonFor(dimension, from, to, input = {}) {
  if (input.reasons?.[dimension]) return input.reasons[dimension];
  if (dimension === 'energy') {
    if (to === 'very-low' || to === 'low') return '昼夜曲线较低或距上次休息已久';
    if (from === 'very-low' || from === 'low') return '昼夜曲线进入上升段或刚结束休息';
    return '昼夜曲线和距上次休息的时间共同改变了能量';
  }
  if (dimension === 'hunger') return to === 'none' ? '刚记录过进食' : '距上次进食的时间变长';
  if (dimension === 'stuffy') return to === 'none'
    ? '刚有过陪伴或自己的活动'
    : '一段时间没有陪伴或自己的活动';
  return '性欲按自己的时间尺度发生了变化';
}

function emptyAudit() {
  return Object.fromEntries(BODY_DIMENSIONS.map(dimension => [dimension, []]));
}

function addAudit(audit, dimension, change) {
  audit[dimension] ??= [];
  audit[dimension].push({
    dimension,
    at: change.at,
    from: change.from ?? '',
    to: change.to,
    reason: change.reason,
    source: change.source ?? 'clock',
  });
  audit[dimension] = audit[dimension].slice(-MAX_AUDIT);
}

export function updateBodySnapshot(previous, now = Date.now(), inputs = {}) {
  const values = computeBody(inputs.seed ?? 0, now, inputs.restHours ?? 0, inputs);
  const bands = bandsFor(values);
  const audit = previous?.audit
    ? structuredClone(previous.audit)
    : emptyAudit();
  const changes = [];
  const oldBands = previous?.bands ?? {};
  for (const dimension of BODY_DIMENSIONS) {
    if (oldBands[dimension] === bands[dimension]) continue;
    const change = {
      dimension,
      at: iso(now),
      from: oldBands[dimension] ?? '',
      to: bands[dimension],
      reason: reasonFor(dimension, oldBands[dimension], bands[dimension], inputs),
      source: inputs.source ?? 'clock',
    };
    addAudit(audit, dimension, change);
    changes.push(change);
  }
  const snapshot = {
    version: 1,
    updatedAt: changes.length || !previous?.updatedAt ? iso(now) : previous.updatedAt,
    values,
    bands,
    audit,
  };
  return { snapshot, changes };
}

function validateAudit(value, dimension) {
  return Array.isArray(value) && value.length <= MAX_AUDIT && value.every(item =>
    item && item.dimension === dimension && validAt(item.at) &&
    typeof item.from === 'string' && item.from.length <= 32 &&
    typeof item.to === 'string' && item.to.length <= 32 &&
    typeof item.reason === 'string' && item.reason.length <= 160 &&
    typeof item.source === 'string' && item.source.length <= 40);
}

export function validateBody(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1 ||
    !validAt(value.updatedAt) || !value.values || typeof value.values !== 'object' ||
    !value.bands || typeof value.bands !== 'object' || !value.audit || typeof value.audit !== 'object') {
    throw new Error('身体四维状态损坏，保留原文件');
  }
  for (const dimension of BODY_DIMENSIONS) {
    if (!Number.isFinite(value.values[dimension])) throw new Error('身体四维数值损坏，保留原文件');
    if (!['energy', 'hunger', 'stuffy', 'desire'].includes(dimension) || typeof value.bands[dimension] !== 'string' ||
      !validateAudit(value.audit[dimension], dimension)) throw new Error('身体四维审计损坏，保留原文件');
  }
  if (value.values.energy < -1 || value.values.energy > 1 ||
    value.values.hunger < 0 || value.values.hunger > 1 ||
    value.values.stuffy < 0 || value.values.stuffy > 1 ||
    value.values.desire < 0 || value.values.desire > 1) {
    throw new Error('身体四维数值超出范围，保留原文件');
  }
  if (!ENERGY_BANDS.includes(value.bands.energy) ||
    !HUNGER_BANDS.includes(value.bands.hunger) ||
    !STUFFY_BANDS.includes(value.bands.stuffy) ||
    !DESIRE_BANDS.includes(value.bands.desire)) {
    throw new Error('身体四维档位损坏，保留原文件');
  }
  return value;
}

export function bodyAudit(value, limit = 20) {
  if (!value?.audit) return [];
  return BODY_DIMENSIONS.flatMap(dimension => value.audit[dimension] ?? [])
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit)
    .map(item => ({ ...item }));
}

export function renderBody(state, _now = Date.now(), opts = {}) {
  if (!state || typeof state !== 'object') return '';
  const lines = [];
  if (opts.energy !== false && Number.isFinite(state.energy)) {
    lines.push(energyLabel(state.energy));
    const guidance = energyGuidance(state.energy);
    if (guidance && opts.guidance !== false) lines.push(guidance);
  }
  if (opts.hunger !== false && Number.isFinite(state.hunger)) {
    if (state.hunger >= 0.75) {
      lines.push('饿意：胃里空得有点难受。你可以结合当时情境说出想吃的一份具体食物，也可以接受对方提供的食物。');
    } else if (state.hunger >= 0.34) {
      lines.push('饿意：肚子开始空了。你可以考虑先找点能吃的东西。');
    }
  }
  if (opts.stuffy !== false && Number.isFinite(state.stuffy)) {
    if (state.stuffy >= 0.67) {
      lines.push('闷意：很久没有陪伴或做自己的事，有点闷。你可以找点动静，也可以先让这份安静待着。');
    } else if (state.stuffy >= 0.34) {
      lines.push('闷意：最近没怎么陪伴或做自己的事，有点闷。你可以找点轻松的动静。');
    }
  }
  return lines.join('\n');
}

export function bodyStatusLabels(state) {
  if (!state) return null;
  return {
    energy: energyLabel(state.energy),
    hunger: hungerLabel(state.hunger),
    stuffy: stuffyLabel(state.stuffy),
    desire: desireBand(state.desire),
  };
}

export {
  DAY,
  HOUR,
  ENERGY_REST_PENALTY_MAX,
  ENERGY_REST_PENALTY_PER_HOUR,
  HUNGER_SATURATION_HOURS,
  STUFFY_SATURATION_HOURS,
};
