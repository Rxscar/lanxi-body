window.__ModuleLoader__.load({
  id: 'dsh-lanxi-body',
  factory: require => {
    const React = require('react');
    const h = React.createElement;
    const css = `
      .lb-root{max-width:760px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
      .lb-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
      .lb-title{font-size:17px;font-weight:600;margin:0}.lb-status{font-size:12px;color:var(--dsw-alias-label-secondary)}
      .lb-section{border-top:1px solid var(--dsw-alias-border-l2);padding:16px 0}.lb-section h3{font-size:13px;margin:0 0 10px;font-weight:600}
      .lb-preview{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:12px;min-height:54px}
      .lb-body-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px}
      .lb-body-state{min-width:0;padding:8px 0;border-top:2px solid var(--dsw-alias-border-l2)}
      .lb-body-state strong{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);font-weight:500}
      .lb-body-state span{display:block;margin-top:4px;overflow-wrap:anywhere}
      .lb-audit{margin:0;padding:0;list-style:none}.lb-audit li{padding:7px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}.lb-audit time{display:block;color:var(--dsw-alias-label-secondary);font-size:12px}
      .lb-activity-status{display:block;font-weight:600;margin-top:4px}
      .lb-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px}
      .lb-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:42px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .lb-switch span{min-width:0}.lb-switch input{accent-color:var(--dsw-alias-state-business-primary);width:16px;height:16px;flex:none}
      .lb-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.lb-field{display:grid;gap:5px;min-width:0;flex:1 1 220px}
      .lb-field label{color:var(--dsw-alias-label-secondary);font-size:12px}.lb-field input,.lb-field select{box-sizing:border-box;width:100%;height:32px;padding:5px 8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:5px}
      .lb-button{border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);padding:5px 10px;min-height:30px;cursor:pointer}
      .lb-button:disabled{opacity:.45;cursor:default}.lb-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
      .lb-error{color:var(--dsw-alias-state-error-primary);margin:8px 0}.lb-muted{color:var(--dsw-alias-label-secondary);font-size:12px}.lb-actions{margin-top:10px}
      @media(max-width:760px){.lb-body-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:560px){.lb-grid{grid-template-columns:1fr}.lb-body-grid{grid-template-columns:1fr}.lb-head{align-items:flex-start;flex-direction:column}}
    `;
    const flagLabels = { enabled: '身体启用', timeEnabled: '时间感觉', rememberEnabled: '记录感觉', speakEnabled: '保留想说的话', machineInPrompt: '显示机器信息', autonomyThoughtEnabled: '定价谷时自主判断' };
    const defaults = { enabled: true, timeEnabled: false, rememberEnabled: true, speakEnabled: true, machineInPrompt: false, autonomyThoughtEnabled: true };
    const activityStatuses = { running: '进行中', completed: '已完成', idle: '已结束', failed: '中断' };
    const activityTime = at => {
      const date = new Date(at);
      return Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
        : '时间未知';
    };
    const auditAge = at => {
      const age = Math.max(0, Date.now() - Date.parse(at));
      if (age < 60 * 60 * 1000) return '刚刚';
      if (age < 6 * 60 * 60 * 1000) return '稍早';
      if (age < 24 * 60 * 60 * 1000) return '今天较早';
      if (age < 48 * 60 * 60 * 1000) return '昨天';
      if (age < 7 * 24 * 60 * 60 * 1000) return '几天前';
      return '更早';
    };
    const bodyDimensionLabels = { energy: '能量', hunger: '饿', stuffy: '闷', desire: '性欲' };
    const api = async (method, body) => {
      const r = await fetch('/lanxi-body/panel', { method, headers: { 'x-lanxi-body': 'panel', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || '操作未完成');
      return data;
    };
    function BodyPanel() {
      const [data, setData] = React.useState(null);
      const [draft, setDraft] = React.useState(null);
      const [error, setError] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const draftRef = React.useRef(null);
      const savedDraft = React.useRef(null);
      const savedRevision = React.useRef(null);
      const copyConfig = config => ({ ...config, target: { ...config.target } });
      const load = React.useCallback(async () => {
        try {
          const next = await api('GET');
          const currentDraft = draftRef.current;
          if (currentDraft && savedDraft.current !== JSON.stringify(currentDraft)) {
            setData(current => current ? { ...next, config: current.config, revision: current.revision } : next);
          } else {
            const fresh = copyConfig(next.config);
            savedDraft.current = JSON.stringify(fresh);
            savedRevision.current = next.revision;
            draftRef.current = fresh;
            setData(next);
            setDraft(fresh);
          }
          setError('');
        } catch (e) { setError(e.message); }
      }, []);
      React.useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [load]);
      const change = (key, value) => setDraft(current => { const next = { ...current, [key]: value }; draftRef.current = next; return next; });
      const target = (key, value) => setDraft(current => { const next = { ...current, target: { ...current.target, [key]: value } }; draftRef.current = next; return next; });
      const act = async (action, patch) => { setBusy(true); setError(''); try { const next = await api('POST', { action, revision: savedRevision.current ?? data.revision, ...(patch ? { patch } : {}) }); const fresh = copyConfig(next.config); savedDraft.current = JSON.stringify(fresh); savedRevision.current = next.revision; draftRef.current = fresh; setData(next); setDraft(fresh); } catch (e) { setError(e.message); } finally { setBusy(false); } };
      const dirty = data && draft && JSON.stringify(draft) !== JSON.stringify(data.config);
      return h('div', { className: 'lb-root' },
        h('div', { className: 'lb-head' }, h('h2', { className: 'lb-title' }, '鱼的身体'), h('span', { className: 'lb-status' }, data ? !data.bound ? '等待工作区对话' : data.active ? '运行中' : '已暂停或关闭' : '读取中')),
        error && h('p', { className: 'lb-error', role: 'alert' }, error),
        !data || !draft ? null : h(React.Fragment, null,
          h('section', { className: 'lb-section' }, h('h3', null, '当前状态'), h('div', { className: 'lb-preview' }, data.preview || '暂无可显示的身体状态')),
          h('section', { className: 'lb-section' }, h('h3', null, '身体状态'), data.bodyStatuses
            ? h(React.Fragment, null,
                h('div', { className: 'lb-body-grid' }, ...[['fatigue', '能量'], ['hunger', '饿'], ['company', '闷'], ['desire', '性欲'], ['period', '生理期']].map(([key, label]) => h('div', { className: 'lb-body-state', key }, h('strong', null, label), h('span', null, data.bodyStatuses[key] ?? '时间层未启用')))),
                h('p', { className: 'lb-muted' }, '闷意按最近一次陪伴或自主活动计时：约 24.5 小时后有点闷，约 48.25 小时后很闷；活动进行中按开始时刻，结束或中断后按结束时刻。能量由昼夜变化和醒来后的时间共同决定；rest 开始休息时暂停扣减，wake 后从零计时。夜间刚醒也可能有些倦；若休息时插件离线，回来后单记 wake 也有效；若记了 rest 却漏掉 wake，会一直按仍在休息处理。'))
            : h('div', { className: 'lb-muted' }, data.active ? '身体时间状态尚未启用' : '当前工作区未启用身体状态')),
          h('section', { className: 'lb-section' }, h('h3', null, '身体变化记录'), data.bodyAudit?.length
            ? h('ul', { className: 'lb-audit' }, ...data.bodyAudit.map((item, i) => h('li', { key: `${item.at}-${item.dimension}-${i}` }, h('time', null, auditAge(item.at)), `${bodyDimensionLabels[item.dimension] ?? '身体'}：${item.reason}`)))
            : h('div', { className: 'lb-muted' }, '还没有留下身体变化记录')),
          h('section', { className: 'lb-section' }, h('h3', null, '性欲状态'), h('div', { className: 'lb-preview' }, data.bodyStatuses?.desire ?? '暂无可显示的状态'), h('ul', { className: 'lb-audit' }, ...data.desireAudit.slice().reverse().map((item, i) => h('li', { key: `${item.at}-${i}` }, h('time', null, auditAge(item.at)), `${item.transition === 'rise' ? '浮起' : item.transition === 'deepen' ? '重新浮起' : item.transition === 'settle' ? '落' : '回到静'}：${item.reason}`)))),
          h('section', { className: 'lb-section' }, h('h3', null, '生理期变化记录'), h('div', { className: 'lb-preview' }, data.bodyStatuses?.period ?? '暂无可显示的状态'), data.cycleAudit?.length ? h('ul', { className: 'lb-audit' }, ...data.cycleAudit.slice().reverse().map((item, i) => h('li', { key: `${item.at}-${i}` }, h('time', null, auditAge(item.at)), `${item.transition === 'menstrual' ? '经期' : item.transition === 'ovulation' ? '排卵期' : item.transition.includes('follicular') ? '卵泡期' : '黄体期'}：${item.reason}`))) : null),
          h('section', { className: 'lb-section' }, h('h3', null, '自主生活'),
            h('div', { className: 'lb-preview' },
              data.autonomy.status === 'never' ? '还没有留下自主生活记录'
                : data.autonomy.status === 'running'
                  ? `${data.autonomy.activity ? `活动：${data.autonomy.activity}` : '这段自己的时间'} · 进行中 · 开始于 ${activityTime(data.autonomy.startedAt)}`
                  : data.autonomy.memory || (data.autonomy.status === 'failed' ? '上次自己的时间中途停下了' : '今天没有留下新的记忆'),
              data.autonomy.continuation && h('p', { className: 'lb-muted' }, `还没想完：${data.autonomy.continuation}`)),
            data.autonomyHistory?.length
              ? h('ul', { className: 'lb-audit' }, ...data.autonomyHistory.slice(-20).reverse().map((item, i) => h('li', { key: `${item.startedAt}-${i}` },
                  h('time', null, `开始于 ${activityTime(item.startedAt)}${item.endedAt ? ` · 结束于 ${activityTime(item.endedAt)}` : ''}`),
                  h('span', { className: 'lb-activity-status' }, `${item.activity || '自己的时间'} · ${activityStatuses[item.status] ?? '已记录'}`),
                  item.memory && h('span', null, item.memory),
                  item.continuation && h('div', { className: 'lb-muted' }, `还没想完：${item.continuation}`))))
              : h('div', { className: 'lb-muted' }, '还没有活动历史')),
          h('section', { className: 'lb-section' }, h('h3', null, '自主念头记录'), h('div', { className: 'lb-preview' }, data.thought ? `${data.thought.idea || '这次没有形成具体念头'}\n${data.thought.reason}` : '还没有自主判断记录')),
          h('section', { className: 'lb-section' }, h('h3', null, '运行设置'), h('div', { className: 'lb-grid' }, Object.entries(flagLabels).map(([key, label]) => h('label', { className: 'lb-switch', key }, h('span', null, label), h('input', { type: 'checkbox', checked: draft[key] ?? defaults[key], onChange: e => change(key, e.target.checked) })))), h('div', { className: 'lb-row lb-actions' }, h('div', { className: 'lb-field' }, h('label', null, '官方 DeepSeek API 地址'), h('input', { value: draft.autonomyPricingEndpoint || '', placeholder: 'https://api.deepseek.com/anthropic', onChange: e => change('autonomyPricingEndpoint', e.target.value) })), h('div', { className: 'lb-row lb-actions' }, h('button', { className: 'lb-button', disabled: busy || !dirty, onClick: () => act('config', Object.fromEntries(Object.keys(flagLabels).map(k => [k, draft[k] ?? defaults[k]]).concat([['autonomyPricingEndpoint', draft.autonomyPricingEndpoint || ''], ['target', draft.target]]))) }, '保存设置'), h('button', { className: 'lb-button', disabled: busy, onClick: () => act('pause') }, '暂停一天'), h('button', { className: 'lb-button', disabled: busy, onClick: () => act('resume') }, '恢复')))),
          h('section', { className: 'lb-section' }, h('h3', null, '工作区绑定'), h('div', { className: 'lb-row' }, h('div', { className: 'lb-field' }, h('label', null, '活动工作区'), h('select', { value: data.workspaces.some(w => w.cwd.toLowerCase() === draft.target?.cwd?.toLowerCase()) ? draft.target.cwd : '', onChange: e => { if (e.target.value) setDraft(current => ({ ...current, target: { cwd: e.target.value } })); } }, h('option', { value: '' }, '选择工作区'), data.workspaces.map(w => h('option', { key: w.cwd, value: w.cwd }, w.cwd))))), h('div', { className: 'lb-row lb-actions' }, h('div', { className: 'lb-field' }, h('label', null, '工作区路径'), h('input', { value: draft.target?.cwd || '', onChange: e => setDraft(current => ({ ...current, target: { cwd: e.target.value } })) })))),
          h('section', { className: 'lb-section' }, h('h3', null, '未说的话'), h('div', { className: 'lb-preview' }, data.want?.text || (data.hasWant ? '当前已隐藏' : '没有留下的话')), h('div', { className: 'lb-row lb-actions' }, h('button', { className: 'lb-button', disabled: busy || !data.hasWant, onClick: () => act('clear-want') }, '清除这句话')))
        )
      );
    }
    function apply(ctx) {
      const style = document.createElement('style'); style.textContent = css; document.head.append(style);
      let disposed = false, disposeEntry, timer;
      const slots = ctx.get?.('slots') || ctx.slots;
      const register = () => { if (disposed || !slots) return; try { disposeEntry = slots.register({ name: 'settings.section', id: 'lanxi-body', order: 27, label: '鱼的身体', inject: () => ({}) }, BodyPanel); } catch { timer = setTimeout(register, 400); } };
      register();
      ctx.effect(() => () => { disposed = true; clearTimeout(timer); disposeEntry?.(); style.remove(); }, 'lanxi-body: settings panel');
    }
    return { apply, inject: {} };
  },
});
