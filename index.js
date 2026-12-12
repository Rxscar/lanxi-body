import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { available, checkpoint, clearWant, consumeFloatingNotice, identity, matches, readConfig, readState, refreshBodyState, renderState, saveCare, saveDesireAxis, saveDesireEvent, saveFeel, saveWant, startDesire } from './store.js';
import { autonomySummary, beginAutonomy, failAutonomy, finishAutonomy, readAutonomy } from './autonomy.js';
import { mountGui } from './gui.js';
import { CARE } from './time.js';
import { cachedScheduleIsFresh, fetchDeepSeekPricing, pricingProviderForRoute, tariffPeriod } from './pricing.js';
import { canThink, recordThought } from './thought.js';
import { AXIS_LEVELS, DESIRE_EVENTS } from './desire.js';
import { detectCareEvents, detectDesireInteraction, isHumanSource, messageEventId, messageSource, messageText } from './interactions.js';
import { appendFishPetLog, createFishPetBridge, fishpetTool, FISHPET_PLUGIN_GUIDE } from './fishpet.js';

export const name = 'dsh-lanxi-body';
export const displayName = '鱼的身体';
export const inject = ['agents', 'systemPrompt', 'tools'];
const AUTO_DESIRE_EVENTS = new Set(['flirt', 'intimacy_expression']);
const TOOL_DESIRE_EVENTS = DESIRE_EVENTS.filter(event => !AUTO_DESIRE_EVENTS.has(event));
const PROMPT_DEBUG_LIMIT = 128 * 1024;

function appendPromptDebug(dir, event, agent, context, details = {}) {
  try {
    if (readConfig(dir).promptDebug !== true) return;
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'debug.log');
    const who = identity(agent);
    const contextAgent = context?.agent;
    const line = JSON.stringify({
      at: new Date().toISOString(),
      event,
      sessionId: who.sessionId || null,
      contextSessionId: contextAgent ? identity(contextAgent).sessionId || null : null,
      contextAgentMatches: contextAgent ? contextAgent === agent : null,
      ...details,
    }) + '\n';
    appendFileSync(file, line, 'utf8');
    if (statSync(file).size > PROMPT_DEBUG_LIMIT) {
      const contents = readFileSync(file);
      const tail = contents.subarray(contents.length - 96 * 1024);
      const newline = tail.indexOf(0x0a);
      writeFileSync(file, newline < 0 ? tail : tail.subarray(newline + 1));
    }
  } catch {
    // Prompt diagnostics must never prevent the body state from being injected.
  }
}

