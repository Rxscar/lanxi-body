const DEEPSEEK_PRICING_URL = 'https://api-docs.deepseek.com/quick_start/pricing';
const CACHE_MS = 6 * 60 * 60 * 1000;

export function parseDeepSeekPricingPage(html) {
  if (typeof html !== 'string') return null;
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const match = text.match(/Off-peak rates are half of the peak rates\.\s*Peak hours are\s*(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})\s*and\s*(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})\s*UTC,\s*Monday through Friday,\s*excluding Chinese public holidays\./i);
  if (!match) return null;
  const [, h1, m1, h2, m2, h3, m3, h4, m4] = match;
  const ranges = [[h1, m1, h2, m2], [h3, m3, h4, m4]].map(([sh, sm, eh, em]) => {
    const start = Number(sh) * 60 + Number(sm), end = Number(eh) * 60 + Number(em);
    return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= 1440 && start < end ? [start, end] : null;
  });
  if (ranges.some(range => !range)) return null;
  return { provider: 'deepseek-official', ranges, fetchedAt: Date.now(), source: DEEPSEEK_PRICING_URL };
}

export function tariffPeriod(schedule, now = Date.now()) {
  if (!schedule || !Array.isArray(schedule.ranges) || schedule.ranges.length !== 2) return 'unknown';
  const date = new Date(now);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return 'off-peak';
  const minute = date.getUTCHours() * 60 + date.getUTCMinutes();
  return schedule.ranges.some(([start, end]) => minute >= start && minute < end) ? 'peak' : 'off-peak';
}

export async function fetchDeepSeekPricing(fetchImpl = globalThis.fetch, now = Date.now()) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(DEEPSEEK_PRICING_URL, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const schedule = parseDeepSeekPricingPage(await response.text());
    return schedule ? { ...schedule, fetchedAt: now } : null;
  } catch {
    return null;
  }
}

export function cachedScheduleIsFresh(schedule, now = Date.now()) {
  return Boolean(schedule && Number.isFinite(schedule.fetchedAt) && now >= schedule.fetchedAt && now - schedule.fetchedAt < CACHE_MS);
}

export function pricingProviderForRoute(provider, endpoint) {
  if (provider !== 'deepseek-official' || typeof endpoint !== 'string') return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.hostname !== 'api.deepseek.com' || url.port || url.username || url.password || url.search || url.hash) return null;
    return 'deepseek-official';
  } catch {
    return null;
  }
}
