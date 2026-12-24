// Small helpers for building the screens.
export function h(tag, props, ...kids) {
  const el = tag === 'svg' || tag === 'path' ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'indeterminate') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(9)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const I = {
  menu: 'M3 6h18M3 12h18M3 18h18', chev: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', x: 'M6 6l12 12M18 6L6 18', mark: 'M6 3h12v18l-6-5-6 5z', today: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4', notes: 'M5 3h10l4 4v14H5zM9 11h6M9 15h6', fees: 'M3 7h18v11H3zM12 10.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4', cog: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', play: 'M7 4l13 8-13 8z', side: 'M4 5h16v14H4zM10 5v14'
};
export const icon = (name, size = 20, fill) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: fill ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: name === 'chev' ? 'chev' : '' }, h('path', { d: I[name] }));
export const btn = (label, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, label);
export const field = (label, input) => h('label', { class: 'f' }, h('span', { style: { color: 'inherit' } }, label), input);
let timer;
export function toast(text, ms = 4000) { document.querySelector('.toast')?.remove(); const t = h('div', { class: 'toast', role: 'status' }, text); document.body.append(t); clearTimeout(timer); timer = setTimeout(() => t.remove(), ms); }
export function dialog(title, body, cls = '') {
  const d = h('dialog', { class: cls, 'aria-label': title }, h('div', { class: 'row sp nowrap', style: { marginBottom: '12px' } }, h('h2', null, title), h('button', { type: 'button', class: 'icon', 'aria-label': 'Close', onclick: () => d.close() }, icon('x'))), body);
  d.addEventListener('close', () => d.remove()); d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
export const ask = (title, text, yes) => new Promise((res) => { let ok = false; const d = dialog(title, h('div', { class: 'col' }, h('p', null, text), h('div', { class: 'row' }, btn(yes, () => { ok = true; d.close(); }, 'go'), btn('Cancel', () => d.close())))); d.addEventListener('close', () => res(ok)); });
export const when = (s) => { if (!s) return 'Not yet'; const d = new Date(s); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase(); };
