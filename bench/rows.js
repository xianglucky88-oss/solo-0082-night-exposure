import { sourceColor } from '../stack/provenance.js';
const labels = { 'no-reference': '无背景样点', clipped: '饱和面积过大', 'bright-sky': '天空过亮' };

function makeSelect(role, value, options, label, onChange) {
  const select = document.createElement('select');
  select.dataset.role = role;
  select.setAttribute('aria-label', label);
  for (const [optionValue, text] of options) {
    select.add(new Option(text, optionValue));
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value, select));
  return select;
}

const wholeOptions = [['auto', '整张自动'], ['yes', '整张保留'], ['no', '整张跳过']];
const roleOptions = [['auto', '资格自动'], ['include', '强制纳入'], ['exclude', '仅侧排除']];

export function rows(node, verdict, handlers, roleState = { sky: new Map(), ground: new Map() }) {
  const skyMap = roleState.sky ?? new Map();
  const groundMap = roleState.ground ?? new Map();
  node.replaceChildren(...verdict.map((row, index) => {
    const line = document.createElement('li'), badge = document.createElement('span');
    badge.className = 'source';
    badge.style.backgroundColor = `rgb(${sourceColor(index).slice(0, 3).join(',')})`;
    const description = document.createElement('span');
    description.className = 'frame-description';
    const quality = row.issue ? labels[row.issue] : `背景 ${row.sky.toFixed(3)}`;
    let participation = row.included ? '整张保留' : '整张排除';
    if (row.skyRole && row.groundRole) {
      participation = `天空${row.skyRole.included ? '可' : '否'} · 地景${row.groundRole.included ? '可' : '否'}`;
    }
    description.textContent = `${row.id} · ${quality} · ${participation}`;

    const whole = makeSelect('whole',
      row.override === null || row.override === undefined ? 'auto' : row.override ? 'yes' : 'no',
      wholeOptions, `${row.id} 的整张曝光设置`,
      (value, select) => handlers.onWhole?.(row.id, value, index, select));

    const sky = makeSelect('sky', skyMap.get(row.id) ?? 'auto', roleOptions,
      `${row.id} 的天空资格`, (value, select) => handlers.onSky?.(row.id, value, index, select));
    const ground = makeSelect('ground', groundMap.get(row.id) ?? 'auto', roleOptions,
      `${row.id} 的地景资格`, (value, select) => handlers.onGround?.(row.id, value, index, select));

    line.append(badge, description, whole, sky, ground);
    return line;
  }));
}
