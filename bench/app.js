import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample } from '../stack/demo.js';
import { temperatureSample } from '../stack/demo-temperature.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { importRun } from './import.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
const el = id => document.getElementById(id);
const canvas = el('preview'), overrides = new Map();
let run = createRun(sample()), result;

function collectMetadata() {
  const read = node => Array.from(node.querySelectorAll('li')).map(li => ({
    exposure: Number(li.querySelector('[data-field=exposure]').value),
    temperature: Number(li.querySelector('[data-field=temperature]').value)
  }));
  return { error: Number(el('dark-error').value), lights: read(el('light-meta')), darks: read(el('dark-meta')) };
}
function syncMode() {
  const on = el('temp-mode').checked;
  el('light-meta').hidden = !on;
  el('dark-meta').hidden = !on;
  el('error-row').hidden = !on;
  el('demo-temp').hidden = !on;
}
function rebuildMeta(node, files, fallbackTime) {
  node.replaceChildren(...Array.from(files).map(file => {
    const li = document.createElement('li');
    li.textContent = file.name;
    const exposure = document.createElement('input');
    exposure.dataset.field = 'exposure'; exposure.type = 'number'; exposure.min = '.25'; exposure.max = '480'; exposure.step = '.25'; exposure.value = fallbackTime;
    const temperature = document.createElement('input');
    temperature.dataset.field = 'temperature'; temperature.type = 'number'; temperature.min = '-60'; temperature.max = '80'; temperature.step = '0.5'; temperature.value = '15';
    li.append(exposure, temperature);
    return li;
  }));
}
el('temp-mode').onchange = syncMode;
el('lights').onchange = () => rebuildMeta(el('light-meta'), el('lights').files, Number(el('light-time').value));
el('darks').onchange = () => rebuildMeta(el('dark-meta'), el('darks').files, Number(el('dark-time').value));

function redraw() {
  result = compose(run, { threshold: Number(el('threshold').value), overrides });
  paint(canvas, run, result, el('mode').value);
  rows(el('frames'), result.verdict, (id, value, index) => {
    if (value === 'auto') overrides.delete(id); else overrides.set(id, value === 'yes');
    redraw();
    el('frames').children[index].querySelector('select').focus();
  });
  el('pixel').textContent = result.status === 'ready' ? `${result.verdict.filter(f => f.included).length} 张曝光参与合成。点选画面查看来源。` : '当前没有保留曝光。';
  el('basis').hidden = true;
  el('png').disabled = result.status !== 'ready';
}
canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  const point = inspect(run, result, x, y);
  const suffix = point.hot ? '暗场热像素' : point.source ?? '没有有效曝光';
  el('pixel').textContent = `(${x}, ${y}) ${suffix} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}`;
  if (point.temperature) {
    const lines = point.frames.map(frame => {
      const tail = !frame.eligible
        ? `无资格：${frame.reason}${frame.clipped ? '（原片过曝另计）' : ''}`
        : frame.id === point.source
          ? '获胜：' + formatSubtraction(frame)
          : '有资格';
      return `${frame.id} · ${frame.temperature}°C · ${frame.exposure}s · ${tail}`;
    });
    el('basis').textContent = lines.join('\n');
    el('basis').hidden = false;
  }
};
function formatSubtraction(frame) {
  const parts = frame.subtraction.map(c => `RGB${c.color} 原读数 ${c.raw.toFixed(4)} − 暗场 ${c.subtracted.toFixed(4)} = ${c.corrected.toFixed(4)}`);
  const b = frame.basis;
  const bracket = b.bracket.exact ? `标定温度 ${b.bracket.exact}°C` : `温度插值 ${b.bracket.low}–${b.bracket.high}°C（权重 ${b.bracket.weight}）`;
  const params = b.channels.map(c => `RGB${c.color}: 读出值 ${c.params.bias.toFixed(4)} + ${c.params.darkRatePerSecond.toFixed(5)}/秒 × ${b.exposureSeconds}s，可行暗电流区间 [${c.feasible.darkRatePerSecond[0].toFixed(5)}, ${c.feasible.darkRatePerSecond[1].toFixed(5)}]，保证≤0.009：${c.guaranteedBelow009}`);
  return `\n  依据：${bracket}，统一读数误差 ${b.readoutError}\n  ${[...parts, ...params].join('\n  ')}`;
}
for (const id of ['threshold', 'mode']) el(id).onchange = redraw;
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  try {
    const metadata = el('temp-mode').checked ? collectMetadata() : null;
    const input = await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value), metadata);
    run = createRun(input);
    overrides.clear(); redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; }
};
el('demo').onclick = () => { run = createRun(sample()); overrides.clear(); el('error').textContent = ''; el('temp-mode').checked = false; syncMode(); redraw(); };
el('demo-temp').onclick = () => { run = createRun(temperatureSample()); overrides.clear(); el('error').textContent = ''; redraw(); };
syncMode();
redraw();
