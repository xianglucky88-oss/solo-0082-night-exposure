import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { importRun } from './import.js';
import { readImage } from './read-image.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
import { weightsFromRgba } from '../stack/weights.js';
import { groundCaseBrowserState } from '../stack/ground-scenario.js';

const el = id => document.getElementById(id);
const canvas = el('preview');
const wholeOverrides = new Map();
const skyDecisions = new Map();
const groundDecisions = new Map();
let weights = null;
let run = createRun(sample());
let result;

function currentSettings() {
  return {
    threshold: Number(el('threshold').value),
    overrides: wholeOverrides,
    weights,
    skyRoles: skyDecisions,
    groundRoles: groundDecisions
  };
}

function focusRowSelect(index, role) {
  el('frames').children[index]?.querySelector(`select[data-role="${role}"]`)?.focus();
}

function redraw(focus = null) {
  result = compose(run, currentSettings());
  paint(canvas, run, result, el('mode').value);
  rows(el('frames'), result.roles ?? result.verdict, {
    onWhole: (id, value, index) => {
      if (value === 'auto') wholeOverrides.delete(id);
      else wholeOverrides.set(id, value === 'yes');
      redraw({ index, role: 'whole' });
    },
    onSky: (id, value, index) => {
      if (value === 'auto') skyDecisions.delete(id);
      else skyDecisions.set(id, value);
      redraw({ index, role: 'sky' });
    },
    onGround: (id, value, index) => {
      if (value === 'auto') groundDecisions.delete(id);
      else groundDecisions.set(id, value);
      redraw({ index, role: 'ground' });
    }
  }, { sky: skyDecisions, ground: groundDecisions });

  const keptCount = result.verdict.filter(frame => frame.included).length;
  if (result.status !== 'ready') {
    el('pixel').textContent = '当前没有保留曝光。';
  } else if (result.mode === 'ground-weighted') {
    const groundName = result.ground?.selectedId ?? '无';
    const emptyCount = run.size - run.hot.reduce((sum, value) => sum + value, 0) - result.effectivePoints;
    el('pixel').textContent = `权重模式：选定地景「${groundName}」；${keptCount} 张整张保留帧在列，完整着色 ${result.effectivePoints} 点，待补/空点 ${emptyCount}。点选画面查看两侧来源与贡献。`;
  } else {
    el('pixel').textContent = `${keptCount} 张曝光参与合成。点选画面查看来源。`;
  }
  el('png').disabled = result.status !== 'ready';

  const weightStatus = el('weight-status');
  if (!weights) {
    weightStatus.textContent = '未启用地景权重：按原方式逐点选片。';
  } else if (result.status !== 'ready') {
    weightStatus.textContent = '地景权重已启用，但天空与地景均无资格来源，本次为空合成。';
  } else {
    const selected = result.ground?.selectedId ?? '未选出';
    weightStatus.textContent = `地景权重已启用（${run.width}×${run.height}）：全局只选一张地景原片「${selected}」；中间权重点需两侧均有效。`;
  }

  if (focus) focusRowSelect(focus.index, focus.role);
}

function clippedText(point) {
  return point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : '';
}

canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  const point = inspect(run, result, x, y);

  if (point.mode !== 'ground-weighted') {
    el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${clippedText(point)}`;
    return;
  }

  if (point.hot) {
    el('pixel').textContent = `(${x}, ${y}) 权重 ${point.weight.toFixed(2)} · 暗场热像素，热点按原规则排除${clippedText(point)}`;
    return;
  }

  const prefix = `(${x}, ${y}) 权重 ${point.weight.toFixed(2)} · 天空可用帧 ${point.skyContributors} · 地景有效帧 ${point.groundContributors}`;
  if (point.colored) {
    const mix = point.mix.map(part => `${part.role === 'sky' ? '天空' : '地景'} ${part.id} ×${part.weight.toFixed(2)}`).join(' + ');
    el('pixel').textContent = `${prefix} · 实际混合：${mix}${clippedText(point)}`;
  } else {
    const missing = point.missing.map(role => role === 'sky' ? '天空' : '地景').join('、');
    el('pixel').textContent = `${prefix} · 空点，缺${missing || '有效来源'}；不借另一张地景补洞${clippedText(point)}`;
  }
};

for (const id of ['threshold', 'mode']) el(id).onchange = () => redraw();

el('ground-weights').addEventListener('change', async () => {
  const file = el('ground-weights').files?.[0];
  if (!file) return;
  el('error').textContent = '';
  try {
    const photo = await readImage(file);
    if (photo.width !== run.width || photo.height !== run.height) {
      throw Error(`地景权重图分辨率须与当前画幅一致（${run.width}×${run.height}）`);
    }
    weights = weightsFromRgba(photo.rgba, run.size);
    redraw();
  } catch (error) {
    el('error').textContent = error.message;
    el('ground-weights').value = '';
  }
});

el('clear-weights').onclick = () => {
  weights = null;
  el('ground-weights').value = '';
  el('error').textContent = '';
  redraw();
};

el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  el('ground-demo').disabled = true;
  try {
    run = createRun(await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value)));
    wholeOverrides.clear();
    skyDecisions.clear();
    groundDecisions.clear();
    weights = null;
    el('ground-weights').value = '';
    redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally {
    button.disabled = false;
    el('demo').disabled = false;
    el('ground-demo').disabled = false;
  }
};

el('demo').onclick = () => {
  run = createRun(sample());
  wholeOverrides.clear();
  skyDecisions.clear();
  groundDecisions.clear();
  weights = null;
  el('ground-weights').value = '';
  el('error').textContent = '';
  redraw();
};

el('ground-demo').onclick = () => {
  const state = groundCaseBrowserState();
  run = createRun(state.input);
  weights = state.weights;
  wholeOverrides.clear();
  skyDecisions.clear();
  groundDecisions.clear();
  for (const [id, decision] of state.skyRoles) skyDecisions.set(id, decision);
  for (const [id, decision] of state.groundRoles) groundDecisions.set(id, decision);
  el('ground-weights').value = '';
  el('error').textContent = '';
  redraw();
};

el('png').onclick = () => downloadCanvas(canvas, el('mode').value);
el('json').onclick = () => downloadReport(summarize(run, result));
redraw();
