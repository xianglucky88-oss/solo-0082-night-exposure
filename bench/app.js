import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { importRun } from './import.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
import { createArcHandoff, arcPlanReport } from '../stack/arc-run.js';
import { inspectArcPoint } from '../stack/arc-handoff.js';
import { createFourExposureArcCase, ARC_VERIFICATION_SPEC } from '../stack/arc-scenario.js';

const el = id => document.getElementById(id);
const canvas = el('preview');
const arcOverlay = el('arc-overlay');
const overrides = new Map();
let run = createRun(sample());
let result;
const arcPath = [];
let arcOutcome = null;

function currentSettings() {
  return { threshold: Number(el('threshold').value), overrides };
}

function currentFloor() {
  const value = Number(el('arc-floor').value);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0;
}

function updateArcStatus() {
  const status = el('arc-status');
  if (!arcPath.length) {
    status.className = '';
    status.textContent = '尚未描弧：勾选“描弧模式”后依次点击相邻像素，或载入“四张核对弧”。';
    return;
  }
  if (arcOutcome?.status === 'complete') {
    const plan = arcOutcome.plan;
    status.className = 'ok';
    if (plan.changes === 0) {
      status.textContent = `弧已完整覆盖：0 次更换，整条弧使用输入曝光序号 ${plan.segments[0].exposure}。`;
    } else {
      status.textContent = `弧已完整交接：${plan.changes} 次更换，各交接首像素线性 RGB 绝对差合计 ${plan.cost.toFixed(4)}。黄色格为前后曝光各 50%，其余弧像素使用选定曝光。`;
    }
  } else {
    status.className = 'error';
    status.textContent = `这条弧不能交接：${arcOutcome?.message ?? '弧路径无效'}。画面保留原合成，不画一段算一段。`;
  }
}

