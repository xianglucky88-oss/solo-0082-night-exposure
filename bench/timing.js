// 掩星计时档：测量片录入 → 暗场扣除/天空中位/双线性轨迹模型 →
// 256 格候选枚举 → 相容解释、格标签、起止极值与逐像素审计。
import { buildNarrativeFixture } from '../stack/timing/fixture.js';
import { extractSheet } from '../stack/timing/extract.js';
import { analyzeTiming, auditCandidate, auditNoOccultation, timingReport, LABELS } from '../stack/timing/analyze.js';
import { getCurrentRun } from './app.js';
import { downloadJson } from './download.js';

const el = id => document.getElementById(id);

const state = {
  run: null,          // createRun 结果（样片场次或星轨工作台当前场次）
  drafts: [],         // 测量片编辑草稿
  analysis: null,     // 最近一次分析结果
  audit: null,        // 最近一次候选审计
};

const STATUS_TEXT = {
  ok: ['分析完成', 'ok'],
  'no-observations': ['完全没有有效轨迹观测：所有时间格只能显示缺测。', 'missing'],
  inconsistent: ['有观测却没有任何相容解释：请核对通量率、绝对误差、轨迹折线与读数口径。', 'conflict'],
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function fmt(value, digits = 4) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}
function setError(message) { el('timing-error').textContent = message || ''; }

// ---------- 档位切换 ----------
function setTier(name) {
  const timing = name === 'timing';
  el('stack-panel').hidden = timing;
  el('timing-panel').hidden = !timing;
  el('tier-stack').classList.toggle('active', !timing);
  el('tier-timing').classList.toggle('active', timing);
  el('tier-stack').setAttribute('aria-pressed', String(!timing));
  el('tier-timing').setAttribute('aria-pressed', String(timing));
  document.body.classList.toggle('tier-timing', timing);
  if (timing && !state.run) loadFixture();
}
el('tier-stack').onclick = () => setTier('stack');
el('tier-timing').onclick = () => setTier('timing');

// ---------- 测量片草稿与卡片 ----------
function draftFromConfig(config) {
  return {
    id: config.id,
    frameIndex: config.frameIndex ?? 0,
    open: config.open,
    flux: config.flux,
    error: config.error,
    sky: { ...config.sky },
    trackText: config.track.map(v => `${v.t}, ${v.x}, ${v.y}`).join('\n'),
  };
}

function renderCards() {
  const host = el('timing-sheet-cards');
  host.replaceChildren();
  state.drafts.forEach((draft, index) => {
    const card = document.createElement('article');
    card.className = 'sheet-card';
    const frames = state.run?.corrected ?? [];
    const frame = frames[draft.frameIndex];
    const close = frame ? draft.open + frame.exposure : null;
    card.innerHTML = `
      <header><strong>测量片 ${index + 1} · <span class="draft-id">${esc(draft.id)}</span></strong>
        <button type="button" class="sheet-remove" aria-label="移除测量片 ${index + 1}">移除</button></header>
      <label>引用原片
        <select class="f-frame">${frames.map((f, i) => `<option value="${i}"${i === draft.frameIndex ? ' selected' : ''}>${esc(f.id)}（曝光 ${f.exposure}s）</option>`).join('')}</select>
      </label>
      <div class="field-row">
        <label>开门时刻 <input class="f-open" type="number" step="any" value="${esc(draft.open)}"> s</label>
        <label>通量率 F <input class="f-flux" type="number" step="any" min="0" value="${esc(draft.flux)}"></label>
        <label>绝对误差 ε <input class="f-error" type="number" step="any" min="0" value="${esc(draft.error)}"></label>
      </div>
      <p class="close-hint">关门时刻由原曝光决定：<b class="f-close">${close === null ? '—' : fmt(close, 3)}</b> s（开门 ${fmt(draft.open, 3)} + 曝光 ${frame?.exposure ?? '?'}）</p>
      <fieldset class="sky-fields"><legend>同帧天空窗（不含星迹）原片矩形</legend>
        <label>x <input class="s-x" type="number" step="1" value="${esc(draft.sky.x)}"></label>
        <label>y <input class="s-y" type="number" step="1" value="${esc(draft.sky.y)}"></label>
        <label>宽 <input class="s-w" type="number" step="1" min="1" value="${esc(draft.sky.width)}"></label>
        <label>高 <input class="s-h" type="number" step="1" min="1" value="${esc(draft.sky.height)}"></label>
      </fieldset>
      <label>带时刻轨迹折线（每行 <code>时刻, x, y</code>，折线段内匀速）
        <textarea class="f-track" rows="5" spellcheck="false">${esc(draft.trackText)}</textarea>
      </label>`;
    card.querySelector('.sheet-remove').onclick = () => { state.drafts.splice(index, 1); renderCards(); };
    card.querySelector('.f-frame').onchange = event => { draft.frameIndex = Number(event.target.value); renderCards(); };
    card.querySelector('.f-open').oninput = event => { draft.open = Number(event.target.value); card.querySelector('.f-close').textContent = fmt(draft.open + (frames[draft.frameIndex]?.exposure ?? 0), 3); };
    card.querySelector('.f-flux').oninput = event => { draft.flux = Number(event.target.value); };
    card.querySelector('.f-error').oninput = event => { draft.error = Number(event.target.value); };
    for (const [cls, key] of [['.s-x', 'x'], ['.s-y', 'y'], ['.s-w', 'width'], ['.s-h', 'height']]) {
      card.querySelector(cls).oninput = event => { draft.sky[key] = Number(event.target.value); };
    }
    card.querySelector('.f-track').oninput = event => { draft.trackText = event.target.value; };
    host.append(card);
  });
}

