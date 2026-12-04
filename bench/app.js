import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { composeTimed } from '../stack/timed.js';
import { sample } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { decode } from '../stack/srgb.js';
import { importRun } from './import.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
const el = id => document.getElementById(id);
const canvas = el('preview'), overrides = new Map(), opens = new Map();
const BAND_COLORS = ['#5aa9ff', '#8be08b', '#ffd166', '#ff7a7a', '#c39bff', '#6be0d8', '#ff9ed2', '#b8e986'];
const bandState = { count: 4, starts: [0, 24, 48, 72, 96, 120, 144, 168], end: 96, colors: BAND_COLORS.slice() };
let run = createRun(sample()), result;
const hexToLinear = hex => [1, 3, 5].map(i => decode(parseInt(hex.slice(i, i + 2), 16)));
function presetDemoTimes() {
  opens.clear();
  run.corrected.forEach((frame, index) => opens.set(frame.id, index * 6));
}
function timedSettings() {
  return { opens, plan: { bands: bandState.starts.slice(0, bandState.count).map((start, index) => ({ start, color: hexToLinear(bandState.colors[index]) })), end: bandState.end } };
}
function redraw() {
  const mode = el('recipe').value;
  const settings = { threshold: Number(el('threshold').value), overrides };
  let next;
  try {
    next = mode === 'timed' ? composeTimed(run, { ...settings, timed: timedSettings() }) : compose(run, settings);
  } catch (error) {
    el('band-error').textContent = error.message;
    return;
  }
  el('band-error').textContent = '';
  result = next;
  paint(canvas, run, result, el('mode').value);
  rows(el('frames'), result.verdict, onChoose, mode === 'timed' ? { opens, onTime } : null);
  const kept = result.verdict.filter(f => f.included);
  el('pixel').textContent = result.status === 'ready'
    ? mode === 'timed'
      ? `${kept.length} 张曝光参与合成，其中 ${kept.filter(f => opens.has(f.id)).length} 张带时标。点选画面查看色带来源。`
      : `${kept.length} 张曝光参与合成。点选画面查看来源。`
    : '当前没有保留曝光。';
  el('png').disabled = result.status !== 'ready';
}
function onChoose(id, value, index) {
  if (value === 'auto') overrides.delete(id); else overrides.set(id, value === 'yes');
  redraw();
  el('frames').children[index].querySelector('select').focus();
}
function onTime(id, value, index) {
  const time = Number(value);
  if (value.trim() && Number.isFinite(time)) opens.set(id, time); else opens.delete(id);
  redraw();
  el('frames').children[index].querySelector('input')?.focus();
}
function renderBandEditor() {
  const timed = el('recipe').value === 'timed';
  el('timed-panel').hidden = !timed;
  if (!timed) return;
  el('band-rows').replaceChildren(...bandState.starts.slice(0, bandState.count).map((start, index) => {
    const item = document.createElement('li');
    const time = document.createElement('input');
    time.type = 'number'; time.step = 'any'; time.value = start;
    time.setAttribute('aria-label', `色带 ${index + 1} 的开始时刻`);
    time.onchange = () => { bandState.starts[index] = Number(time.value); redraw(); };
    const color = document.createElement('input');
    color.type = 'color'; color.value = bandState.colors[index];
    color.setAttribute('aria-label', `色带 ${index + 1} 的线性颜色`);
    color.onchange = () => { bandState.colors[index] = color.value; redraw(); };
    item.append(`色带 ${index + 1}`, time, color);
    return item;
  }));
  el('band-end').value = bandState.end;
}
canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  const point = inspect(run, result, x, y);
  if (point.mode === 'timed') {
    const detail = point.contributions.map(c => `色带 ${c.band + 1} ← ${c.frame} · 重叠 ${c.overlap.toFixed(3)} 秒 · 折算亮度 ${c.brightness.toFixed(6)}`).join('；');
    el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : detail || '没有覆盖色带的有效曝光'} · 候选帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}`;
    return;
  }
  el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}`;
};
const countSelect = el('band-count');
for (let n = 2; n <= 8; n++) countSelect.add(new Option(`${n} 条`, n));
countSelect.value = bandState.count;
countSelect.onchange = () => {
  bandState.count = Number(countSelect.value);
  if (!(bandState.end > bandState.starts[bandState.count - 1])) bandState.end = bandState.starts[bandState.count - 1] + 24;
  renderBandEditor(); redraw();
};
el('band-end').onchange = () => { bandState.end = Number(el('band-end').value); redraw(); };
el('recipe').onchange = () => { renderBandEditor(); redraw(); };
for (const id of ['threshold', 'mode']) el(id).onchange = redraw;
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  try {
    run = createRun(await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value)));
    overrides.clear(); opens.clear(); redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; }
};
el('demo').onclick = () => { run = createRun(sample()); overrides.clear(); presetDemoTimes(); el('error').textContent = ''; redraw(); };
el('png').onclick = () => downloadCanvas(canvas, `${el('recipe').value}-${el('mode').value}`);
el('json').onclick = () => downloadReport(summarize(run, result));
presetDemoTimes();
renderBandEditor();
redraw();
