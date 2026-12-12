import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { available, clearWant, currentBodyState, identity, matches, readConfig, readState, renderState, startTime, updateConfig } from './store.js';
import { autonomyHistory, autonomySummary } from './autonomy.js';
import { latestThought } from './thought.js';
import { desireAudit, desireSummary } from './desire.js';
import { bodyAudit, energyStatusLabel } from './body.js';
import { cycleAudit, cycleLabel } from './cycle.js';

const flags = ['enabled', 'timeEnabled', 'rememberEnabled', 'speakEnabled', 'machineInPrompt'];
const revision = c => createHash('sha256').update(JSON.stringify(c)).digest('hex');
const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url));
const local = value => value === '::1' || value === '127.0.0.1' || value === '::ffff:127.0.0.1';
const PANEL_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const PANEL_UPLOAD_TTL_MS = 60 * 60 * 1000;
const PANEL_UPLOAD_KINDS = Object.freeze({
  'model-zip': { extension: '.zip', maximumBytes: 2 * 1024 ** 3, operation: 'import-model-zip' },
  'motion-zip': { extension: '.zip', maximumBytes: 2 * 1024 ** 3, operation: 'import-motion-zip' },
  'voice-zip': { extension: '.zip', maximumBytes: 32 * 1024 ** 3, operation: 'import-voice-zip' },
  'voice-file': { extensions: ['.ckpt', '.pth', '.pt', '.safetensors', '.onnx', '.bin', '.model', '.wav', '.flac', '.mp3'], maximumBytes: 32 * 1024 ** 3, operation: 'import-voice-file' },
  'voice-reference': { extension: '.wav', maximumBytes: 512 * 1024 ** 2, operation: 'import-reference' },
});
const PANEL_OPERATIONS = new Set([
  'state', 'set-scale', 'set-appearance', 'pose-from-motion', 'apply-model', 'apply-motion',
  'save-speech', 'test-speech', 'motion-data', 'load-motion', 'save-motion', 'play-motion',
]);

function isLocalPanelRequest(req) {
  const host = new URL(`http://${req.headers.host}`).hostname;
  const loopback = req.socket.remoteAddress === '::ffff:127.0.0.1' ? '127.0.0.1' : req.socket.remoteAddress;
  if (!local(loopback) || !['127.0.0.1', 'localhost', '[::1]'].includes(host) || req.headers['x-lanxi-body'] !== 'panel') return false;
  if (req.headers.origin) {
    const origin = new URL(req.headers.origin);
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) return false;
  }
  return true;
}

function safePanelFilename(name, kind) {
  if (typeof name !== 'string' || name.length < 1 || name.length > 255 ||
    basename(name) !== name || /[\u0000-\u001f/\\]/.test(name)) throw new Error('文件名无效。');
  const rules = PANEL_UPLOAD_KINDS[kind];
  const extension = extname(name).toLowerCase();
  if (!rules || !(rules.extensions ?? [rules.extension]).includes(extension)) throw new Error('这个文件类型暂不支持导入。');
  return extension;
}

async function readPanelBody(req, maximumBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maximumBytes) throw new Error('上传数据块太大，请重试。');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

