import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('DSH 客户端模块注册设置页并可渲染面板首屏', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let bundle;
  const document = { head: { append() {} }, createElement: () => ({ remove() {} }) };
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: item => { bundle = item; } } }, document, setTimeout, clearTimeout });
  assert.equal(bundle.id, 'dsh-lanxi-body');
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: initial => [initial, () => {}], useCallback: fn => fn, useEffect() {}, useRef: current => ({ current }),
  };
  const client = bundle.factory(name => { assert.equal(name, 'react'); return React; });
  let slot;
  client.apply({ get: () => ({ register: (definition, component) => { slot = { definition, component }; return () => {}; } }), effect: (_fn, _label) => {} });
  assert.equal(slot.definition.name, 'settings.section');
  assert.equal(slot.definition.id, 'lanxi-body');
  assert.equal(slot.definition.label, '鱼的身体');
  const tree = slot.component();
  assert.equal(tree.type, 'div');
  assert.equal(tree.props.className, 'lb-root');
});

test('桌宠管理页签在 DSH 设置面板内提供模型、动作编辑和语音控件', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let bundle, slot, hookValues = [], hookIndex = 0;
  const document = { head: { append() {} }, createElement: () => ({ remove() {} }) };
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) { return [hookValues[hookIndex++] ?? initial, () => {}]; },
    useCallback: fn => fn,
    useEffect() {},
    useRef: current => ({ current }),
  };
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: item => { bundle = item; } } },
    document, setTimeout, clearTimeout,
  });
  const client = bundle.factory(name => { assert.equal(name, 'react'); return React; });
  client.apply({
    get: () => ({ register: (definition, component) => { slot = { definition, component }; return () => {}; } }),
    effect() {},
  });

  const config = { enabled: true, rememberEnabled: true, speakEnabled: true, target: { cwd: 'C:\\work' } };
  const panelData = {
    config, revision: 'revision', active: true, bound: true, preview: '',
    bodyStatuses: null, bodyAudit: [], desireAudit: [], cycleAudit: [],
    autonomy: { status: 'never' }, autonomyHistory: [], thought: null,
    want: null, hasWant: false, sessions: [], workspaces: [],
  };
  const descendants = node => Array.isArray(node) ? node.flatMap(descendants) :
    node && typeof node === 'object' ? [node, ...descendants(node.children)] : [];
  const text = node => Array.isArray(node) ? node.map(text).join(' ') :
    node && typeof node === 'object' ? text(node.children) :
      node == null || typeof node === 'boolean' ? '' : String(node);
  hookValues = [panelData, config, 'pet', '', false];
  hookIndex = 0;
  const panel = slot.component();
  const petComponent = descendants(panel).find(node => typeof node.type === 'function' && node.type.name === 'PetManagement')?.type;
  assert.equal(typeof petComponent, 'function');

  const pet = {
    activeModel: 'model-path', scale: 1, activeMotionLibrary: null,
    appearance: {
      shape: 'small',
      shapes: [{ id: 'small', label: '小只' }, { id: 'chibi', label: 'Q 版' }, { id: 'full', label: '全身' }],
      enabledExpressions: ['Long Coat'],
      expressions: [{ name: 'Long Coat' }, { name: 'Bright Eyes' }],
    },
    models: [{ path: 'model-path', name: '大肥鱼', builtInMotions: 2 }],
    motionLibraries: [{ path: 'motion-path', name: '附加动作', motions: 1 }],
    motionFiles: [{ path: 'motion-file', name: '待机.motion3.json', source: '模型自带' }],
    speech: { engine: 'gpt-sovits', apiKeyConfigured: false },
  };
  const parameter = { id: 'ParamAngleX', minimum: -30, maximum: 30, default: 0 };
  const editor = {
    name: '点头', duration: 2, fps: 30, loop: false,
    curves: [{ id: parameter.id, keyframes: [
      { time: 0, value: 0, interpolation: 'linear' },
      { time: 2, value: 10, interpolation: 'linear' },
    ] }],
  };
  const renderPet = (tab, currentEditor = null, speech = pet.speech) => {
    hookValues = [pet, '', '', false, tab, 'model-path', '', 1, speech, '', false, null,
      [parameter], currentEditor, 'motion-file', parameter.id, 1.15, true, false];
    hookIndex = 0;
    return petComponent();
  };

  const modelTab = renderPet('model');
  assert.match(text(modelTab), /桌宠形态与模型差分/);
  assert.match(text(modelTab), /桌宠形态/);
  assert.match(text(modelTab), /应用形态和差分/);
  assert.match(text(modelTab), /当前模型的差分与表情/);
  assert.match(text(modelTab), /Bright Eyes/);
  assert.ok(descendants(modelTab).some(node => node.type === 'select' &&
    node.children.some(child => child?.props?.value === 'chibi')));
  assert.ok(descendants(modelTab).some(node => node.type === 'input' && node.props.type === 'checkbox' &&
    node.props.checked));
  assert.match(text(modelTab), /桌宠大小/);
  assert.match(text(modelTab), /导入模型 ZIP/);
  assert.ok(descendants(modelTab).some(node => node.type === 'input' && node.props.type === 'range'));

  const motionTab = renderPet('motion', editor);
  assert.match(text(motionTab), /动作编辑器/);
  assert.match(text(motionTab), /通用姿势控制/);
  assert.match(text(motionTab), /所有参数曲线的终点/);
  assert.match(text(motionTab), /应用选中动作的终点姿势/);
  assert.doesNotMatch(text(motionTab), /handPoses|举手/);
  assert.match(text(motionTab), /播放选中动作/);
  assert.match(text(motionTab), /载入编辑/);
  assert.match(text(motionTab), /关键帧表示/);
  assert.match(text(motionTab), /进阶设置/);
  assert.match(text(motionTab), /头部左右/);
  assert.match(text(motionTab), /添加一个时间点/);
  assert.match(text(motionTab), /检查并保存到动作库/);
  assert.doesNotMatch(text(motionTab), /保存后立即播放/);

  const voiceTab = renderPet('voice');
  assert.match(text(voiceTab), /GPT-SoVITS API/);
  assert.match(text(voiceTab), /导入参考 WAV/);
  assert.match(text(voiceTab), /导入 GPT 权重/);
  assert.match(text(voiceTab), /保存语音设置/);
});