function paintArcOverlay() {
  const context = arcOverlay.getContext('2d');
  arcOverlay.width = run.width;
  arcOverlay.height = run.height;
  context.clearRect(0, 0, run.width, run.height);
  if (!arcPath.length) return;

  context.save();
  context.lineWidth = 1;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.strokeStyle = 'rgba(103, 226, 255, 0.85)';
  context.beginPath();
  arcPath.forEach((p, i) => {
    const x = (p % run.width) + 0.5;
    const y = Math.floor(p / run.width) + 0.5;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.stroke();

  const plan = arcOutcome?.status === 'complete' ? arcOutcome.plan : null;
  arcPath.forEach((p, i) => {
    const x = p % run.width;
    const y = Math.floor(p / run.width);
    const isHandoff = plan?.handoffAt?.[i] >= 0;
    context.fillStyle = isHandoff ? 'rgba(255, 238, 120, 0.95)' : 'rgba(103, 226, 255, 0.72)';
    context.fillRect(x, y, 1, 1);
    if (isHandoff) {
      context.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      context.strokeRect(x - 0.5, y - 0.5, 2, 2);
    }
  });
  context.restore();
}

function redraw() {
  const settings = currentSettings();
  const base = compose(run, settings);
  try {
    arcOutcome = arcPath.length
      ? createArcHandoff(run, settings, arcPath, {
          minLinearLuminance: currentFloor(),
          connectivity: 4
        })
      : null;
  } catch (error) {
    arcOutcome = { status: 'blocked', base, plan: null, result: base, message: error.message };
  }
  result = arcOutcome?.status === 'complete' ? arcOutcome.result : base;

  paint(canvas, run, result, el('mode').value);
  paintArcOverlay();
  rows(el('frames'), result.verdict, (id, value, index) => {
    if (value === 'auto') overrides.delete(id);
    else overrides.set(id, value === 'yes');
    redraw();
    el('frames').children[index].querySelector('select').focus();
  });
  el('pixel').textContent = result.status === 'ready'
    ? `${result.verdict.filter(f => f.included).length} 张曝光参与合成。点选画面查看来源；开启描弧模式后可追加相邻弧像素。`
    : '当前没有保留曝光。';
  el('png').disabled = result.status !== 'ready';
  updateArcStatus();
}

function appendArcPoint(x, y) {
  const p = y * run.width + x;
  if (arcPath.includes(p)) {
    el('arc-status').className = 'error';
    el('arc-status').textContent = '该像素已在弧折线中；一列弧像素不得重复。';
    return;
  }
  if (arcPath.length) {
    const last = arcPath[arcPath.length - 1];
    const lastX = last % run.width;
    const lastY = Math.floor(last / run.width);
    if (Math.abs(x - lastX) + Math.abs(y - lastY) !== 1) {
      el('arc-status').className = 'error';
      el('arc-status').textContent = `新像素 (${x}, ${y}) 必须与末像素 (${lastX}, ${lastY}) 上下左右相邻；请改点相邻格或清除重描。`;
      return;
    }
  }
  arcPath.push(p);
  redraw();
}

function formatLinear(rgb) {
  return `[${rgb.map(value => Number(value).toFixed(3)).join(', ')}]`;
}

canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  if (el('arc-mode').checked) {
    appendArcPoint(x, y);
    return;
  }
  const p = y * run.width + x;
  if (result.arcInspections?.has?.(p)) {
    const point = inspectArcPoint(result, run, x, y);
    if (point.role === 'handoff') {
      const [oldSource, newSource] = point.sources;
      el('pixel').textContent = `(${x}, ${y}) 弧交接首像素：${oldSource.id} 50% + ${newSource.id} 50%；线性 RGB ${formatLinear(oldSource.linearRgb)} / ${formatLinear(newSource.linearRgb)}；混合 ${formatLinear(point.outputLinearRgb)}`;
    } else {
      const source = point.sources[0];
      el('pixel').textContent = `(${x}, ${y}) 弧像素 · ${source.id} 100% · 线性 RGB ${formatLinear(source.linearRgb)}`;
    }
    return;
  }
  const point = inspect(run, result, x, y);
  el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}`;
};

function parseArcPathText(text) {
  const trimmed = text.trim();
  if (!trimmed) throw Error('弧路径文本为空');
  if (trimmed.startsWith('[')) {
    const value = JSON.parse(trimmed);
    if (!Array.isArray(value)) throw Error('JSON 路径必须是数组');
    return value.map(item => {
      if (typeof item === 'number') return item;
      if (Array.isArray(item) && item.length >= 2) return item[1] * run.width + item[0];
      if (item && Number.isInteger(item.x) && Number.isInteger(item.y)) return item.y * run.width + item.x;
      throw Error('无法识别的路径像素');
    });
  }
  const numbers = trimmed.split(/[\s,;，；]+/).filter(Boolean).map(Number);
  if (!numbers.length || numbers.some(n => !Number.isInteger(n))) throw Error('像素序号须为整数，可用逗号或空格分隔');
  return numbers;
}

for (const id of ['threshold', 'mode', 'arc-floor']) {
  el(id).addEventListener('change', redraw);
}
el('arc-floor').addEventListener('input', redraw);
el('arc-clear').onclick = () => {
  arcPath.length = 0;
  arcOutcome = null;
  el('arc-mode').checked = false;
  el('arc-path-text').value = '';
  redraw();
};
el('arc-plan').onclick = () => {
  if (!arcPath.length) {
    el('arc-status').className = 'error';
    el('arc-status').textContent = '请先在描弧模式下点出相邻像素，或粘贴像素序号路径。';
    return;
  }
  redraw();
};
el('arc-path-apply').onclick = () => {
  try {
    const parsed = parseArcPathText(el('arc-path-text').value);
    arcPath.length = 0;
    arcPath.push(...parsed);
    redraw();
  } catch (error) {
    el('arc-status').className = 'error';
    el('arc-status').textContent = error.message;
  }
};
el('arc-demo').onclick = () => {
  const demoCase = createFourExposureArcCase();
  run = demoCase.run;
  overrides.clear();
  arcPath.length = 0;
  arcPath.push(...demoCase.path);
  el('arc-floor').value = String(ARC_VERIFICATION_SPEC.minLinearLuminance);
  el('arc-mode').checked = false;
  el('error').textContent = '';
  redraw();
};
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  try {
    run = createRun(await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value)));
    overrides.clear();
    arcPath.length = 0;
    arcOutcome = null;
    el('arc-mode').checked = false;
    redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; }
};
el('demo').onclick = () => {
  run = createRun(sample());
  overrides.clear();
  arcPath.length = 0;
  arcOutcome = null;
  el('arc-mode').checked = false;
  el('error').textContent = '';
  redraw();
};
el('png').onclick = () => downloadCanvas(canvas, el('mode').value);
el('json').onclick = () => {
  const report = summarize(run, result);
  report.arcHandoff = arcOutcome?.plan
    ? arcPlanReport(arcOutcome.plan)
    : { status: 'none', message: '尚未提供弧路径' };
  downloadReport(report);
};
redraw();