export function createPanelUploadHandler({ desktopDir, fishpet }) {
  const root = resolve(desktopDir, '.panel-imports');
  const uploads = new Map();
  const send = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(value));
  };
  const forget = id => {
    const upload = uploads.get(id);
    if (!upload) return;
    uploads.delete(id);
    try { rmSync(upload.folder, { recursive: true, force: true }); } catch { }
  };
  const prune = () => {
    const now = Date.now();
    for (const [id, upload] of uploads) if (now - upload.createdAt > PANEL_UPLOAD_TTL_MS) forget(id);
  };

  const handler = async (req, res) => {
    try {
      if (!isLocalPanelRequest(req)) return send(res, 403, { error: '仅允许本机 DSH 面板访问' });
      prune();
      const action = req.headers['x-panel-upload-action'];
      if (action === 'start' && req.method === 'POST') {
        const contentType = req.headers['content-type'] ?? '';
        if (!contentType.startsWith('application/json')) return send(res, 415, { error: '需要 JSON 请求' });
        const body = await readPanelBody(req, 16 * 1024);
        const input = JSON.parse(body.toString('utf8'));
        const kind = input?.kind;
        const rules = PANEL_UPLOAD_KINDS[kind];
        const extension = safePanelFilename(input?.name, kind);
        const size = input?.size;
        if (!Number.isSafeInteger(size) || size <= 0 || size > rules.maximumBytes) return send(res, 413, { error: '文件为空或超过允许的导入大小。' });
        const id = randomUUID();
        const folder = join(root, id);
        mkdirSync(folder, { recursive: true });
        const file = join(folder, `upload${extension}`);
        writeFileSync(file, Buffer.alloc(0), { flag: 'wx' });
        uploads.set(id, { id, kind, file, folder, size, offset: 0, createdAt: Date.now() });
        return send(res, 200, { uploadId: id, chunkSize: PANEL_UPLOAD_CHUNK_BYTES });
      }

      const id = req.headers['x-panel-upload-id'];
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: '上传记录已失效，请重新选择文件。' });
      const upload = uploads.get(id);
      if (!upload) return send(res, 404, { error: '上传记录已失效，请重新选择文件。' });

      if (action === 'chunk' && req.method === 'PUT') {
        if (req.headers['content-type'] !== 'application/octet-stream') return send(res, 415, { error: '上传分块需要 application/octet-stream。' });
        const offset = Number(req.headers['x-panel-upload-offset']);
        const declared = Number(req.headers['content-length']);
        if (!Number.isSafeInteger(offset) || offset !== upload.offset ||
          !Number.isSafeInteger(declared) || declared < 1 || declared > PANEL_UPLOAD_CHUNK_BYTES ||
          offset + declared > upload.size) return send(res, 400, { error: '上传分块顺序或大小不正确。' });
        const data = await readPanelBody(req, PANEL_UPLOAD_CHUNK_BYTES);
        if (data.length !== declared) return send(res, 400, { error: '上传分块长度不匹配。' });
        appendFileSync(upload.file, data);
        upload.offset += data.length;
        upload.createdAt = Date.now();
        return send(res, 200, { uploaded: upload.offset, total: upload.size });
      }

      if (action === 'cancel' && req.method === 'DELETE') {
        forget(id);
        return send(res, 200, { cancelled: true });
      }

      if (action === 'finish' && req.method === 'POST') {
        if (upload.offset !== upload.size) return send(res, 409, { error: '文件还没有完整上传。' });
        try {
          if (!fishpet?.panel) throw new Error('桌宠管理接口尚未准备好。');
          const rules = PANEL_UPLOAD_KINDS[upload.kind];
          const imported = await fishpet.panel(rules.operation, { path: upload.file });
          return send(res, 200, { imported, kind: upload.kind });
        } finally { forget(id); }
      }
      return send(res, 405, { error: '不支持的上传操作。' });
    } catch (error) {
      return send(res, 400, { error: error?.message || '上传没有完成。' });
    }
  };
  return { handler, dispose: () => { for (const id of uploads.keys()) forget(id); } };
}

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

export function guiHandler(ctx, dir, fishpet) {
  return async (req, res) => {
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(value)); };
    try {
      if (!isLocalPanelRequest(req)) return send(403, { error: '仅允许本机 DSH 面板访问' });
      if (req.method === 'GET') return send(200, guiSnapshot(dir, ctx.agents.list()));
      if (req.method !== 'POST') return send(405, { error: '不支持此方法' });
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, { error: '需要 JSON 请求' });
      let text = '';
      for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > 256 * 1024) return send(413, { error: '请求过长' }); }
      const input = JSON.parse(text);
      if (input?.action === 'desktop') {
        if (Object.keys(input).some(key => !['action', 'operation', 'payload'].includes(key)) ||
          !PANEL_OPERATIONS.has(input.operation) || !input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload))
          return send(400, { error: '桌宠面板操作无效。' });
        if (typeof fishpet?.panel !== 'function') return send(503, { error: '桌宠管理接口尚未准备好。' });
        return send(200, await fishpet.panel(input.operation, input.payload));
      }
      guiChange(dir, input);
      return send(200, guiSnapshot(dir, ctx.agents.list()));
    } catch (e) {
      const conflict = e.message?.includes('配置已变化');
      const message = conflict ? e.message : '操作未完成，请检查输入、配置和状态文件；原记录已保留';
      send(conflict ? 409 : 400, { error: message });
    }
  };
}

export function mountGui(ctx, dir, fishpet, desktopDir) {
  let stopRoute, stopUploadRoute;
  const upload = createPanelUploadHandler({
    desktopDir: desktopDir ?? (fishpet?.panelUploadRoot ? dirname(fishpet.panelUploadRoot) : join(PLUGIN_ROOT, 'desktop')),
    fishpet,
  });
  const binding = ctx.inject?.(['webServer'], c => {
    stopRoute = c.webServer.register({ kind: 'exact', path: '/lanxi-body/panel', handler: guiHandler(ctx, dir, fishpet) });
    stopUploadRoute = c.webServer.register({ kind: 'exact', path: '/lanxi-body/upload', handler: upload.handler });
    return () => { stopRoute?.(); stopRoute = undefined; stopUploadRoute?.(); stopUploadRoute = undefined; };
  });
  return () => { stopRoute?.(); stopRoute = undefined; stopUploadRoute?.(); stopUploadRoute = undefined; upload.dispose(); binding?.dispose?.(); };
}