test('面板展示自主活动的类型、进度、时间和记忆，且活动区只读', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let bundle;
  const document = { head: { append() {} }, createElement: () => ({ remove() {} }) };
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: item => { bundle = item; } } }, document, setTimeout, clearTimeout });
  const data = {
    config: { enabled: true, rememberEnabled: true, speakEnabled: true, target: { cwd: 'C:\\work' } },
    revision: 'revision', active: true, bound: true, preview: '',
    bodyStatuses: { fatigue: '有些倦', hunger: '不饿', company: '很闷', desire: '平静', period: '生理期尚未启用' },
    bodyAudit: [], desireAudit: [], cycleAudit: [],
    autonomy: {
      status: 'running', activity: '琢磨船体设计', startedAt: '2026-12-01T09:00:00+08:00',
      memory: null, continuation: '还想把这个念头想清楚',
    },
    autonomyHistory: [
      {
        day: '2026-12-01', activity: '练习3D鲸鱼的线稿', status: 'completed',
        startedAt: '2026-12-01T08:00:00+08:00', endedAt: '2026-12-01T08:30:00+08:00',
        memory: '画出了鲸鱼头部的几条线',
      },
      {
        day: '2026-11-30', activity: '看片', status: 'failed',
        startedAt: '2026-11-30T20:00:00+08:00', endedAt: '2026-11-30T20:10:00+08:00',
      },
    ],
    thought: null, want: null, hasWant: false, sessions: [], workspaces: [],
  };
  const draft = { ...data.config, target: { ...data.config.target } };
  let stateIndex = 0;
  const state = [data, draft, 'body', '', false];
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: initial => [state[stateIndex++] ?? initial, () => {}],
    useCallback: fn => fn,
    useEffect() {},
    useRef: current => ({ current }),
  };
  const client = bundle.factory(name => { assert.equal(name, 'react'); return React; });
  let slot;
  client.apply({ get: () => ({ register: (definition, component) => { slot = { definition, component }; return () => {}; } }), effect: (_fn, _label) => {} });
  const tree = slot.component();
  const descendants = node => Array.isArray(node) ? node.flatMap(descendants) :
    node && typeof node === 'object' ? [node, ...descendants(node.children)] : [];
  const text = node => Array.isArray(node) ? node.map(text).join(' ') :
    node && typeof node === 'object' ? text(node.children) :
      node == null || typeof node === 'boolean' ? '' : String(node);
  const autonomy = descendants(tree).find(node => node.type === 'section' && text(node.children[0]) === '自主生活');
  const body = descendants(tree).find(node => node.type === 'section' && text(node.children[0]) === '身体状态');

  assert.ok(autonomy);
  assert.ok(body);
  assert.match(text(body), /24\.5 小时后有点闷/);
  assert.match(text(body), /48\.25 小时后很闷/);
  assert.match(text(body), /wake 后从零计时/);
  assert.match(text(autonomy), /活动：琢磨船体设计/);
  assert.match(text(autonomy), /画出了鲸鱼头部的几条线/);
  assert.match(text(autonomy), /练习3D鲸鱼的线稿/);
  assert.match(text(autonomy), /已完成/);
  assert.match(text(autonomy), /看片/);
  assert.match(text(autonomy), /中断/);
  assert.match(text(autonomy), /开始于/);
  assert.equal(descendants(autonomy).filter(node => node.type === 'button' || node.type === 'input').length, 0);
});

