const DAY = 24 * 60 * 60 * 1000;
const HONG_KONG_OFFSET = 8 * 60 * 60 * 1000;
const START_DAY = 18;
const END_DAY = 22;

function localDate(now) {
  const d = new Date(now + HONG_KONG_OFFSET);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

function dateAt(year, month, day) {
  return Date.UTC(year, month, day) - HONG_KONG_OFFSET;
}

export function libidoCycleFor(now = Date.now()) {
  const today = localDate(now);
  const active = today.day >= START_DAY && today.day <= END_DAY;
  const thisStart = dateAt(today.year, today.month, START_DAY);
  const nextStart = today.day < START_DAY
    ? thisStart
    : dateAt(today.year, today.month + 1, START_DAY);
  return {
    active,
    day: active ? today.day - START_DAY + 1 : 0,
    daysUntil: active ? 0 : Math.ceil((nextStart - now) / DAY),
  };
}

export function libidoCycleLine(now = Date.now()) {
  const cycle = libidoCycleFor(now);
  return cycle.active ? '性欲周期：发情期中，与生理周期分别计算。' : '';
}
