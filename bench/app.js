import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample, sloped, levelingWindows } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { importRun } from './import.js';
import { paint, coordinate, drawWindows } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
const el = id => document.getElementById(id);
const canvas = el('preview'), overrides = new Map();
let source = sample(), run, result;

function levelingConfig() {
  if (!el('leveling').checked) return { enabled: false };
  let parsed;
  try { parsed = JSON.parse(el('windows').value); } catch { throw Error('背景窗配置不是有效的 JSON'); }
  if (!parsed || typeof parsed !== 'object') throw Error('背景窗配置缺失');
  return { enabled: true, reference: parsed.reference, recheck: parsed.recheck, quality: parsed.quality };
}

function build() {
  run = createRun(source, { leveling: levelingConfig() });
  overrides.clear();
}

function redraw() {
  result = compose(run, { threshold: Number(el('threshold').value), overrides });
  paint(canvas, run, result, el('mode').value);
  drawWindows(el('overlay'), run);
  rows(el('frames'), result.verdict, (id, value, index) => {
    if (value === 'auto') overrides.delete(id); else overrides.set(id, value === 'yes');
    redraw();
    el('frames').children[index].querySelector('select').focus();
  });
  const kept = result.verdict.filter(f => f.included).length;
  el('pixel').textContent = result.status === 'ready' ? `${kept} 张曝光参与合成。点选画面查看来源。` : '当前没有保留曝光。';
  el('png').disabled = result.status !== 'ready';
  el('json').disabled = false;
}

canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  const point = inspect(run, result, x, y);
  const background = point.background ? ` · 背景预测 ${point.background.map(v => v.toFixed(3)).join('/')} · 背景基准 ${point.base.map(v => v.toFixed(3)).join('/')}` : '';
  el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}${background}`;
};
for (const id of ['threshold', 'mode']) el(id).onchange = redraw;
el('leveling').onchange = () => {
  try { el('error').textContent = ''; build(); redraw(); }
  catch (error) { el('error').textContent = error.message; el('leveling').checked = !el('leveling').checked; }
};
el('windows').onchange = () => { if (el('leveling').checked) el('leveling').onchange(); };
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true; el('sloped').disabled = true;
  try {
    source = await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value));
    build(); redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; el('sloped').disabled = false; }
};
el('demo').onclick = () => { source = sample(); el('windows').value = JSON.stringify(levelingWindows, null, 2); el('error').textContent = ''; build(); redraw(); };
el('sloped').onclick = () => { source = sloped(); el('leveling').checked = true; el('windows').value = JSON.stringify(levelingWindows, null, 2); el('error').textContent = ''; build(); redraw(); };
el('png').onclick = () => downloadCanvas(canvas, el('mode').value);
el('json').onclick = () => downloadReport(summarize(run, result));
el('windows').value = JSON.stringify(levelingWindows, null, 2);
try { build(); redraw(); } catch (error) { el('error').textContent = error.message; }