test('面板定时刷新状态时保留用户尚未保存的设置', async () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  let bundle, slot, effect, poll;
  const state = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  const originalEndpoint = 'https://api.deepseek.com/anthropic';
  const data = {
    config: { enabled: true, rememberEnabled: true, speakEnabled: true, machineInPrompt: false, timeEnabled: false, autonomyPricingEndpoint: originalEndpoint, target: { cwd: 'C:\\work' } },
    revision: 'revision', active: false, bound: false, preview: '', bodyStatuses: null,
    bodyAudit: [], desireAudit: [], cycleAudit: [],
    autonomy: { status: 'never', activity: null, memory: null, continuation: null },
    autonomyHistory: [], thought: null, want: null, hasWant: false, sessions: [], workspaces: [],
  };
  const document = { head: { append() {} }, createElement: () => ({ remove() {} }) };
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const index = stateIndex++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
    useCallback: fn => fn,
    useEffect: fn => { effect = fn; },
    useRef(current) {
      const index = refIndex++;
      if (!(index in refs)) refs[index] = { current };
      return refs[index];
    },
  };
  const clientFetch = async () => ({ ok: true, json: async () => data });
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: item => { bundle = item; } } },
    document, fetch: clientFetch, setTimeout, clearTimeout,
    setInterval: callback => { poll = callback; return 1; }, clearInterval() {},
  });
  const client = bundle.factory(name => { assert.equal(name, 'react'); return React; });
  client.apply({ get: () => ({ register: (definition, component) => { slot = { definition, component }; return () => {}; } }), effect() {} });
  const render = () => { stateIndex = 0; refIndex = 0; return slot.component(); };
  const tree = render();
  effect();
  await new Promise(resolve => setTimeout(resolve, 0));
  render();

  const inputs = node => Array.isArray(node) ? node.flatMap(inputs) :
    node && typeof node === 'object' ? [node, ...inputs(node.children)] : [];
  const endpoint = inputs(render()).find(node => node.type === 'input' && node.props.value === originalEndpoint);
  assert.ok(endpoint);
  endpoint.props.onChange({ target: { value: 'https://api.deepseek.com/new-endpoint' } });

  await poll();
  const refreshedEndpoint = inputs(render()).find(node => node.type === 'input' && node.props.value?.startsWith('https://api.deepseek.com/'));
  assert.equal(refreshedEndpoint.props.value, 'https://api.deepseek.com/new-endpoint');
});