function parseTrack(text, open, close) {
  const track = text.split(/[\n;]+/).map(line => line.trim()).filter(Boolean).map((line, i) => {
    const parts = line.split(/[\s,，]+/).map(Number);
    if (parts.length < 3 || parts.some(n => !Number.isFinite(n))) throw Error(`轨迹第 ${i + 1} 行无法解析（应为“时刻, x, y”）：${line}`);
    return { t: parts[0], x: parts[1], y: parts[2] };
  });
  if (track.length < 2) throw Error('轨迹折线至少需要两个带时刻顶点');
  for (let i = 1; i < track.length; i++) if (track[i].t <= track[i - 1].t) throw Error('轨迹顶点时刻必须严格递增');
  const eps = 1e-6 * Math.max(1, Math.abs(open), Math.abs(close));
  if (Math.abs(track[0].t - open) > eps || Math.abs(track[track.length - 1].t - close) > eps) {
    throw Error(`轨迹首末时刻须为开门 ${open} 与关门 ${close}（开门 + 原曝光时长）`);
  }
  return track;
}

function collectConfigs() {
  return state.drafts.map((draft, i) => {
    const frame = state.run.corrected[draft.frameIndex];
    if (!frame) throw Error(`测量片 ${i + 1} 未选择有效原片`);
    if (![draft.open, draft.flux, draft.error].every(Number.isFinite)) throw Error(`测量片 ${i + 1} 的开门时刻/通量率/误差须为数字`);
    if (draft.flux <= 0) throw Error(`测量片 ${i + 1} 的通量率须为正数`);
    if (draft.error < 0) throw Error(`测量片 ${i + 1} 的误差限不能为负`);
    const close = draft.open + frame.exposure;
    const track = parseTrack(draft.trackText, draft.open, close);
    return {
      id: draft.id || `测量片 ${i + 1}`,
      frameIndex: draft.frameIndex,
      open: draft.open,
      flux: draft.flux,
      error: draft.error,
      sky: { ...draft.sky },
      track,
    };
  });
}

// ---------- 样片 / 当前场次 ----------
function loadFixture() {
  const fixture = buildNarrativeFixture();
  state.run = fixture.run;
  state.drafts = [fixture.configA, fixture.configB].map(draftFromConfig);
  el('t-win-start').value = fixture.grid.start;
  el('t-win-end').value = fixture.grid.end;
  el('t-cells').value = fixture.grid.count;
  setError('');
  renderCards();
  try { runAnalysis(); } catch (error) { setError(error.message); }
}

