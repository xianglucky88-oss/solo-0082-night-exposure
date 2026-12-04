import { sourceColor } from '../stack/provenance.js';
const labels = { 'no-reference': '无背景样点', clipped: '饱和面积过大', 'bright-sky': '天空过亮' };
export function rows(node, verdict, choose, timed) {
  node.replaceChildren(...verdict.map((row, index) => {
    const line = document.createElement('li'), badge = document.createElement('span');
    badge.className = 'source'; badge.style.backgroundColor = `rgb(${sourceColor(index).slice(0, 3).join(',')})`;
    const description = document.createElement('span');
    description.textContent = `${row.id} · ${row.issue ? labels[row.issue] : `背景 ${row.sky.toFixed(3)}`} · ${row.included ? '保留' : '排除'}`;
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${row.id} 的保留方式`);
    for (const [value, text] of [['auto', '自动'], ['yes', '强制保留'], ['no', '强制排除']]) select.add(new Option(text, value));
    select.value = row.override === null ? 'auto' : row.override ? 'yes' : 'no';
    select.onchange = () => choose(row.id, select.value, index);
    line.append(badge, description, select);
    if (timed) {
      const input = document.createElement('input');
      input.type = 'number'; input.step = 'any'; input.placeholder = '无时刻';
      input.setAttribute('aria-label', `${row.id} 的快门打开时刻`);
      input.title = '同一时钟下的快门打开时刻；留空则不参与时标成片';
      const saved = timed.opens.get(row.id);
      if (saved !== undefined) input.value = saved;
      input.onchange = () => timed.onTime(row.id, input.value, index);
      line.append(input);
    }
    return line;
  }));
}
