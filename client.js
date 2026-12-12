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
      .lb-field label{color:var(--dsw-alias-label-secondary);font-size:12px}.lb-field input,.lb-field select,.lb-field textarea{box-sizing:border-box;width:100%;min-height:32px;padding:5px 8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:5px;font:inherit}
      .lb-button{border:1px solid var(--dsw-alias-border-l2);border-radius:5px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);padding:5px 10px;min-height:30px;cursor:pointer}
      .lb-button:disabled{opacity:.45;cursor:default}.lb-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
      .lb-error{color:var(--dsw-alias-state-error-primary);margin:8px 0}.lb-muted{color:var(--dsw-alias-label-secondary);font-size:12px}.lb-actions{margin-top:10px}
      .lb-tabs{display:flex;gap:6px;border-bottom:1px solid var(--dsw-alias-border-l2);margin:0 0 4px;padding-bottom:8px}
      .lb-tab{border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);padding:7px 12px;cursor:pointer}
      .lb-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2)}
      .lb-card{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:12px;margin:9px 0}
      .lb-card h4{font-size:13px;margin:0 0 8px}.lb-range{width:min(420px,100%);accent-color:var(--dsw-alias-state-business-primary)}
      .lb-file{display:inline-flex;align-items:center;border:1px dashed var(--dsw-alias-border-l2);border-radius:6px;padding:8px 11px;cursor:pointer;color:var(--dsw-alias-label-primary)}
      .lb-file input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
      .lb-progress{height:5px;border-radius:5px;overflow:hidden;background:var(--dsw-alias-bg-layer-2);margin-top:7px}
      .lb-progress span{display:block;height:100%;background:var(--dsw-alias-state-business-primary);transition:width .15s}
      .lb-keyframes{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:7px;margin:8px 0}
      .lb-keyframes .lb-field{flex:1 1 95px}.lb-keyframes input,.lb-keyframes select{height:30px}
      .lb-curve-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .lb-advanced{margin-top:8px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1)}
      .lb-advanced summary{color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
      .lb-status-ok{color:var(--dsw-alias-state-success-primary);font-size:12px}
      @media(max-width:760px){.lb-body-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:560px){.lb-grid{grid-template-columns:1fr}.lb-body-grid{grid-template-columns:1fr}.lb-head{align-items:flex-start;flex-direction:column}}
    `;
    const flagLabels = { enabled: '身体启用', timeEnabled: '时间感觉', rememberEnabled: '记录感觉', speakEnabled: '保留想说的话', machineInPrompt: '显示机器信息', autonomyThoughtEnabled: '定价谷时自主判断' };
    const defaults = { enabled: true, timeEnabled: false, rememberEnabled: true, speakEnabled: true, machineInPrompt: false, autonomyThoughtEnabled: true };
    const parameterNames = {
      ParamAngleX: '头部左右', ParamAngleY: '头部上下', ParamAngleZ: '头部倾斜',
      ParamBodyAngleX: '身体左右', ParamBodyAngleY: '身体上下', ParamBodyAngleZ: '身体倾斜',
      ParamEyeLOpen: '左眼睁开程度', ParamEyeROpen: '右眼睁开程度',
      ParamEyeBallX: '眼球左右', ParamEyeBallY: '眼球上下',
      ParamBrowLY: '左眉高度', ParamBrowRY: '右眉高度',
      ParamMouthOpenY: '嘴巴张合', ParamMouthForm: '嘴型',
      ParamBreath: '呼吸幅度',
    };
    const parameterLabel = id => `${parameterNames[id] || '其他模型部位'}（${id}）`;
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
    const uploadApi = async (method, action, options = {}) => {
      const r = await fetch('/lanxi-body/upload', {
        method,
        headers: { 'x-lanxi-body': 'panel', 'x-panel-upload-action': action, ...(options.headers || {}) },
        body: options.body,
        cache: 'no-store',
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || '文件导入没有完成');
      return data;
    };
    function PetManagement() {
      const [pet, setPet] = React.useState(null);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [tab, setTab] = React.useState('model');
      const [modelPath, setModelPath] = React.useState('');
      const [motionPath, setMotionPath] = React.useState('');
      const [scale, setScale] = React.useState(1);
      const [speech, setSpeech] = React.useState(null);
      const [apiKey, setApiKey] = React.useState('');
      const [clearApiKey, setClearApiKey] = React.useState(false);
      const [progress, setProgress] = React.useState(null);
      const [parameters, setParameters] = React.useState([]);
      const [editor, setEditor] = React.useState(null);
      const [sourcePath, setSourcePath] = React.useState('');
      const [newParameter, setNewParameter] = React.useState('');
      const [poseTransition, setPoseTransition] = React.useState(1.15);
      const [holdPose, setHoldPose] = React.useState(true);
      const [appearanceShape, setAppearanceShape] = React.useState('');
      const [appearanceExpressions, setAppearanceExpressions] = React.useState(null);
      const selectedShape = appearanceShape || pet?.appearance?.shape || '';
      const selectedExpressions = appearanceExpressions ?? pet?.appearance?.enabledExpressions ?? [];

      const desktop = React.useCallback(async (operation, payload = {}) =>
        api('POST', { action: 'desktop', operation, payload }), []);
      const acceptState = next => {
        setPet(next);
        setModelPath(next.activeModel || next.models?.[0]?.path || '');
        setMotionPath(next.activeMotionLibrary || '');
        setScale(next.scale ?? 1);
        setSpeech(next.speech ? { ...next.speech } : null);
        setAppearanceShape(next.appearance?.shape || '');
        setAppearanceExpressions(next.appearance?.enabledExpressions ? [...next.appearance.enabledExpressions] : null);
      };
      const loadPet = React.useCallback(async () => {
        setError('');
        try { acceptState(await desktop('state')); }
        catch (e) { setError(e.message); }
      }, [desktop]);
      React.useEffect(() => { void loadPet(); }, [loadPet]);

      const upload = async (kind, file, field) => {
        setBusy(true); setError(''); setNotice(''); setProgress({ percent: 0, label: file.name });
        let uploadId;
        try {
          const started = await uploadApi('POST', 'start', {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind, name: file.name, size: file.size }),
          });
          uploadId = started.uploadId;
          for (let offset = 0; offset < file.size; offset += started.chunkSize) {
            const end = Math.min(file.size, offset + started.chunkSize);
            await uploadApi('PUT', 'chunk', {
              headers: {
                'x-panel-upload-id': uploadId,
                'x-panel-upload-offset': String(offset),
                'content-type': 'application/octet-stream',
              },
              body: file.slice(offset, end),
            });
            setProgress({ percent: Math.round(end / file.size * 100), label: file.name });
          }
          const result = await uploadApi('POST', 'finish', { headers: { 'x-panel-upload-id': uploadId } });
          if (result.kind === 'model-zip') {
            const importedPath = result.imported?.imported;
            acceptState(result.imported?.state || await desktop('state'));
            if (importedPath) setModelPath(importedPath);
            setNotice('模型已导入，选中后点“应用模型”即可切换。');
          } else if (result.kind === 'motion-zip') {
            const importedPath = result.imported?.imported;
            const next = result.imported?.state || await desktop('state');
            acceptState(next);
            if (importedPath) setMotionPath(importedPath);
            setTab('motion');
            setNotice('动作库已导入，选中后点“应用动作库”即可使用。');
          } else {
            const importedPath = result.imported?.imported;
            setSpeech(current => ({ ...current, [field]: importedPath }));
            setNotice('语音资源已导入；请确认推理服务能读取显示的路径。');
          }
          setProgress(null);
        } catch (e) {
          if (uploadId) { try { await uploadApi('DELETE', 'cancel', { headers: { 'x-panel-upload-id': uploadId } }); } catch { } }
          setError(e.message);
          setProgress(null);
        } finally { setBusy(false); }
      };
      const filePicker = (kind, label, accept, field) => h('label', { className: 'lb-file' },
        h('input', { type: 'file', accept, disabled: busy, onChange: e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(kind, file, field);
        } }), label);
      const saveScale = async () => {
        setBusy(true); setError(''); setNotice('');
        try { acceptState(await desktop('set-scale', { scale: Number(scale) })); setNotice('桌宠大小已应用。'); }
        catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const saveAppearance = async () => {
        setBusy(true); setError(''); setNotice('');
        try {
          acceptState(await desktop('set-appearance', { shape: selectedShape, expressions: selectedExpressions }));
          setNotice('桌宠形态和模型差分已应用。');
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const applyModel = async () => {
        setBusy(true); setError(''); setNotice('');
        try { acceptState(await desktop('apply-model', { modelPath, motionPath: motionPath || null })); setNotice('模型和动作设置已应用。'); }
        catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const applyMotion = async () => {
        setBusy(true); setError(''); setNotice('');
        try { acceptState(await desktop('apply-motion', { motionPath: motionPath || null })); setNotice('动作库已应用。'); }
        catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const loadEditor = async () => {
        setBusy(true); setError(''); setNotice('');
        try {
          const result = await desktop('motion-data');
          setParameters(result.parameters || []);
          if (!newParameter && result.parameters?.[0]) setNewParameter(result.parameters[0].id);
          setEditor({ name: '新动作', duration: 2, fps: 30, loop: false, curves: [] });
          setSourcePath('');
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const openEditorMotion = async () => {
        if (!sourcePath) return;
        setBusy(true); setError(''); setNotice('');
        try {
          const result = await desktop('load-motion', { sourcePath });
          setParameters(result.parameters || []);
          setEditor(result.draft);
          setSourcePath(result.sourcePath);
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const playSelectedMotion = async () => {
        if (!sourcePath) return;
        setBusy(true); setError(''); setNotice('');
        try {
          const result = await desktop('play-motion', { sourcePath });
          setNotice(result.message || '动作已开始播放。');
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const applyMotionPose = async () => {
        if (!sourcePath) return;
        setBusy(true); setError(''); setNotice('');
        try {
          const result = await desktop('pose-from-motion', {
            sourcePath,
            transitionSeconds: Number(poseTransition),
            hold: holdPose,
          });
          setNotice(result.message || '已过渡到选中动作的终点姿势。');
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const changeEditor = patch => setEditor(current => current ? { ...current, ...patch } : current);
      const updateEditor = changeEditor;
      const addCurve = () => {
        const parameter = parameters.find(item => item.id === newParameter);
        if (!parameter || editor?.curves.some(curve => curve.id === parameter.id)) return;
        const duration = Number(editor.duration) || 2;
        setEditor(current => ({ ...current, curves: [...current.curves, {
          id: parameter.id,
          keyframes: [
            { time: 0, value: parameter.default, interpolation: 'linear' },
            { time: duration, value: parameter.default, interpolation: 'linear' },
          ],
        }] }));
      };
      const updateCurve = (index, patch) => setEditor(current => ({
        ...current,
        curves: current.curves.map((curve, at) => at === index ? { ...curve, ...patch } : curve),
      }));
      const updateKeyframe = (curveIndex, keyIndex, key, value) => setEditor(current => ({
        ...current,
        curves: current.curves.map((curve, ci) => ci !== curveIndex ? curve : {
          ...curve,
          keyframes: curve.keyframes.map((frame, ki) => ki === keyIndex ? { ...frame, [key]: value === '' ? null : key === 'interpolation' ? value : Number(value) } : frame),
        }),
      }));
      const addKeyframe = curveIndex => setEditor(current => ({
        ...current,
        curves: current.curves.map((curve, ci) => {
          if (ci !== curveIndex || curve.keyframes.length < 2) return curve;
          const ordered = curve.keyframes.slice().sort((a, b) => Number(a.time) - Number(b.time));
          const previous = ordered[ordered.length - 2], last = ordered[ordered.length - 1];
          const time = (Number(previous.time) + Number(last.time)) / 2;
          if (!Number.isFinite(time) || time - Number(previous.time) < 0.0001 || Number(last.time) - time < 0.0001) return curve;
          return {
            ...curve,
            keyframes: [
              ...ordered.slice(0, -1),
              { time, value: previous.value, interpolation: 'linear' },
              ordered.at(-1),
            ],
          };
        }),
      }));
      const removeKeyframe = (curveIndex, keyIndex) => setEditor(current => ({
        ...current,
        curves: current.curves.map((curve, ci) => ci !== curveIndex ? curve : {
          ...curve, keyframes: curve.keyframes.filter((_, ki) => ki !== keyIndex),
        }),
      }));
      const saveEditor = async () => {
        setBusy(true); setError(''); setNotice('');
        try {
          const result = await desktop('save-motion', { sourcePath: sourcePath || null, draft: editor });
          acceptState(result.state);
          setSourcePath(result.sourcePath);
          setNotice(`动作“${result.name}”已检查、保存并应用；可以选中后播放。`);
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const saveSpeech = async () => {
        setBusy(true); setError(''); setNotice('');
        try {
          const next = await desktop('save-speech', {
            speech: { ...speech, ...(apiKey.trim() ? { apiKey } : {}), clearApiKey },
          });
          acceptState(next);
          setApiKey(''); setClearApiKey(false);
          setNotice('语音设置已保存。');
        } catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const testSpeech = async () => {
        setBusy(true); setError(''); setNotice('');
        try { const result = await desktop('test-speech'); setNotice(result.message || '测试语音已开始播放。'); }
        catch (e) { setError(e.message); }
        finally { setBusy(false); }
      };
      const field = (label, key, placeholder = '') => h('div', { className: 'lb-field', key },
        h('label', null, label),
        h('input', { value: speech?.[key] || '', placeholder, disabled: busy, onChange: e => setSpeech(current => ({ ...current, [key]: e.target.value })) }));

      return h(React.Fragment, null,
        h('div', { className: 'lb-tabs', role: 'tablist', 'aria-label': '桌宠管理' },
          ...[['model', '模型与大小'], ['motion', '动作库与编辑'], ['voice', '语音设置']].map(([key, label]) =>
            h('button', { className: 'lb-tab', type: 'button', role: 'tab', 'aria-selected': tab === key, key, disabled: busy, onClick: () => setTab(key) }, label))),
        error && h('p', { className: 'lb-error', role: 'alert' }, error),
        notice && h('p', { className: 'lb-status-ok', role: 'status' }, notice),
        progress && h(React.Fragment, null,
          h('div', { className: 'lb-muted' }, `正在导入 ${progress.label}：${progress.percent}%`),
          h('div', { className: 'lb-progress', 'aria-label': '文件上传进度' }, h('span', { style: { width: `${progress.percent}%` } }))),
        !pet ? h('section', { className: 'lb-section' },
          h('p', { className: 'lb-muted' }, error ? '桌宠管理接口没有连接。确认桌宠构建完成后，点击刷新重试。' : '正在读取桌宠设置…'),
          h('button', { className: 'lb-button', disabled: busy, onClick: () => void loadPet() }, '刷新桌宠状态'))
          : tab === 'model' ? h(React.Fragment, null,
            h('section', { className: 'lb-section' },
              h('h3', null, '桌宠形态与模型差分'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' },
                  h('label', null, '桌宠形态'),
                  h('select', {
                    value: selectedShape, disabled: busy,
                    onChange: e => setAppearanceShape(e.target.value),
                  }, ...(pet.appearance?.shapes || []).map(item => h('option', { key: item.id, value: item.id }, item.label)))),
                h('button', { className: 'lb-button', disabled: busy || !selectedShape, onClick: () => void saveAppearance() }, '应用形态和差分')),
              h('h4', null, '当前模型的差分与表情'),
              h('p', { className: 'lb-muted' }, '开关按当前模型 Exp3 文件自动列出，名称就是文件名。不同模型的选择分别保存；这里只切换显示，不会改模型文件。'),
              pet.appearance?.expressions?.length
                ? h('div', { className: 'lb-grid' }, ...pet.appearance.expressions.map(item =>
                  h('label', { className: 'lb-switch', key: item.name, title: item.name },
                    h('span', null, item.name),
                  h('input', {
                    type: 'checkbox', checked: selectedExpressions.includes(item.name), disabled: busy,
                    onChange: e => setAppearanceExpressions(current => {
                      const selected = current ?? pet.appearance?.enabledExpressions ?? [];
                      return e.target.checked
                        ? [...selected, item.name]
                        : selected.filter(expression => expression !== item.name);
                    }),
                  }))))
                : h('p', { className: 'lb-muted' }, '当前模型没有可切换的 Exp3 差分文件。')),
            h('section', { className: 'lb-section' },
              h('h3', null, '模型'),
              h('p', { className: 'lb-muted' }, pet.models?.length ? `桌宠当前使用：${pet.models.find(item => item.path === pet.activeModel)?.name || '未识别模型'}` : '还没有可用模型。导入一个包含 Live2D 模型文件的 ZIP 包开始设置。'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' }, h('label', null, '选择模型'), h('select', { value: modelPath, disabled: busy, onChange: e => setModelPath(e.target.value) },
                  h('option', { value: '' }, '选择模型'), ...(pet.models || []).map(item => h('option', { key: item.path, value: item.path }, `${item.name} · 自带动作 ${item.builtInMotions} 个`)))),
                h('div', { className: 'lb-field' }, h('label', null, '附加动作库'), h('select', { value: motionPath, disabled: busy, onChange: e => setMotionPath(e.target.value) },
                  h('option', { value: '' }, '仅使用模型自带动作'), ...(pet.motionLibraries || []).map(item => h('option', { key: item.path, value: item.path }, `${item.name} · ${item.motions} 个动作`))))),
              h('div', { className: 'lb-row lb-actions' },
                h('button', { className: 'lb-button', disabled: busy || !modelPath, onClick: () => void applyModel() }, '应用模型和动作设置'),
                filePicker('model-zip', '导入模型 ZIP', '.zip,application/zip'))),
            h('section', { className: 'lb-section' },
              h('h3', null, '桌宠大小'),
              h('div', { className: 'lb-row' },
                h('input', { className: 'lb-range', type: 'range', min: 0.25, max: 3, step: 0.05, value: scale, disabled: busy, onChange: e => setScale(Number(e.target.value)) }),
                h('strong', null, `${Math.round(scale * 100)}%`),
                h('button', { className: 'lb-button', disabled: busy, onClick: () => setScale(1) }, '重置'),
                h('button', { className: 'lb-button', disabled: busy, onClick: () => void saveScale() }, '应用大小')),
              h('p', { className: 'lb-muted' }, '可调范围 25%–300%，只改变桌宠显示大小。')))
          : tab === 'motion' ? h(React.Fragment, null,
            h('section', { className: 'lb-section' },
              h('h3', null, '通用姿势控制'),
              h('p', { className: 'lb-muted' }, '先在下方选一个当前模型或动作库里的动作，再把它所有参数曲线的终点平滑应用成姿势。适用于不同模型，不会重播整段动作。'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' }, h('label', null, '过渡时间（秒）'),
                  h('input', { type: 'number', min: 0.1, max: 10, step: 0.1, value: poseTransition, disabled: busy, onChange: e => setPoseTransition(e.target.value) })),
                h('label', { className: 'lb-switch' }, h('span', null, '过渡后保持姿势'),
                  h('input', { type: 'checkbox', checked: holdPose, disabled: busy, onChange: e => setHoldPose(e.target.checked) })),
                h('button', { className: 'lb-button', disabled: busy || !sourcePath, onClick: () => void applyMotionPose() }, '应用选中动作的终点姿势'))),
            h('section', { className: 'lb-section' },
              h('h3', null, '动作库'),
              h('p', { className: 'lb-muted' }, pet.activeModel ? `当前模型：${pet.models.find(item => item.path === pet.activeModel)?.name || pet.activeModel}` : '先导入并应用一个模型。'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' }, h('label', null, '附加动作库'), h('select', { value: motionPath, disabled: busy, onChange: e => setMotionPath(e.target.value) },
                  h('option', { value: '' }, '仅使用模型自带动作'), ...(pet.motionLibraries || []).map(item => h('option', { key: item.path, value: item.path }, `${item.name} · ${item.motions} 个动作`)))),
                h('button', { className: 'lb-button', disabled: busy || !pet.activeModel, onClick: () => void applyMotion() }, '应用动作库'),
                filePicker('motion-zip', '导入动作库 ZIP', '.zip,application/zip')),
              h('p', { className: 'lb-muted' }, '模型和动作包请先压成 ZIP。导入会复制到插件自己的资源库；原文件不会改动。')),
            h('section', { className: 'lb-section' },
              h('h3', null, '动作编辑器'),
              h('p', { className: 'lb-muted' }, '先选一个动作：点“播放选中动作”直接看效果，点“载入编辑”可以修改。新建动作也可以从空白开始。'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' }, h('label', null, '选择动作'), h('select', { value: sourcePath, disabled: busy || !pet.activeModel, onChange: e => setSourcePath(e.target.value) },
                  h('option', { value: '' }, '选择当前模型可用的动作'), ...(pet.motionFiles || []).map(item => h('option', { key: item.path, value: item.path }, `${item.name.replace('.motion3.json', '')} · ${item.source}`)))),
                h('button', { className: 'lb-button', disabled: busy || !sourcePath, onClick: () => void playSelectedMotion() }, '播放选中动作'),
                h('button', { className: 'lb-button', disabled: busy || !sourcePath, onClick: () => void openEditorMotion() }, '载入编辑'),
                h('button', { className: 'lb-button', disabled: busy || !pet.activeModel, onClick: () => void loadEditor() }, '新建动作')),
              editor && h('div', { className: 'lb-card' },
                h('p', { className: 'lb-muted' }, '关键帧表示“这一秒时，这个部位是什么状态”。两帧之间会自动过渡。'),
                h('div', { className: 'lb-row' },
                  h('div', { className: 'lb-field' }, h('label', null, '动作名'), h('input', { value: editor.name, disabled: busy, onChange: e => changeEditor({ name: e.target.value }) })),
                  h('div', { className: 'lb-field' }, h('label', null, '时长（秒）'), h('input', { type: 'number', min: 0.05, max: 600, step: 0.1, value: editor.duration, disabled: busy, onChange: e => changeEditor({ duration: Number(e.target.value) }) })),
                  h('label', { className: 'lb-switch' }, h('span', null, '循环动作'), h('input', { type: 'checkbox', checked: editor.loop, disabled: busy, onChange: e => changeEditor({ loop: e.target.checked }) }))),
                h('details', { className: 'lb-advanced' },
                  h('summary', null, '进阶设置：帧率'),
                  h('p', { className: 'lb-muted' }, '一般保持默认即可。'),
                  h('div', { className: 'lb-row' },
                    fieldEditor('帧率', editor.fps, value => changeEditor({ fps: Number(value) }), 'number', busy))),
                h('div', { className: 'lb-row lb-actions' },
                  h('div', { className: 'lb-field' }, h('label', null, '选择要动的部位'), h('select', { value: newParameter, disabled: busy, onChange: e => setNewParameter(e.target.value) },
                    ...(parameters || []).map(item => h('option', { key: item.id, value: item.id }, `${parameterLabel(item.id)} · 范围 ${item.minimum}–${item.maximum}`)))),
                  h('button', { className: 'lb-button', disabled: busy || !newParameter, onClick: addCurve }, '添加部位')),
                ...(editor.curves || []).map((curve, ci) => {
                  const parameter = parameters.find(item => item.id === curve.id);
                  return h('div', { className: 'lb-card', key: curve.id },
                    h('div', { className: 'lb-curve-head' },
                      h('div', null, h('strong', null, parameterLabel(curve.id)), h('div', { className: 'lb-muted' }, `模型编号 ${curve.id}${parameter ? ` · 范围 ${parameter.minimum}–${parameter.maximum} · 默认 ${parameter.default}` : ''}`)),
                      h('button', { className: 'lb-button', disabled: busy, onClick: () => updateEditor({ curves: editor.curves.filter((_, i) => i !== ci) }) }, '删除曲线')),
                    ...(curve.keyframes || []).map((frame, ki) => {
                      return h('div', { className: 'lb-card', key: `${curve.id}-${ki}` },
                        h('div', { className: 'lb-keyframes' },
                          fieldEditor('第几秒', frame.time, value => updateKeyframe(ci, ki, 'time', value), 'number', busy),
                          fieldEditor('部位状态数值', frame.value, value => updateKeyframe(ci, ki, 'value', value), 'number', busy)),
                        h('details', { className: 'lb-advanced' },
                          h('summary', null, '进阶设置：两帧之间怎么变化'),
                          h('div', { className: 'lb-keyframes' },
                            h('div', { className: 'lb-field' }, h('label', null, '过渡方式'), h('select', { value: frame.interpolation || 'linear', disabled: busy, onChange: e => updateKeyframe(ci, ki, 'interpolation', e.target.value) },
                              ...[['linear', '匀速过渡'], ['bezier', '自定义曲线'], ['stepped', '到下一帧才变化'], ['inverse-stepped', '先保持上一帧']].map(([value, label]) => h('option', { key: value, value }, label))))),
                          frame.interpolation === 'bezier' && ki < curve.keyframes.length - 1 && h('div', { className: 'lb-keyframes' },
                            fieldEditor('曲线点 1：时间', frame.control1Time ?? '', value => updateKeyframe(ci, ki, 'control1Time', value), 'number', busy),
                            fieldEditor('曲线点 1：数值', frame.control1Value ?? '', value => updateKeyframe(ci, ki, 'control1Value', value), 'number', busy),
                            fieldEditor('曲线点 2：时间', frame.control2Time ?? '', value => updateKeyframe(ci, ki, 'control2Time', value), 'number', busy),
                            fieldEditor('曲线点 2：数值', frame.control2Value ?? '', value => updateKeyframe(ci, ki, 'control2Value', value), 'number', busy))),
                        h('div', { className: 'lb-row lb-actions' },
                          h('button', { className: 'lb-button', disabled: busy, onClick: () => addKeyframe(ci) }, '添加一个时间点'),
                          h('button', { className: 'lb-button', disabled: busy || curve.keyframes.length <= 2, onClick: () => removeKeyframe(ci, ki) }, '删除这个时间点')));
                    }),
                  );
                }),
                h('div', { className: 'lb-row lb-actions' },
                  h('button', { className: 'lb-button', disabled: busy || !editor.curves.length, onClick: () => void saveEditor() }, '检查并保存到动作库'),
                  h('button', { className: 'lb-button', disabled: busy, onClick: () => setEditor(null) }, '关闭')))))
          : h(React.Fragment, null,
            h('section', { className: 'lb-section' },
              h('h3', null, '语音引擎'),
              h('p', { className: 'lb-muted' }, '桌宠只连接已经运行的推理服务，不会安装或启动 GPT-SoVITS、CosyVoice 或 CUDA 环境。'),
              h('div', { className: 'lb-row' },
                h('div', { className: 'lb-field' }, h('label', null, '引擎'), h('select', { value: speech?.engine || 'none', disabled: busy, onChange: e => setSpeech(current => ({ ...current, engine: e.target.value })) },
                  ...[['none', '关闭语音'], ['gpt-sovits', 'GPT-SoVITS API'], ['openai-audio', 'CosyVoice / OpenAI 兼容 API'], ['custom-http', '自定义 HTTP JSON']].map(([value, label]) => h('option', { key: value, value }, label)))),
                field('服务地址', 'endpoint', 'http://127.0.0.1:9880'),
                field('模型名称或服务端路径', 'model'),
                field('声音名称（可选）', 'voice')),
              (speech?.engine === 'openai-audio' || speech?.engine === 'custom-http') && field('语音接口路径', 'apiPath', '/v1/audio/speech'),
              speech?.engine === 'custom-http' && h('div', { className: 'lb-field lb-actions' }, h('label', null, 'JSON 请求模板'), h('textarea', { value: speech.requestTemplate || '{"text":"{{text}}"}', disabled: busy, rows: 4, onChange: e => setSpeech(current => ({ ...current, requestTemplate: e.target.value })) })),
              h('div', { className: 'lb-row lb-actions' },
                h('div', { className: 'lb-field' }, h('label', null, pet.speech?.apiKeyConfigured ? '服务口令（已保存；留空保持不变）' : '服务口令（可选）'), h('input', { type: 'password', value: apiKey, autoComplete: 'new-password', disabled: busy, onChange: e => setApiKey(e.target.value) })),
                pet.speech?.apiKeyConfigured && h('label', { className: 'lb-switch' }, h('span', null, '清除已保存的口令'), h('input', { type: 'checkbox', checked: clearApiKey, disabled: busy, onChange: e => setClearApiKey(e.target.checked) }))),
              h('div', { className: 'lb-row lb-actions' },
                h('button', { className: 'lb-button', disabled: busy, onClick: () => void saveSpeech() }, '保存语音设置'),
                h('button', { className: 'lb-button', disabled: busy || speech?.engine === 'none', onClick: () => void testSpeech() }, '试说一句')),
            speech?.engine === 'gpt-sovits' && h('section', { className: 'lb-section' },
              h('h3', null, 'GPT-SoVITS 音色'),
              field('服务端可读取的参考 WAV 路径', 'referenceAudio'),
              h('div', { className: 'lb-row lb-actions' }, filePicker('voice-reference', '导入参考 WAV', '.wav,audio/wav', 'referenceAudio')),
              h('div', { className: 'lb-row lb-actions' }, field('参考音频文本', 'promptText'), field('文字语言', 'textLanguage', 'zh'), field('参考音频语言', 'promptLanguage', 'zh')),
              field('GPT 权重路径', 'gptWeightsPath'),
              h('div', { className: 'lb-row lb-actions' }, filePicker('voice-file', '导入 GPT 权重', '.ckpt,.pth,.pt,.safetensors,.bin,.model', 'gptWeightsPath')),
              field('SoVITS 权重路径', 'sovitsWeightsPath'),
              h('div', { className: 'lb-row lb-actions' }, filePicker('voice-file', '导入 SoVITS 权重', '.ckpt,.pth,.pt,.safetensors,.bin,.model', 'sovitsWeightsPath'))),
            h('section', { className: 'lb-section' },
              h('h3', null, '导入语音模型文件'),
              field('模型文件夹或 ZIP 导入后的路径', 'model'),
              h('div', { className: 'lb-row lb-actions' },
                filePicker('voice-zip', '导入语音模型 ZIP', '.zip,application/zip', 'model'),
                filePicker('voice-file', '导入单个权重文件', '.ckpt,.pth,.pt,.safetensors,.onnx,.bin,.model,.wav,.flac,.mp3', 'model')),
              h('p', { className: 'lb-muted' }, '文件会保存在本机语音资源目录。WSL 或远程推理服务需要填写它自己能读取的路径。')))));
    }

    function fieldEditor(label, value, onChange, type = 'text', disabled = false) {
      return h('div', { className: 'lb-field' }, h('label', null, label),
        h('input', { type, value: value ?? '', disabled, step: type === 'number' ? 'any' : undefined, onChange: e => onChange(e.target.value) }));
    }
    function BodyPanel() {
      const [data, setData] = React.useState(null);
      const [draft, setDraft] = React.useState(null);
      const [tab, setTab] = React.useState('body');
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
        h('div', { className: 'lb-tabs', role: 'tablist', 'aria-label': '鱼的身体' },
          h('button', { className: 'lb-tab', type: 'button', role: 'tab', 'aria-selected': tab === 'body', onClick: () => setTab('body') }, '身体状态'),
          h('button', { className: 'lb-tab', type: 'button', role: 'tab', 'aria-selected': tab === 'pet', onClick: () => setTab('pet') }, '桌宠与语音')),
        error && h('p', { className: 'lb-error', role: 'alert' }, error),
        !data || !draft ? null : tab === 'body' ? h(React.Fragment, null,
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
        ) : h(PetManagement)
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