function useCurrentRun() {
  const run = getCurrentRun();
  state.run = run;
  const frame = run.corrected[0];
  const W = run.width, H = run.height;
  const open = 0;
  const close = frame.exposure;
  state.drafts = [{
    id: `当前场次 · ${frame.id}`,
    frameIndex: 0, open, flux: 1, error: 0.02,
    sky: { x: 4, y: 4, width: Math.min(40, W - 8), height: Math.min(24, H - 8) },
    trackText: `0, ${(W * 0.25).toFixed(2)}, ${(H * 0.55).toFixed(2)}\n${close}, ${(W * 0.75).toFixed(2)}, ${(H * 0.45).toFixed(2)}`,
  }];
  el('t-win-start').value = 0;
  el('t-win-end').value = close;
  el('t-cells').value = Math.min(256, Math.max(12, Math.round(close / 0.5)));
  setError('');
  renderCards();
  try { runAnalysis(); } catch (error) { setError(error.message); }
}

el('timing-demo').onclick = loadFixture;
el('timing-use-run').onclick = useCurrentRun;
el('timing-add').onclick = () => {
  if (!state.run) { state.run = getCurrentRun(); }
  const frame = state.run.corrected[state.drafts.length % state.run.corrected.length];
  const W = state.run.width, H = state.run.height;
  const open = 0, close = frame.exposure;
  state.drafts.push({
    id: `测量片 ${state.drafts.length + 1}`, frameIndex: state.run.corrected.indexOf(frame),
    open, flux: 1, error: 0.02,
    sky: { x: 4, y: Math.max(0, H - 28), width: Math.min(40, W - 8), height: 24 },
    trackText: `0, ${(W * 0.3).toFixed(2)}, ${(H * 0.5).toFixed(2)}\n${close}, ${(W * 0.7).toFixed(2)}, ${(H * 0.5).toFixed(2)}`,
  });
  renderCards();
};
el('timing-run').onclick = () => { try { runAnalysis(); } catch (error) { setError(error.message); } };
el('audit-custom').onclick = () => {
  try {
    const start = Number(el('audit-start').value), end = Number(el('audit-end').value);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw Error('请输入有效的起止时刻（结束晚于开始）');
    auditAt(start, end);
  } catch (error) { setError(error.message); }
};
el('timing-json').onclick = () => {
  if (!state.analysis) { setError('请先运行计时分析'); return; }
  const report = timingReport(state.analysis, { audit: state.audit ?? null });
  downloadJson('occultation-timing.json', report);
};

// ---------- 分析与渲染 ----------
function runAnalysis() {
  if (!state.run) throw Error('请先载入核对样片或选择星轨工作台当前场次');
  const windowStart = Number(el('t-win-start').value);
  const windowEnd = Number(el('t-win-end').value);
  const cellCount = Number(el('t-cells').value);
  if (![windowStart, windowEnd].every(Number.isFinite) || windowEnd <= windowStart) throw Error('待查时间窗无效');
  if (!Number.isInteger(cellCount) || cellCount < 1 || cellCount > 256) throw Error('格数须为 1–256 的整数');
  const configs = collectConfigs();
  const sheets = configs.map(config => extractSheet(state.run, config));
  state.analysis = analyzeTiming({ windowStart, windowEnd, cellCount, sheets });
  state.audit = null;
  setError('');
  renderSummary();
  renderCells();
  renderCandidates();
  renderAuditPlaceholder();
  if (state.analysis.candidates.length) {
    const c = state.analysis.candidates[0];
    el('audit-start').value = c.start;
    el('audit-end').value = c.end;
    auditAt(c.start, c.end);
  } else if (state.analysis.status === 'ok' && state.analysis.noOccultation?.compatible) {
    state.audit = auditNoOccultation(state.analysis);
    renderAudit('无掩星解释（全程星光照常）');
    drawMap();
  } else if (state.analysis.status === 'inconsistent') {
    el('timing-audit-table').innerHTML = '<p class="muted">没有任何候选同时满足全部像素误差限，无法生成审计。</p>';
    drawMap();
  } else {
    el('timing-audit-table').innerHTML = '<p class="muted">完全没有有效轨迹观测，仅输出缺测格。</p>';
    drawMap();
  }
}