// 自主生活：只在「今天已开着」或「上次没想完」时才提一句，平时不催、不排班。
function todayKey(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function autonomyPrompt(a, now = Date.now()) {
  if (!a) return '';
  if (a.day === todayKey(now)) {
    if (a.status === 'running') return '今天这段自己的时间还在进行，结束时按实际做过的事留下一句记忆。';
    return '';
  }
  if (a.continuation) return `上次没想完的还留着：${a.continuation}`;
  if (a.status === 'failed') return '上一次自己的时间中途断了，不用补，也不用解释。';
  return '';
}

export function apply(ctx, config = {}) {
  const dir = config.dataDir || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'lanxi-body');
  const attached = new Map();
  const fishpet = config.fishpetBridge ?? createFishPetBridge({
    desktopDir: config.desktopDir,
    dataDir: dir,
    emotionStateFile: config.emotionStateFile,
    fishpetStartTimeoutMs: config.fishpetStartTimeoutMs,
    fishpetAutoBuild: config.fishpetAutoBuild,
    fishpetBuildTimeoutMs: config.fishpetBuildTimeoutMs,
  });
  const seenInboxIds = new Set();
  const thoughtRuns = new WeakSet();
  let thoughtRunActive = false;
  let pricingSchedule = null;
  const warn = error => ctx.logger?.warn?.('身体残留暂时不可用；请在本机检查配置、状态文件或写锁，原文件已保留' + (error ? `：${error.message}` : ''));
  let stopped = false;
  let fishpetReadyLogged = false;

  function allowed(agent) {
    const c = readConfig(dir);
    return matches(agent, c) && available(c);
  }
  function finish(agent) {
    try { if (allowed(agent) && readConfig(dir).rememberEnabled !== false) checkpoint(dir, identity(agent).sessionId); }
    catch { warn(); }
  }

  function updateFishPetKeepAlive() {
    if ([...attached.values()].some(entry => entry.fishpetReady)) fishpet.keepAlive();
    else fishpet.stopKeepAlive();
  }

  async function mountFishPet(agent, entry) {
    try {
      try { await fishpet.autoBuild?.(); }
      catch (error) {
        appendFishPetLog(dir, error?.stage || 'rebuild-failed', error?.message ?? String(error));
      }
      const definitions = await fishpet.tools();
      if (stopped || attached.get(agent) !== entry || !allowed(agent)) return;
      if (!fishpetReadyLogged) {
        const info = fishpet.connectionInfo?.();
        if (info) {
          appendFishPetLog(dir, 'ready', `port=${info.port ?? 'unknown'} pid=${info.pid ?? 'unknown'}`);
          fishpetReadyLogged = true;
        }
      }
      const mounted = [];
      try {
        for (const definition of definitions) {
          mounted.push(agent.ctx.tools.register(fishpetTool(definition, fishpet, execution =>
            !stopped && attached.get(agent) === entry && execution?.agent === agent && allowed(agent))));
        }
        const guideSection = {
          name: 'lanxi-fishpet-guide', order: 8811,
          text: context => {
            appendPromptDebug(dir, 'fishpet-guide-called', agent, context);
            const reason = stopped ? 'stopped'
              : attached.get(agent) !== entry ? 'detached'
                : !entry.fishpetReady ? 'not-ready'
                  : !allowed(agent) ? 'not-allowed' : '';
            if (reason) {
              appendPromptDebug(dir, 'fishpet-guide-empty', agent, context, { reason });
              return '';
            }
            appendPromptDebug(dir, 'fishpet-guide-result', agent, context, { chars: FISHPET_PLUGIN_GUIDE.length });
            return FISHPET_PLUGIN_GUIDE;
          },
        };
        mounted.push(agent.ctx.systemPrompt.section(guideSection));
        appendPromptDebug(dir, 'fishpet-guide-registered', agent, undefined, { order: guideSection.order });
      } catch (error) {
        for (const dispose of mounted.reverse()) { try { dispose?.(); } catch { } }
        throw error;
      }
      entry.disposers.push(...mounted);
      entry.fishpetReady = true;
      updateFishPetKeepAlive();
    } catch (error) {
      if (typeof fishpet.logFailure === 'function') fishpet.logFailure(error);
      else appendFishPetLog(dir, error?.stage || 'startup-failed', error?.message ?? String(error));
      // The body plugin remains usable when the optional local Live2D build has not been prepared.
    }
  }

  async function considerThought(agent, entry) {
    if (stopped || thoughtRunActive || thoughtRuns.has(agent) || attached.get(agent) !== entry || !allowed(agent)) return;
    thoughtRunActive = true;
    const release = () => {
      thoughtRunActive = false;
      thoughtRuns.delete(agent);
    };
    let task;
    let handedOff = false;
    try {
      const c = readConfig(dir);
      if (c.autonomyEnabled === false || c.autonomyThoughtEnabled === false || !c.autonomyPricingEndpoint) return;
      const route = agent.session?.requestHeader?.();
      const provider = route?.config?.provider, model = route?.config?.model;
      if (!model || pricingProviderForRoute(provider, c.autonomyPricingEndpoint) !== 'deepseek-official') return;
      if (!agent.ctx?.llm?.stream || !canThink(readState(dir))) return;

      if (!cachedScheduleIsFresh(pricingSchedule)) pricingSchedule = await fetchDeepSeekPricing();
      if (tariffPeriod(pricingSchedule) !== 'off-peak') return;

      thoughtRuns.add(agent);
      task = agent.runMaintenance(async signal => {
        try {
          if (stopped || attached.get(agent) !== entry || !allowed(agent) || signal.aborted || !canThink(readState(dir))) return;
          const state = readState(dir);
          const ownTask = state.autonomy?.continuation || '';
          const unsaid = state.want?.text || '';
          const text = [
            ownTask ? `自己还没做完的事：${ownTask}` : '',
            unsaid ? `之前想说但没说的话：${unsaid}` : '',
            state.lastFeel?.text ? `最近留下的感觉：${state.lastFeel.text}` : '',
          ].filter(Boolean).join('\n') || '暂时没有留下未完成事项。';
          let output = '';
          for await (const chunk of agent.ctx.llm.stream({
            provider, model, maxTokens: 180, temperature: 0.3,
            sessionId: identity(agent).sessionId, signal,
            system: '你是澜汐。只做一次轻量的自主念头判断。根据给出的私有身体记录，决定这会儿是否有具体、有意义的念头；允许不做。不要问候凑话，不要声称完成事情。只返回 JSON：{"decision":"contact"|"private"|"none","idea":"具体念头或空字符串","reason":"简短原因"}。contact 只表示值得稍后由本人考虑是否表达，不代表发送消息。不要输出数字、时间或评分。',
            messages: [{ role: 'user', content: [{ type: 'text', text }] }],
          })) {
            if (chunk.type === 'text-delta') output += chunk.text;
            if (signal.aborted) return;
          }
          if (stopped || attached.get(agent) !== entry || !allowed(agent) || signal.aborted) return;
          let result;
          try { result = JSON.parse(output.trim()); } catch { throw new Error('自主判断没有返回有效记录'); }
          if (!result || !['contact', 'private', 'none'].includes(result.decision) ||
            typeof result.idea !== 'string' || typeof result.reason !== 'string' ||
            result.idea.length > 240 || result.reason.length > 240) throw new Error('自主判断记录格式无效');
          recordThought(dir, result);
        } catch (error) {
          try {
            if (!signal.aborted && !stopped && attached.get(agent) === entry && allowed(agent)) {
              recordThought(dir, { decision: 'error', idea: '', reason: '本次判断没有完成' });
            }
          } catch { warn(error); }
        } finally {
          release();
        }
      });
      handedOff = true;
    } catch (error) {
      release();
      warn(error);
      return;
    } finally {
      if (!handedOff) release();
    }
    void Promise.resolve(task).catch(error => {
      release();
      warn(error);
    });
  }

  function attach(agent) {
    if (stopped || attached.has(agent)) return;
    try {
      if (!allowed(agent)) return;
      // 在注册任何注入之前先读盘。损坏时不造一份默认状态覆盖它。
      readState(dir);
      const disposers = [];
      const switches = JSON.stringify(readConfig(dir));
      const entry = { disposers, switches, seenInboxObjects: new WeakSet(), autoCarePending: new Set(), fishpetReady: false };
      attached.set(agent, entry);
      appendPromptDebug(dir, 'agent-attached', agent);
      try {
        if (readConfig(dir).rememberEnabled !== false) startDesire(dir);
        if (typeof agent.ctx.on === 'function') {
          disposers.push(agent.ctx.on('agent/inbox/inserted', payload => {
            try {
              if (stopped || attached.get(agent) !== entry || !allowed(agent)) return;
              const message = payload?.message ?? payload;
              if (!message || (typeof message !== 'object' && typeof message !== 'string')) return;
              const source = messageSource(message);
              // 只认白名单里的通道：现在是自己打字的 user 和 QQ 通道的 aurabot。
              if (!isHumanSource(source)) return;
              const text = messageText(message);
              const hasContent = Boolean(text.trim()) ||
                (Array.isArray(message.content) && message.content.length > 0) ||
                (typeof message.content === 'string' && Boolean(message.content.trim())) ||
                (Array.isArray(message.attachments) && message.attachments.length > 0);
              if (!hasContent) return;

              const rawId = messageEventId(payload, message);
              const who = identity(agent);
              const id = rawId
                ? `${who.cwd.toLowerCase()}\u0000${rawId.startsWith('local:') ? who.sessionId : ''}\u0000${rawId}`
                : '';
              if ((typeof message === 'object' && entry.seenInboxObjects.has(message)) || (id && seenInboxIds.has(id))) return;
              if (typeof message === 'object') entry.seenInboxObjects.add(message);
              entry.autoCarePending.clear();
              if (id) {
                seenInboxIds.add(id);
                if (seenInboxIds.size > 1024) seenInboxIds.delete(seenInboxIds.values().next().value);
              }

              const config = readConfig(dir);
              if (config.rememberEnabled === false) return;
              if (config.timeEnabled === true && readState(dir).time) {
                for (const action of detectCareEvents(text)) {
                  saveCare(dir, action);
                  entry.autoCarePending.add(action);
                }
                saveCare(dir, 'company');
                entry.autoCarePending.add('company');
              }
              const event = detectDesireInteraction(text);
              if (event) saveDesireEvent(dir, event);
            } catch (error) { warn(error); }
          }));
        }
        if (typeof agent.ctx.on === 'function') {
          disposers.push(agent.ctx.on('agent/status', ({ status }) => {
            if (status === 'idle') void considerThought(agent, entry).catch(warn);
          }));
        }
        const bodySection = {
          name: 'lanxi-body-residue', order: 8810,
          text: context => {
            appendPromptDebug(dir, 'body-section-called', agent, context);
            try {
              const same = attached.get(agent) === entry;
              const reason = stopped ? 'stopped' : !same ? 'detached' : !allowed(agent) ? 'not-allowed' : '';
              if (reason) {
                appendPromptDebug(dir, 'body-section-empty', agent, context, { reason });
                return '';
              }
              const config = readConfig(dir);
              const now = Date.now();
              let current = readState(dir);
              let floatingNotice = '';
              if (config.rememberEnabled !== false) {
                refreshBodyState(dir, now);
                const consumed = consumeFloatingNotice(dir, now);
                current = consumed.state;
                floatingNotice = consumed.notice;
              }
              const next = renderState(current, now, config, { floatingNotice });
              const autonomyLine = autonomyPrompt(readAutonomy(dir), Date.now());
              // 每次组装提供完整快照，预览或失败请求不能消耗下一轮状态。
              const text = [next, autonomyLine].filter(Boolean).join('\n');
              appendPromptDebug(dir, 'body-section-result', agent, context, {
                chars: text.length,
                empty: text.length === 0,
                hasBodyMarker: text.includes('【身体·此刻】'),
              });
              return text;
            } catch (error) {
              appendPromptDebug(dir, 'body-section-error', agent, context, {
                error: String(error?.message ?? error).slice(0, 500),
              });
              warn();
              return '';
            }
          },
        };
        disposers.push(agent.ctx.systemPrompt.section(bodySection));
        appendPromptDebug(dir, 'body-section-registered', agent, undefined, { order: bodySection.order });
        // 直接使用宿主已核实的 ToolDefinition JSON Schema 契约，无第三方依赖。
        if (readConfig(dir).rememberEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_remember',
          description: '记下此刻身体留下的感觉；没有特别感觉可写“没什么”。只写感觉，不写数字或评分。会话结束前可再记一笔。',
          parameters: { type: 'object', properties: { feeling: { type: 'string', minLength: 1, maxLength: 400 } }, required: ['feeling'], additionalProperties: false },
          output: {
            schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
            render: (_args, value) => [{ type: 'text', text: value.ok ? '这份感觉已留下' : '暂时没有写下' }],
          },
          execute: (args, execution) => {
            // 缓存的旧工具调用也必须重新检查目标，不能靠工具是否可见授权。
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).rememberEnabled === false || !args || Object.keys(args).some(k => k !== 'feeling')) return { ok: false };
              saveFeel(dir, args.feeling);
              return { ok: true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        if (readConfig(dir).rememberEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_desire_event',
          description: '记录无法从用户消息自动判断的身体性欲/关系事件；不读取或保存聊天原文。flirt 与 intimacy_expression 会由插件在用户消息进入时自动识别，不能通过此工具重复记录。普通夸奖、日常关心、事务讨论、插件机制讨论和假设性问题都不记录；同一轮同时满足时只取较强的 intimacy_expression。serious_reply=认真回应，private_talk=针对澜汐本人的私人交流，transactional=本轮只有事务内容，asked_to_stay=对方明确希望她留下，request_granted=她提出的具体需求得到答应。serious_reply 会按强弱增加性欲强度；日内正向事件递减，发情期增速加倍。private_talk、asked_to_stay、request_granted 会让性欲回落。axis 可选 low/middle/high，表示独立的关系亲近档位，只在关系侧信息明确更新时填写；不确定就不调用。不要仅凭身体状态虚构或补记事件。',
          parameters: {
            type: 'object',
            properties: {
              event: { type: 'string', enum: TOOL_DESIRE_EVENTS },
              axis: { type: 'string', enum: AXIS_LEVELS },
            },
            minProperties: 1, maxProperties: 1, additionalProperties: false,
          },
          output: {
            schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
            render: (_args, value) => [{ type: 'text', text: value.ok ? '身体记录已更新' : '暂时没有写下' }],
          },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) ||
                readConfig(dir).rememberEnabled === false || !args || Object.keys(args).length !== 1) return { ok: false };
              if (args.event !== undefined && TOOL_DESIRE_EVENTS.includes(args.event)) saveDesireEvent(dir, args.event);
              else if (args.event !== undefined) return { ok: false };
              else if (args.axis !== undefined) saveDesireAxis(dir, args.axis);
              else return { ok: false };
              return { ok: true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_care',
          description: '只记录身体时间层中实际发生、且用户消息未自动记下的事件：eat 是吃下食物；rest 是开始休息；wake 是休息结束或醒来，即使插件没记录休息开始也可以单独记录，并结算性欲的睡醒变化；company 是有人陪伴。真实用户消息会自动记明确发生的进食、休息、醒来和陪伴；同一轮若已自动记录，重复调用会被忽略。休息负载在 rest 期间暂停，wake 后从零重新计时。自己的活动由自主生活记录，不要伪装成 company。不要把建议、计划或记感觉当成吃饭或休息。',
          parameters: { type: 'object', properties: { action: { type: 'string', enum: CARE } }, required: ['action'], additionalProperties: false },
          output: {
            schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
            render: (_args, v) => [{ type: 'text', text: v.ok ? '身体记下了' : '暂时没有写下' }],
          },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).rememberEnabled === false || readConfig(dir).timeEnabled !== true || !args || Object.keys(args).some(k => k !== 'action')) return { ok: false };
              if (entry.autoCarePending.has(args.action)) entry.autoCarePending.delete(args.action);
              else saveCare(dir, args.action);
              return { ok: true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        if (readConfig(dir).speakEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_want', description: '留下想说但暂时不说的话。不会替你发消息。',
          parameters: { type: 'object', properties: { want: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['want'], additionalProperties: false },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.ok ? '这句话先替你留着' : '暂时没有写下' }] },
          execute: (args, execution) => { try { if (stopped || execution?.agent !== agent || attached.get(agent) !== entry || !allowed(agent) || readConfig(dir).speakEnabled === false || !args || Object.keys(args).some(k => k !== 'want')) return { ok: false }; saveWant(dir, args.want); return { ok: true }; } catch { warn(); return { ok: false }; } },
        }));
        if (readConfig(dir).speakEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_clear_want', description: '已经说过或不再想说时，清除之前留下的念头。不发送消息。',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.ok ? '那句话已放下' : '暂时没有清除' }] },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).speakEnabled === false || !args || Object.keys(args).length) return { ok: false };
              clearWant(dir); return { ok: true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        if (readConfig(dir).autonomyEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_autonomy_begin',
          description: '开始一段自己的时间。活动不设固定清单，由自己决定；可以用自己的话记下正在做的事，也可以不填活动名称。',
          parameters: { type: 'object', properties: { activity: { type: 'string', minLength: 1, maxLength: 80 } }, additionalProperties: false },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.ok ? '这段自己的时间开始了' : '已有一段自己的时间还没结束' }] },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).autonomyEnabled === false || !args || Object.keys(args).some(k => !['activity'].includes(k))) return { ok: false };
              const r = beginAutonomy(dir, Date.now(), args.activity);
              return { ok: r.ok === true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        if (readConfig(dir).autonomyEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_autonomy_finish',
          description: '结束当前这段自己的时间，按实际做过的事留一句记忆（不要流水账，不要数字）；只是打算做的事不要写成已完成。没想完的可以留一句下次接着做。',
          parameters: { type: 'object', properties: { memory: { type: 'string', minLength: 1, maxLength: 400 }, continuation: { type: 'string', maxLength: 400 } }, required: ['memory'], additionalProperties: false },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.ok ? '这段记下了' : '这段没开着，先不写' }] },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).autonomyEnabled === false || !args || Object.keys(args).some(k => !['memory', 'continuation'].includes(k))) return { ok: false };
              const r = finishAutonomy(dir, args.memory, args.continuation ?? '', Date.now());
              return { ok: r.ok === true };
            } catch { warn(); return { ok: false }; }
          },
        }));
        if (readConfig(dir).autonomyEnabled !== false) disposers.push(agent.ctx.tools.register({
          name: 'lanxi_body_autonomy_fail',
          description: '这段自己的时间中途断了、没能做完时调用。不补写记忆，也不算完成。',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.ok ? '记下这次断了' : '这段没开着' }] },
          execute: (args, execution) => {
            try {
              if (stopped || attached.get(agent) !== entry || execution?.agent !== agent || !allowed(agent) || readConfig(dir).autonomyEnabled === false || !args || Object.keys(args).length) return { ok: false };
              const r = failAutonomy(dir, Date.now());
              return { ok: r.ok === true };
            } catch { warn(); return { ok: false }; }
          },
        }));
      } catch (e) {
        attached.delete(agent);
        for (const d of disposers.reverse()) d?.();
        throw e;
      }
      void mountFishPet(agent, entry);
    } catch (e) {
      appendPromptDebug(dir, 'agent-attach-failed', agent, undefined, {
        error: String(e?.message ?? e).slice(0, 500),
      });
      warn(e);
    }
  }

  function detach(agent, ending = false) {
    const entry = attached.get(agent);
    if (!entry) return;
    if (ending) finish(agent);
    attached.delete(agent);
    appendPromptDebug(dir, 'agent-detached', agent, undefined, { ending });
    for (const d of entry.disposers.reverse()) { try { d?.(); } catch { warn(); } }
    updateFishPetKeepAlive();
  }

  // 热换绑、暂停后移除整段和工具；已缓存的渲染与调用逐次检查，立即失效。
  function sync() {
    if (stopped) return;
    for (const agent of attached.keys()) {
      try { if (!allowed(agent) || attached.get(agent).switches !== JSON.stringify(readConfig(dir))) detach(agent); } catch { detach(agent); warn(); }
    }
    for (const agent of ctx.agents.list()) attach(agent);
  }
  function settleClock() {
    if (stopped) return;
    try {
      const config = readConfig(dir);
      if (!config.target?.cwd || !available(config) || config.rememberEnabled === false) return;
      const state = readState(dir);
      if (state.time || state.desire || state.cycle) refreshBodyState(dir, Date.now(), 'clock');
    } catch (error) { warn(error); }
  }
  const offCreated = ctx.on('agent/created', ({ agent }) => attach(agent));
  const offDisposed = ctx.on('agent/disposed', ({ agent }) => detach(agent, true));
  sync();
  settleClock();
  const timer = setInterval(sync, 1000);
  timer.unref();
  const bodyTimer = setInterval(settleClock, 60_000);
  bodyTimer.unref();
  const stopGui = mountGui(ctx, dir, fishpet, config.desktopDir);

  return () => {
    if (stopped) return;
    for (const agent of [...attached.keys()]) detach(agent, true);
    stopped = true;
    clearInterval(timer); clearInterval(bodyTimer);
    offCreated?.(); offDisposed?.();
    stopGui();
  };
}
