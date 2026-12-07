import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { available, clearWant, currentBodyState, identity, matches, readConfig, readState, renderState, startTime, updateConfig } from './store.js';
import { autonomyHistory, autonomySummary } from './autonomy.js';
import { latestThought } from './thought.js';
import { desireAudit, desireSummary } from './desire.js';
import { bodyAudit, energyStatusLabel } from './body.js';
import { cycleAudit, cycleLabel } from './cycle.js';

const flags = ['enabled', 'timeEnabled', 'rememberEnabled', 'speakEnabled', 'machineInPrompt'];
const revision = c => createHash('sha256').update(JSON.stringify(c)).digest('hex');
const local = value => value === '::1' || value === '127.0.0.1' || value === '::ffff:127.0.0.1';

// GUI 是本机操作者界面。与模型工具的会话权限分开，关掉身体时仍能恢复开关。
export function guiSnapshot(dir, agents = []) {
  const c = readConfig(dir);
  const sessions = agents.map(identity).filter(x => x.sessionId && x.cwd);
  const workspaces = [...new Map(sessions.map(x => [x.cwd.toLowerCase(), x.cwd])).values()].map(cwd => ({ cwd }));
  const bound = Boolean(c.target && agents.some(agent => matches(agent, c)));
  const active = available(c) && bound;
  const s = readState(dir);
  const now = Date.now();
  const current = currentBodyState(s, now);
  const visibleDesire = current.desire;
  const visibleCycle = current.cycle;
  return {
    config: c, revision: revision(c), active, bound,
    preview: active ? renderState(s, now, c) : '',
    bodyStatuses: active ? {
      fatigue: c.timeEnabled === true && s.time ? energyStatusLabel(current.body.energy) : '时间层未启用',
      ...(c.timeEnabled === true && s.time ? {
        hunger: current.body.hunger >= 0.75 ? '明显饿了' : current.body.hunger >= 0.34 ? '有点饿' : '不饿',
        company: current.body.stuffy >= 0.67 ? '很闷，想找点动静' : current.body.stuffy >= 0.34 ? '有点闷' : '不闷',
      } : {}),
      desire: visibleDesire ? desireSummary(visibleDesire, now, s.relationshipAxis?.level ?? 'middle') : desireSummary({ status: 'quiet', events: [], startedAt: new Date(now).toISOString() }, now),
      period: visibleCycle ? cycleLabel(visibleCycle.phase) : '生理期尚未启用',
    } : null,
    want: c.speakEnabled !== false && active ? s.want ?? null : null,
    hasWant: Boolean(s.want), hasTime: Boolean(s.time),
    autonomy: autonomySummary(s.autonomy),
    autonomyHistory: autonomyHistory(s),
    thought: latestThought(s),
    desireAudit: s.desire ? desireAudit(s.desire) : [],
    cycleAudit: s.cycle ? cycleAudit(s.cycle) : [],
    bodyAudit: s.body ? bodyAudit(s.body) : [],
    sessions, workspaces,
  };
}

export function guiChange(dir, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求必须是对象');
  if (Object.keys(body).some(k => !['action', 'revision', 'patch'].includes(k))) throw new Error('未知请求字段');
  const { action } = body;
  if (action === 'clear-want') {
    if (body.patch !== undefined) throw new Error('清除操作不接受配置');
    clearWant(dir); return;
  }
  if (!['config', 'pause', 'resume'].includes(action)) throw new Error('未知操作');
  let initializing = false;
  updateConfig(dir, c => {
    if (body.revision !== revision(c)) throw new Error('配置已变化，请刷新后再保存');
    if (action !== 'config') {
      if (body.patch !== undefined) throw new Error('此操作不接受配置');
      if (action === 'pause') return { ...c, pausedUntil: new Date(Date.now() + 86400000).toISOString() };
      const { pausedUntil, ...next } = c; return { ...next, enabled: true };
    }
    const p = body.patch;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('配置修改无效');
    if (Object.keys(p).some(k => !flags.includes(k) && !['target', 'autonomyThoughtEnabled', 'autonomyPricingEndpoint'].includes(k))) throw new Error('未知配置字段');
    for (const key of flags) if (key in p && typeof p[key] !== 'boolean') throw new Error('开关必须是布尔值');
    if ('autonomyThoughtEnabled' in p && typeof p.autonomyThoughtEnabled !== 'boolean') throw new Error('自主判断开关必须是布尔值');
    if ('autonomyPricingEndpoint' in p && (typeof p.autonomyPricingEndpoint !== 'string' || p.autonomyPricingEndpoint.length > 300)) throw new Error('定价服务地址无效');
    if (p.target !== undefined) {
      const target = p.target;
      if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).some(k => !['sessionId', 'cwd'].includes(k)) ||
        (target.sessionId !== undefined && (typeof target.sessionId !== 'string' || !target.sessionId.trim() || target.sessionId.length > 300)) ||
        typeof target.cwd !== 'string' || !isAbsolute(target.cwd) || /[\u0000-\u001f]/.test(target.cwd + (target.sessionId ?? ''))) throw new Error('绑定需要有效的绝对工作区路径');
    }
    const next = { ...c, ...p };
    if (next.target) next.target = { cwd: next.target.cwd };
    initializing = next.timeEnabled === true && !readState(dir).time;
    if (initializing && (!available(next) || next.rememberEnabled === false)) throw new Error('初次启用时间层需要先恢复身体并开启感觉记录');
    // 初始化先成功才开启开关；旧记录不被重置。
    if (initializing) startTime(dir);
    return next;
  });
}

export function guiHandler(ctx, dir) {
  return async (req, res) => {
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(value)); };
    try {
      const host = new URL(`http://${req.headers.host}`).hostname;
      const loopback = req.socket.remoteAddress === '::ffff:127.0.0.1' ? '127.0.0.1' : req.socket.remoteAddress;
      if (!local(loopback) || !['127.0.0.1', 'localhost', '[::1]'].includes(host) || req.headers['x-lanxi-body'] !== 'panel') return send(403, { error: '仅允许本机 DSH 面板访问' });
      if (req.headers.origin) {
        const origin = new URL(req.headers.origin);
        if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) return send(403, { error: '来源不匹配' });
      }
      if (req.method === 'GET') return send(200, guiSnapshot(dir, ctx.agents.list()));
      if (req.method !== 'POST') return send(405, { error: '不支持此方法' });
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, { error: '需要 JSON 请求' });
      let text = '';
      for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > 8192) return send(413, { error: '请求过长' }); }
      guiChange(dir, JSON.parse(text));
      return send(200, guiSnapshot(dir, ctx.agents.list()));
    } catch (e) {
      const conflict = e.message?.includes('配置已变化');
      const message = conflict ? e.message : '操作未完成，请检查输入、配置和状态文件；原记录已保留';
      send(conflict ? 409 : 400, { error: message });
    }
  };
}

export function mountGui(ctx, dir) {
  let stopRoute;
  const binding = ctx.inject?.(['webServer'], c => {
    stopRoute = c.webServer.register({ kind: 'exact', path: '/lanxi-body/panel', handler: guiHandler(ctx, dir) });
    return () => { stopRoute?.(); stopRoute = undefined; };
  });
  return () => { stopRoute?.(); stopRoute = undefined; binding?.dispose?.(); };
}