function renderSummary() {
  const r = state.analysis;
  const [statusText, statusClass] = STATUS_TEXT[r.status] ?? [r.status, ''];
  const noOcc = r.noOccultation;
  let extremaHtml = '';
  if (r.extrema) {
    const e = r.extrema;
    const point = p => `${fmt(p.time, 2)}s <span class="muted">(边界 #${p.index})</span>`;
    extremaHtml = `<tr><th>相容遮挡起止范围</th><td>起点最早 ${point(e.start.earliest)} … 最晚 ${point(e.start.latest)}<br>终点最早 ${point(e.end.earliest)} … 最晚 ${point(e.end.latest)}</td></tr>`;
  } else if (r.status === 'ok') {
    extremaHtml = '<tr><th>相容遮挡区间</th><td>无：所有相容解释都是无掩星</td></tr>';
  }
  const skipped = r.sheets.filter(s => s.status !== 'measured' || s.pixelCount === 0);
  el('timing-summary').innerHTML = `
    <div class="status-banner ${statusClass}">${esc(statusText)}</div>
    <table class="summary-table">
      <tr><th>时间格</th><td>[${fmt(r.grid.start, 2)}, ${fmt(r.grid.end, 2)}]s 等分 ${r.grid.count} 格，每格 ${fmt(r.grid.step, 3)}s（边界 ${r.grid.count + 1} 个）</td></tr>
      <tr><th>测量片</th><td>${r.measuredSheetCount} 张有效 / 共 ${r.sheets.length} 张；有效星迹像素 ${r.validPixelCount} 个${skipped.length ? `；整片刻出：${skipped.map(s => `${esc(s.id)}（${s.status === 'no-sky' ? '天空窗无有效像素' : '无有效轨迹像素'}）`).join('、')}` : ''}</td></tr>
      <tr><th>无掩星可能</th><td class="${noOcc?.compatible ? 'yes' : 'no'}">${noOcc ? (noOcc.compatible ? '相容 ✓' : '不相容 ✗') + `（全程预测最大残差 ${fmt(noOcc.maxResidual, 5)}）` : '—'}</td></tr>
      <tr><th>相容遮挡解释</th><td>${r.candidateCount} 个（枚举 ${r.grid.count * (r.grid.count + 1) / 2} 个格边界对；读数等于误差边界也算相容）</td></tr>
      ${extremaHtml}
    </table>`;
}

function renderCells() {
  const host = el('timing-cells');
  host.replaceChildren();
  for (const cell of state.analysis.cells) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `cell cell-${cell.label}`;
    button.textContent = state.analysis.grid.count <= 32 ? String(cell.index) : '';
    button.title = `格 ${cell.index}：[${fmt(cell.start, 2)}, ${fmt(cell.end, 2)}]s · ${LABELS[cell.label]} · ${cell.evidence ? '有有效像素收光' : '未给任何有效像素送入光量'}`;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => {
      el('audit-start').value = cell.start;
      el('audit-end').value = cell.end;
      try { auditAt(cell.start, cell.end); } catch (error) { setError(error.message); }
    };
    host.append(button);
  }
}

function renderCandidates() {
  const host = el('timing-candidate-list');
  host.replaceChildren();
  const none = document.createElement('div');
  none.className = 'candidate-row';
  none.innerHTML = `<span class="cand-name">无掩星（全程亮）</span><span class="cand-meta">${state.analysis.noOccultation?.compatible ? '相容' : '排除'}</span>`;
  const noneBtn = document.createElement('button');
  noneBtn.type = 'button'; noneBtn.textContent = '核对';
  noneBtn.onclick = () => {
    try {
      state.audit = auditNoOccultation(state.analysis);
      renderAudit('无掩星解释（全程星光照常）');
      drawMap();
    } catch (error) { setError(error.message); }
  };
  none.append(noneBtn);
  host.append(none);
  if (!state.analysis.candidates.length) {
    const p = document.createElement('p'); p.className = 'muted'; p.textContent = '没有相容的格边界遮挡候选。'; host.append(p);
  }
  for (const c of state.analysis.candidates) {
    const row = document.createElement('div');
    row.className = 'candidate-row retained';
    row.innerHTML = `<span class="cand-name">遮挡 (${c.i}, ${c.j})</span><span class="cand-meta">[${fmt(c.start, 2)} – ${fmt(c.end, 2)}]s · 最大残差 ${fmt(c.maxResidual, 5)}</span>`;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = '核对';
    btn.onclick = () => { el('audit-start').value = c.start; el('audit-end').value = c.end; auditAt(c.start, c.end); };
    row.append(btn);
    host.append(row);
  }
}

