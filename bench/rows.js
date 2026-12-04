import { sourceColor } from '../stack/provenance.js';
const labels = { 'no-reference': '无背景样点', clipped: '饱和面积过大', 'bright-sky': '天空过亮', 'no-plane': '背景校平未通过' };
export function rows(node, verdict, choose) {
  node.replaceChildren(...verdict.map((row, index) => {
    const line = document.createElement('li'), badge = document.createElement('span');
    badge.className = 'source'; badge.style.backgroundColor = `rgb(${sourceColor(index).slice(0, 3).join(',')})`;
    const description = document.createElement('span');
    const detail = row.blocked ? `${row.blockedReason ?? '背景校平未通过'}，无法手动纳入` : row.issue ? labels[row.issue] : `背景 ${row.sky.toFixed(3)}`;
    description.textContent = `${row.id} · ${detail} · ${row.included ? '保留' : '排除'}`;
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${row.id} 的保留方式`);
    for (const [value, text] of [['auto', '自动'], ['yes', '强制保留'], ['no', '强制排除']]) select.add(new Option(text, value));
    select.value = row.override === null ? 'auto' : row.override ? 'yes' : 'no';
    if (row.blocked) select.disabled = true;
    select.onchange = () => choose(row.id, select.value, index);
    line.append(badge, description, select);
    return line;
  }));
}
