import { createRun } from '../stack/run.js';
import { compose } from '../stack/compose.js';
import { sample, planeTrail } from '../stack/demo.js';
import { inspect } from '../stack/inspect.js';
import { summarize } from '../stack/report.js';
import { chains as findChains, strikeMap } from '../stack/flight.js';
import { importRun } from './import.js';
import { paint, coordinate } from './canvas.js';
import { rows } from './rows.js';
import { downloadCanvas, downloadReport } from './download.js';
const el = id => document.getElementById(id);
const canvas = el('preview'), overrides = new Map();
const plane = { marks: [], confirmed: new Set(), found: { chains: [] } };
let run, result, markSeq = 0;
const fmt = n => Number.isInteger(n) ? `${n}` : n.toFixed(2);
function loadRun(input, trail) {
  run = createRun(input);
  overrides.clear();
  plane.marks = trail ? trail.marks.map(mark => ({ ...mark })) : [];
  plane.confirmed.clear();
  if (trail) {
    el('min-speed').value = trail.limits.minSpeed;
    el('max-speed').value = trail.limits.maxSpeed;
    el('max-turn').value = trail.limits.maxTurn;
  }
  el('mark-frame').replaceChildren(...run.corrected.map(f => new Option(`${f.id} · ${fmt(f.start)}–${fmt(f.start + f.exposure)}s`, f.order)));
  redraw();
}
const limits = () => ({ minSpeed: Number(el('min-speed').value), maxSpeed: Number(el('max-speed').value), maxTurn: Number(el('max-turn').value) });
const view = () => ({
  mode: el('mode').value,
  markFrame: Number(el('mark-frame').value),
  marks: plane.marks.map(mark => ({ ...mark, order: run.corrected.findIndex(f => f.id === mark.frame) })),
  chains: plane.found.chains.map(chain => ({ ...chain, confirmed: plane.confirmed.has(chain.key) })),
});
function redraw() {
  if (!plane.marks.length) {
    plane.found = { chains: [] };
    el('plane-status').textContent = '在两张已标时段的曝光上各圈一处飞机斑作为锚点,再在中间帧标出可疑亮条候选。';
  } else try {
    plane.found = findChains(run, plane.marks, limits());
    const pending = plane.found.chains.filter(chain => chain.pending).length;
    el('plane-status').textContent = plane.found.chains.length
      ? `找到 ${plane.found.chains.length} 条候选链,${pending} 条待确认;确认前不会擦除任何一条。`
      : '没有能连接两个锚点的候选链,可放宽速度或转向限制。';
  } catch (error) {
    plane.found = { chains: [] };
    el('plane-status').textContent = error.message;
  }
  const keys = new Set(plane.found.chains.map(chain => chain.key));
  for (const key of [...plane.confirmed]) if (!keys.has(key)) plane.confirmed.delete(key);
  const strikes = strikeMap(run, plane.found.chains.filter(chain => plane.confirmed.has(chain.key)));
  result = compose(run, { threshold: Number(el('threshold').value), overrides, strikes });
  paint(canvas, run, result, view());
  rows(el('frames'), result.verdict, (id, value, index) => {
    if (value === 'auto') overrides.delete(id); else overrides.set(id, value === 'yes');
    redraw();
    el('frames').children[index].querySelector('select').focus();
  }, run.corrected);
  renderMarks(); renderChains();
  if (el('mode').value === 'mark') {
    const frame = run.corrected[Number(el('mark-frame').value)];
    el('pixel').textContent = `标记模式:点击画面在「${frame.id}」(${fmt(frame.start)}–${fmt(frame.start + frame.exposure)}s)放置${el('mark-role').value === 'anchor' ? '锚点' : '候选'}。`;
  } else {
    el('pixel').textContent = result.status === 'ready' ? `${result.verdict.filter(f => f.included).length} 张曝光参与合成。点选画面查看来源。` : '当前没有保留曝光。';
  }
  el('png').disabled = result.status !== 'ready';
}
function renderMarks() {
  el('marks').replaceChildren(...plane.marks.map(mark => {
    const line = document.createElement('li'), text = document.createElement('span'), del = document.createElement('button');
    text.textContent = `${mark.role === 'anchor' ? '锚点' : '候选'} · ${mark.frame} · (${mark.x}, ${mark.y}) · 半径 ${mark.radius}`;
    del.textContent = '删除';
    del.onclick = () => { plane.marks = plane.marks.filter(entry => entry !== mark); redraw(); };
    line.append(text, del);
    return line;
  }));
}
function renderChains() {
  el('chains').replaceChildren(...plane.found.chains.map(chain => {
    const line = document.createElement('li'), text = document.createElement('span');
    const confirmed = plane.confirmed.has(chain.key);
    text.textContent = `命中 ${chain.hits} 帧 · ${chain.nodes.map(node => node.frame).join(' → ')} · ${confirmed ? '已确认' : chain.pending ? '待确认' : '落选'}`;
    text.title = [...chain.segments.map(s => `${s.from}→${s.to} ${s.speed.toFixed(2)} px/s`), ...chain.turns.map(t => `${t.at} 转向 ${t.angle.toFixed(1)}°`)].join('\n');
    line.append(text);
    if (confirmed || chain.pending) {
      const act = document.createElement('button');
      act.textContent = confirmed ? '撤销确认' : '确认';
      act.onclick = () => { confirmed ? plane.confirmed.delete(chain.key) : plane.confirmed.add(chain.key); redraw(); };
      line.append(act);
    }
    return line;
  }));
}
canvas.onclick = event => {
  const [x, y] = coordinate(canvas, event);
  if (x < 0 || x >= run.width || y < 0 || y >= run.height) return;
  if (el('mode').value === 'mark') {
    const order = Number(el('mark-frame').value);
    plane.marks.push({ id: `标记-${++markSeq}`, frame: run.corrected[order].id, x, y, radius: Number(el('mark-radius').value), role: el('mark-role').value });
    redraw();
    return;
  }
  if (result.status !== 'ready') return;
  const point = inspect(run, result, x, y);
  el('pixel').textContent = `(${x}, ${y}) ${point.hot ? '暗场热像素' : point.source ?? '没有有效曝光'} · 可用帧 ${point.contributors}${point.clipped.length ? ` · 饱和帧 ${point.clipped.join('、')}` : ''}${point.struck.length ? ` · 已擦除 ${point.struck.join('、')}` : ''}`;
};
for (const id of ['threshold', 'mode', 'mark-frame', 'min-speed', 'max-speed', 'max-turn']) el(id).onchange = redraw;
el('load').onsubmit = async event => {
  event.preventDefault();
  el('error').textContent = '';
  const button = el('import');
  button.disabled = true;
  el('demo').disabled = true;
  try {
    loadRun(await importRun(el('lights').files, el('darks').files, Number(el('light-time').value), Number(el('dark-time').value)), null);
  } catch (error) { el('error').textContent = error.message; }
  finally { button.disabled = false; el('demo').disabled = false; }
};
el('demo').onclick = () => { el('error').textContent = ''; loadRun(sample(), planeTrail()); };
el('png').onclick = () => downloadCanvas(canvas, el('mode').value);
el('json').onclick = () => downloadReport(summarize(run, result));
loadRun(sample(), planeTrail());