function auditAt(start, end) {
  state.audit = auditCandidate(state.analysis, start, end);
  const label = state.audit.gridAligned
    ? `候选遮挡边界 (${state.audit.boundary.i}, ${state.audit.boundary.j}) = [${fmt(start, 2)}, ${fmt(end, 2)}]s`
    : `指定起止 [${fmt(start, 2)}, ${fmt(end, 2)}]s（非格边界，直接积分）`;
  renderAudit(label);
  drawMap();
}

function renderAudit(title) {
  const audit = state.audit;
  const host = el('timing-audit-table');
  if (!audit) { host.innerHTML = '<p class="muted">选择或运行一个候选以查看逐像素核对。</p>'; return; }
  const verdict = audit.compatible ? '<span class="verdict ok">相容 ✓</span>' : '<span class="verdict bad">排除 ✗</span>';
  let html = `<div class="audit-verdict">${esc(title)} ${verdict} · 最大残差 ${fmt(audit.maxResidual, 5)}${audit.worst ? ` · 最差像素 (${audit.worst.x}, ${audit.worst.y}) 残差 ${fmt(audit.worst.residual, 5)} / 限 ${fmt(audit.worst.error, 4)}` : ''}</div>`;
  for (const sheet of audit.sheets) {
    const badCount = sheet.pixels.filter(p => !p.ok).length;
    html += `<table class="audit-table"><thead><tr><th colspan="7">${esc(sheet.id)} · 误差限 ±${fmt(sheet.error, 4)} · ${sheet.pixels.length} 个有效像素${badCount ? ` · <span class="bad-text">${badCount} 个超差</span>` : ' · 全部在限内'}</th></tr>
      <tr><th>原片 x</th><th>原片 y</th><th>测量值（暗场扣除+天空中位）</th><th>预测值（实际收到总光量）</th><th>误差限</th><th>残差</th><th>判定</th></tr></thead><tbody>`;
    for (const r of sheet.pixels) {
      html += `<tr class="${r.ok ? '' : 'bad'}"><td>${r.x}</td><td>${r.y}</td><td>${fmt(r.measured, 5)}</td><td>${fmt(r.predicted, 5)}</td><td>${fmt(r.error, 4)}</td><td>${fmt(r.residual, 5)}</td><td>${r.ok ? '✓' : '✗ 超差'}</td></tr>`;
    }
    html += '</tbody></table>';
  }
  host.innerHTML = html;
}

function renderAuditPlaceholder() {
  el('timing-audit-table').innerHTML = '<p class="muted">分析完成后在此核对候选。</p>';
}

// ---------- 分布图 ----------
function drawMap() {
  const canvas = el('timing-map');
  const run = state.run;
  if (!run) return;
  canvas.width = run.width; canvas.height = run.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17161f'; ctx.fillRect(0, 0, run.width, run.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
  for (let x = 0; x <= run.width; x += 16) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, run.height); ctx.stroke(); }
  for (let y = 0; y <= run.height; y += 16) { ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(run.width, y + .5); ctx.stroke(); }
  const colors = ['#7fd0ff', '#ffd479', '#9be7a8', '#e39bff'];
  const measured = state.analysis?._measured ?? [];
  measured.forEach((sheet, si) => {
    const color = colors[si % colors.length];
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.9;
    ctx.strokeRect(sheet.sky.x, sheet.sky.y, sheet.sky.width, sheet.sky.height);
    if (sheet.track?.length) {
      ctx.beginPath();
      sheet.track.forEach((v, i) => i ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y));
      ctx.stroke();
      for (const v of sheet.track) { ctx.beginPath(); ctx.arc(v.x, v.y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  });
  if (state.audit?.sheets) {
    state.audit.sheets.forEach((sheet, si) => {
      for (const r of sheet.pixels) {
        ctx.fillStyle = r.ok ? 'rgba(126,224,150,0.85)' : 'rgba(255,96,80,0.95)';
        ctx.fillRect(r.x - .5, r.y - .5, 1.6, 1.6);
      }
    });
  }
  ctx.globalAlpha = 1;
}

// 初次进入计时档前，卡片区给出引导。
el('timing-sheet-cards').innerHTML = '<p class="hint">点击上方“载入两张重叠核对样片”查看完整核对叙事，或导入/使用星轨场次后自行录入测量片。</p>';
