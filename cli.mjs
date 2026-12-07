import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { available, checkpoint, clearWant, readConfig, readState, renderState, saveCare, saveFeel, saveWant, startTime, updateConfig } from './store.js';
import { autonomySummary, beginAutonomy, failAutonomy, finishAutonomy } from './autonomy.js';

const argv = process.argv.slice(2);
const i = argv.indexOf('--data-dir');
let dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'lanxi-body');
if (i !== -1) {
  if (!argv[i + 1]) throw new Error('--data-dir 后需要路径');
  dir = resolve(argv[i + 1]); argv.splice(i, 2);
}
const [cmd, ...rest] = argv;
function writable(kind = 'rememberEnabled') {
  const c = readConfig(dir);
  if (!available(c) || (kind && c[kind] === false)) throw new Error('身体写入已暂停或关闭');
}
try {
  switch (cmd) {
    case 'bind': {
      const cwd = rest.length === 1 ? rest[0] : rest.length === 2 ? rest[1] : '';
      if (!cwd) throw new Error('bind 需要工作区路径');
      updateConfig(dir, c => ({ ...c, target: { cwd: resolve(cwd) } }));
      console.log('已绑定工作区；该工作区内的对话共用身体状态'); break;
    }
    case 'remember':
      writable();
      if (rest.length !== 1) throw new Error('remember 需要一段加引号的感觉');
      saveFeel(dir, rest[0]); console.log('这份感觉已留下'); break;
    case 'want':
      writable('speakEnabled');
      if (rest.length !== 1) throw new Error('want 需要一段加引号的话');
      saveWant(dir, rest[0]); console.log('这句话先替你留着'); break;
    case 'clear-want':
      writable(null);
      clearWant(dir); console.log('那句话已放下'); break;
    case 'read': {
      const c = readConfig(dir);
      if (!available(c)) { console.log('身体提示已暂停或关闭'); break; }
      const now = Date.now();
      console.log(renderState(readState(dir), now, c) || '还没有留下感觉'); break;
    }
    case 'time-on':
      writable();
      startTime(dir);
      updateConfig(dir, c => ({ ...c, timeEnabled: true }));
      console.log('时间层已启用，原来的感觉保留'); break;
    case 'time-off':
      updateConfig(dir, c => ({ ...c, timeEnabled: false }));
      console.log('时间层已关闭，时间状态保留'); break;
    case 'care':
      writable();
      if (rest.length !== 1 || readConfig(dir).timeEnabled !== true) throw new Error('care 需要已启用时间层和身体事件');
      saveCare(dir, rest[0]); console.log('身体记下了'); break;
    case 'pause':
      updateConfig(dir, c => ({ ...c, pausedUntil: new Date(Date.now() + 86400000).toISOString() }));
      console.log('身体提示已暂停一天'); break;
    case 'resume':
      updateConfig(dir, c => { const { pausedUntil, ...next } = c; return { ...next, enabled: true }; });
      console.log('已恢复'); break;
    case 'off':
      updateConfig(dir, c => ({ ...c, enabled: false })); console.log('已关闭'); break;
    case 'checkpoint':
      writable();
      if (rest.length !== 1) throw new Error('checkpoint 需要当前会话 ID');
      checkpoint(dir, rest[0]); console.log('已记下会话收尾'); break;
    case 'autonomy': {
      const [action, value, continuation] = rest;
      writable();
      if (action === 'begin') {
        const result = beginAutonomy(dir, Date.now(), value);
        if (!result.ok) throw new Error(result.reason === 'running' ? '这段自己的时间还在进行' : '这段自己的时间无法开始');
        console.log(`这段自己的时间已开始${result.state.activity ? `：${result.state.activity}` : ''}`); break;
      }
      if (action === 'finish') {
        if (!value) throw new Error('autonomy finish 需要一句记忆');
        const result = finishAutonomy(dir, value, continuation ?? '');
        if (!result.ok) throw new Error('当前没有可收尾的自主时段');
        console.log('这段自己的时间已留下记忆'); break;
      }
      if (action === 'fail') { const result = failAutonomy(dir); if (!result.ok) throw new Error('当前没有可结束的自主时段'); console.log('这段自己的时间已停止，未记为完成'); break; }
      if (action === 'read') { console.log(JSON.stringify(autonomySummary(readState(dir).autonomy), null, 2)); break; }
      throw new Error('用法：autonomy begin [活动名称] | finish 记忆 [未完成事项] | fail | read');
    }
    default: throw new Error('用法：node cli.mjs [--data-dir 路径] bind 工作区 | remember 感觉 | read | pause | resume | off | checkpoint 会话ID | time-on | time-off | care eat/rest/wake/company | autonomy begin/finish/fail/read');
  }
} catch (e) { console.error(e.message); process.exitCode = 1; }
