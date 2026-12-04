import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { importRun } from './import.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
const el = id => document.getElementById(id);
const canvas = el('preview'), overrides = new Map();
let run = createRun(sample()), result;
// 计时档通过同一模块实例读取星轨工作台当前场次（导入或样片）。
export const getCurrentRun = () => run;
function redraw() {
  result = compose(run, { threshold: Number(el('threshold').value), overrides });
  paint(canvas, run, result, el('mode').value);
  rows(el('frames'), result.verdict, (id, value, index) => {
    if (value === 'auto') overrides.delete(id); else overrides.set(id, value === 'yes');
    redraw();
    el('frames').children[index].querySelector('select').focus();
  });
  el('pixel').textContent = result.status === 'ready' ? `${result.verdict.filter(f => f.included).length} 张曝光参与合成。点选画面查看来源。` : '当前没有保留曝光。';
  el('png').disabled = result.status !== 'ready';
}
canvas.onclick = event => {
  if (result.status !== 'ready') return;
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  const point = inspect(run, result, x, y);
  el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}`;
};
for (const id of ['threshold', 'mode']) el(id).onchange = redraw;
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  try {
    run = createRun(await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value)));
    overrides.clear(); redraw();
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; }
};
el('demo').onclick = () => { run = createRun(sample()); overrides.clear(); el('error').textContent = ''; redraw(); };
el('png').onclick = () => downloadCanvas(canvas, el('mode').value);
el('json').onclick = () => downloadReport(summarize(run, result));
redraw();
