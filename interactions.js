const META_CONTEXT = /(?:插件|源码|代码|机制|系统提示|提示词|记录工具|规则|需求|测试|识别|判定|分类|怎么判断|如何识别|功能|逻辑|设计|方案|实现|讨论|分析|修改|调整|例子|例如|比如|假设|原话|语气词)/u;

const INTIMATE_PATTERNS = [
  /(?:我|咱们?|好想|真想|特别想|很想|想|想要|希望能|让我|可以让我|能不能|给我).{0,5}(?:抱抱|抱你|拥抱|亲亲|亲你|亲吻|吻你|接吻|牵你的手|牵手|搂着你|贴着你|靠着你|摸摸你|摸你|抚摸你)(?:一下|一会儿|一口)?/u,
  /(?:可以|能|可不可以|能不能|允许我).{0,5}(?:抱抱|拥抱|抱|亲亲|亲吻|亲|吻|接吻|摸摸|摸|牵手|搂|贴|靠)(?:你|澜汐|小鱼)?(?:一下|一会儿|一口|吗|吧|好吗)?/u,
  /(?:抱抱|亲亲)(?:你|澜汐|小鱼)?(?:吧|呀|啊|嘛|好吗|好不好|一下|一会儿)?[！!。.\s]*$/u,
  /(?:给你|让我|我来).{0,5}(?:一个拥抱|抱一下|亲一下|亲一口|吻一下)/u,
];

const FLIRT_PATTERNS = [
  /(?:我|好想|真想|特别想|想|想要|故意).{0,5}(?:撩|逗|调戏|挑逗|勾引)(?:你|澜汐|小鱼)/u,
  /(?:可以|能|可不可以|能不能).{0,5}(?:撩|逗|调戏|挑逗|勾引)(?:你|澜汐|小鱼)(?:吗|一下)?/u,
  /(?:撩|逗|调戏|挑逗|勾引)(?:你|澜汐|小鱼)/u,
  /(?:你|澜汐|小鱼).{0,4}(?:真|好|太|很)?(?:性感|撩人|诱人|勾人)/u,
];

const CARE_PATTERNS = {
  eat: [
    /喂你.{0,8}(?:吃完|吃下|吃掉)(?:了|啦)?/u,
    /给你喂了.{0,8}(?:吃完|吃下|吃掉)/u,
    /(?:你|澜汐|小鱼).{0,5}(?:(?:已经|刚才|刚刚|刚)?吃(?:下|完|掉|过)(?:了|啦)|吃了)/u,
  ],
  rest: [
    /(?:你|澜汐|小鱼).{0,5}(?:正在休息|在休息|开始休息了?|开始睡觉了|已经睡下了|去休息了|睡着了)/u,
  ],
  wake: [
    /(?:你|澜汐|小鱼).{0,5}(?:刚刚睡醒|刚睡醒|刚醒了?|已经醒了|醒了|醒过来了|休息好了|休息完了|睡醒了)/u,
  ],
};

/**
 * Detect only clear user-directed flirting or intimate contact.
 * The raw message is inspected in memory and is never returned or persisted.
 */
export function detectDesireInteraction(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim().slice(0, 4000);
  if (!text || META_CONTEXT.test(text) ||
    /(?:我|咱们?).{0,3}(?:不想|不愿意|拒绝|不要|没想|没打算).{0,5}(?:抱|亲|吻|撩|逗|调戏|挑逗|勾引)|(?:不让|不许|不能|不可以|别让).{0,5}(?:抱|亲|吻|撩|逗|调戏|挑逗|勾引)/u.test(text)) return '';
  if (INTIMATE_PATTERNS.some(pattern => pattern.test(text))) return 'intimacy_expression';
  if (FLIRT_PATTERNS.some(pattern => pattern.test(text))) return 'flirt';
  return '';
}

/**
 * Detect only explicit reports that eating, resting, or waking actually happened.
 * Suggestions, questions, and hypothetical/plugin discussions never reset time.
 */
export function detectCareEvents(value) {
  if (typeof value !== 'string') return [];
  const text = value.replace(/\s+/g, ' ').trim().slice(0, 4000);
  if (!text || META_CONTEXT.test(text) || /[?？]|(?:吗|么|有没有|是不是|是否|要不要|还没|没吃|没休息|没醒)/u.test(text)) return [];
  const events = [];
  if (CARE_PATTERNS.eat.some(pattern => pattern.test(text))) events.push('eat');
  if (CARE_PATTERNS.wake.some(pattern => pattern.test(text))) events.push('wake');
  else if (CARE_PATTERNS.rest.some(pattern => pattern.test(text))) events.push('rest');
  return events;
}

export function messageText(message) {
  if (typeof message === 'string') return message.slice(0, 4000);
  if (!message || typeof message !== 'object') return '';
  if (typeof message.text === 'string') return message.text.slice(0, 4000);
  if (typeof message.content === 'string') return message.content.slice(0, 4000);
  if (!Array.isArray(message.content)) return '';
  return message.content
    .map(block => typeof block === 'string' ? block : typeof block?.text === 'string' ? block.text : '')
    .filter(Boolean)
    .join(' ')
    .slice(0, 4000);
}

export function messageSource(message) {
  const kind = message?.source?.kind;
  return typeof kind === 'string' ? kind : '';
}
// 谁说的话才算「人说的」。用白名单：认得出的通道才放进来。
// 通道名会加（qq、微信、别的），到时候往这里补一个就行，不确定的宁可放过。
const HUMAN_SOURCES = new Set(['user', 'aurabot']);

export function isHumanSource(source) {
  return !source || HUMAN_SOURCES.has(source);
}

export function messageEventId(payload, message) {
  for (const value of [
    message?.id, message?.eventId, payload?.id, payload?.eventId,
  ]) {
    if (typeof value === 'string' && value) return `global:${value}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `global:${value}`;
  }
  for (const value of [message?.seq, payload?.seq]) {
    if (typeof value === 'string' && value) return `local:${value}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `local:${value}`;
  }
  return '';
}
