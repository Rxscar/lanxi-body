import { join } from 'node:path';
import { atomicJson, locked, readState } from './store.js';

const MAX_CHECKS_PER_DAY = 4;
const MIN_GAP = 4 * 60 * 60 * 1000;
const KEEP_DAYS = 90;

const dayKey = now => new Date(now).toISOString().slice(0, 10);

function validateThoughtState(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !Array.isArray(value.entries) || !Number.isInteger(value.checksToday) || value.checksToday < 0 ||
    (value.day !== null && typeof value.day !== 'string') ||
    (value.lastAt !== null && (typeof value.lastAt !== 'string' || !Number.isFinite(Date.parse(value.lastAt))))) {
    throw new Error('自主念头记录损坏，保留原文件');
  }
  for (const entry of value.entries) {
    if (!entry || typeof entry !== 'object' || !Number.isFinite(Date.parse(entry.at)) ||
      !['contact', 'private', 'none', 'error'].includes(entry.decision) ||
      typeof entry.idea !== 'string' || typeof entry.reason !== 'string') {
      throw new Error('自主念头记录损坏，保留原文件');
    }
  }
  return value;
}

export function canThink(state, now = Date.now()) {
  const current = validateThoughtState(state?.autonomousThought);
  if (!current) return true;
  if (current.lastAt && now < Date.parse(current.lastAt)) return false;
  if (current.day !== dayKey(now)) return true;
  if (current.checksToday >= MAX_CHECKS_PER_DAY) return false;
  return !current.lastAt || now - Date.parse(current.lastAt) >= MIN_GAP;
}

export function recordThought(dir, entry, now = Date.now()) {
  if (!entry || !['contact', 'private', 'none', 'error'].includes(entry.decision) ||
    typeof entry.idea !== 'string' || entry.idea.length > 240 ||
    typeof entry.reason !== 'string' || entry.reason.length > 240) {
    throw new Error('自主念头记录格式无效');
  }
  const file = join(dir, 'state.json');
  return locked(file, () => {
    const state = readState(dir);
    const current = validateThoughtState(state.autonomousThought);
    const day = dayKey(now);
    const entries = (current?.entries ?? []).filter(item => now - Date.parse(item.at) <= KEEP_DAYS * 86400000);
    entries.push({ at: new Date(now).toISOString(), ...entry });
    state.autonomousThought = {
      day,
      checksToday: (current?.day === day ? current.checksToday : 0) + 1,
      lastAt: new Date(now).toISOString(),
      entries,
    };
    atomicJson(file, state);
    return state.autonomousThought;
  });
}

export function latestThought(state) {
  return validateThoughtState(state?.autonomousThought)?.entries.at(-1) ?? null;
}
