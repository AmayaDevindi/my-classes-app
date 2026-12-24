// Shows a note the way Obsidian does: callouts, maths, diagrams, pictures, videos, links between notes.
import { folderOf, isHidden } from './lib.js';
import { h, icon } from './ui.js';
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yt = (u) => (u.match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/) || [])[1];
const md = window.markdownit({ html: false, linkify: true, breaks: true });
const tex = (s, block) => window.katex.renderToString(s, { displayMode: block, throwOnError: false });

md.inline.ruler.before('escape', 'math', (st, silent) => {
  if (st.src[st.pos] !== '$') return false;
  const two = st.src[st.pos + 1] === '$', from = st.pos + (two ? 2 : 1); let i = from;
  for (; (i = st.src.indexOf(two ? '$$' : '$', i)) >= 0 && st.src[i - 1] === '\\'; i++);
  if (i <= from) return false; const s = st.src.slice(from, i);
  if (!two && (/^\s|\s$/.test(s) || /\d/.test(st.src[i + 1] || ''))) return false;
  if (!silent) { const t = st.push('math', '', 0); t.content = s; t.block = two; } st.pos = i + (two ? 2 : 1); return true;
});
md.renderer.rules.math = (t, i) => tex(t[i].content, t[i].block);
md.block.ruler.before('fence', 'mathblock', (st, a, b, silent) => {
  const at = st.bMarks[a] + st.tShift[a]; if (st.src.slice(at, at + 2) !== '$$') return false;
  let text = st.src.slice(at + 2, st.eMarks[a]), n = a;
  if (/\$\$\s*$/.test(text)) text = text.replace(/\$\$\s*$/, ''); else { if (text.includes('$$')) return false; for (n = a + 1; n < b; n++) { const l = st.src.slice(st.bMarks[n] + st.tShift[n], st.eMarks[n]); if (/\$\$\s*$/.test(l)) { text += '\n' + l.replace(/\$\$\s*$/, ''); break; } text += '\n' + l; } if (n >= b) return false; }
  if (silent) return true; const t = st.push('mathblock', '', 0); t.content = text; t.map = [a, n + 1]; st.line = n + 1; return true;
}, { alt: ['paragraph'] });
md.renderer.rules.mathblock = (t, i) => '<div>' + tex(t[i].content.trim(), true) + '</div>';
md.inline.ruler.before('link', 'wiki', (st, silent) => {
  const m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(st.src.slice(st.pos)); if (!m) return false;
  if (!silent) { const t = st.push('wiki', '', 0); t.content = m[1]; t.info = m[2] || m[1].replace(/^#/, '').replace('#', ', '); } st.pos += m[0].length; return true;
});
md.renderer.rules.wiki = (t, i) => `<a href="#" data-wiki="${esc(t[i].content)}">${esc(t[i].info)}</a>`;
md.inline.ruler.before('html_inline', 'br', (st, silent) => { const m = /^<br\s*\/?>/i.exec(st.src.slice(st.pos, st.pos + 8)); if (!m) return false; if (!silent) st.push('hardbreak', 'br', 0); st.pos += m[0].length; return true; });
md.renderer.rules.image = (t, i) => {
  const src = t[i].attrGet('src') || '', [alt, w] = (t[i].content || '').split('|'), id = yt(src);
  if (id) return `<button type="button" class="yt" data-yt="${id}"><img alt="" src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" loading="lazy"><b>Play the video here</b></button>`;
  const web = /^https?:/.test(src), width = Number(w) ? ` style="width:${Number(w)}px"` : '';
  return web ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"${width}>` : `<img class="wait" data-src="${esc(decodeURI(src))}" alt="${esc(alt || '')}"${width}>`;
};
md.renderer.rules.table_open = () => '<div class="tw"><table>'; md.renderer.rules.table_close = () => '</table></div>';
const link = md.renderer.rules.link_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (t, i, ...r) => { if (/^https?:/.test(t[i].attrGet('href') || '')) { t[i].attrSet('target', '_blank'); t[i].attrSet('rel', 'noopener'); } return link(t, i, ...r); };
const fence = md.renderer.rules.fence; md.renderer.rules.fence = (t, i, ...r) => /^mermaid/.test(t[i].info) ? `<div class="mermaid-src">${esc(t[i].content)}</div>` : fence(t, i, ...r);

md.core.ruler.after('block', 'obsidian', (st) => {
  const T = st.tokens;
  for (let i = 0; i < T.length; i++) {
    if (T[i].type === 'blockquote_open' && T[i + 1]?.type === 'paragraph_open') {
      const m = /^\[!([\w-]+)\]([-+]?)[ \t]*([^\n]*)\n?/.exec(T[i + 2].content); if (!m) continue;
      let j = i, n = 0; do { if (T[j].type === 'blockquote_open') n++; if (T[j].type === 'blockquote_close') n--; j++; } while (n);
      T[i].type = 'callout_open'; T[j - 1].type = 'callout_close'; T[i].meta = { kind: m[1].toLowerCase(), open: m[2] !== '-', title: m[3] || m[1][0].toUpperCase() + m[1].slice(1) };
      T[i + 2].content = T[i + 2].content.slice(m[0].length); if (!T[i + 2].content) T.splice(i + 1, 3);
    }
    if (T[i].type === 'list_item_open' && T[i + 2]?.type === 'inline') { const m = /^\[([ xX])\] /.exec(T[i + 2].content); if (m) { T[i].attrJoin('class', 'task-i'); T[i].meta = { box: m[1] !== ' ' }; T[i + 2].content = T[i + 2].content.slice(4); } }
  }
});
const item = md.renderer.rules.list_item_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.list_item_open = (t, i, ...r) => item(t, i, ...r) + (t[i].meta && 'box' in t[i].meta ? `<input type="checkbox" data-line="${t[i].map[0]}"${t[i].meta.box ? ' checked' : ''} aria-label="Tick"><div>` : '');
md.renderer.rules.list_item_close = (t, i, o, e, s) => { let n = 0, j = i; do { if (t[j].type === 'list_item_close') n++; if (t[j].type === 'list_item_open') n--; j--; } while (n); return (t[j + 1].meta && 'box' in t[j + 1].meta ? '</div>' : '') + s.renderToken(t, i, o); };
md.renderer.rules.callout_open = (t, i) => { const m = t[i].meta; return `<details class="co ${m.kind.replace(/[^\w-]/g, '')}"${m.open ? ' open' : ''}><summary><svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg><span>${md.renderInline(m.title)}</span></summary><div>`; };
md.renderer.rules.callout_close = () => '</div></details>';

// "![[pic.jpg|300]]" becomes a normal picture. Ticks and bookmarks have their own buttons, so their lines are left out.
const prepare = (text) => { let code = false; return text.split('\n').map((l) => { if (/^\s*(> ?)*```/.test(l)) code = !code; if (code) return l; if (isHidden(l)) return ''; return l.replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, p, w) => `![|${w || ''}](<${encodeURI(p)}>)`).replace(/(!\[[^\]]*\]\()([^)<>]* [^)<>]*)\)/g, (m, a, u) => `${a}<${u}>)`); }).join('\n'); };

const join = (base, p) => { const out = base.split('/').slice(0, -1); for (const x of p.split('/')) if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); return out.join('/'); };
export const resolve = (note, src, files) => { const p = join(note, src); if (files.has(p)) return p; const name = src.split('/').pop(), folder = folderOf(note); for (const f of files) if (f.startsWith(folder + '/') && f.endsWith('/' + name)) return f; return p; };

// Book pages of a section: the pictures in its "Book pages .." box. They are shown beside the note.
export function bookPages(text) {
  const pages = [], lines = text.split('\n'), rest = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^> \[!example\][-+]?.*pages?\b/i.test(lines[i])) {
      const box = [lines[i]]; let j = i + 1; while (/^>/.test(lines[j] || '')) box.push(lines[j++]);
      if (box.slice(1).every((l) => /^>\s*(!\[.*)?$/.test(l))) {
        for (const l of box) { const m = /!\[\[([^\]|]+)/.exec(l) || /!\[[^\]]*\]\(<?([^)>]+)>?\)/.exec(l); if (m) pages.push(m[1]); }
        box.forEach(() => rest.push('')); i = j - 1; continue;
      }
    }
    rest.push(lines[i]);
  }
  return { pages, rest: rest.join('\n') };
}

export function render(text, { path, files, store, mark, onMark, onTick, onWiki, zoom }) {
  const el = h('div', { class: 'md' }); el.innerHTML = md.render(prepare(text));
  for (const x of [...el.querySelectorAll('h3')]) {
    const name = x.textContent, here = mark && mark.head && mark.head === name;
    const w = h('div', { class: 'hd' + (here ? ' here' : '') }); x.replaceWith(w); w.append(x, h('button', { type: 'button', 'aria-pressed': String(!!here), 'aria-label': 'Bookmark: stopped at ' + name, title: 'Stopped here', onclick: () => onMark(name) }, here && 'Stopped here', icon('mark', 18, here)));
  }
  for (const b of el.querySelectorAll('input[data-line]')) b.addEventListener('change', () => onTick(Number(b.dataset.line)));
  for (const a of el.querySelectorAll('[data-wiki]')) a.addEventListener('click', (e) => { e.preventDefault(); onWiki(a.dataset.wiki); });
  for (const b of el.querySelectorAll('[data-yt]')) b.addEventListener('click', () => { if (!navigator.onLine) return; b.replaceWith(h('iframe', { src: 'https://www.youtube-nocookie.com/embed/' + b.dataset.yt + '?autoplay=1', allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowfullscreen: true, title: 'Video', referrerpolicy: 'strict-origin-when-cross-origin' })); });
  pictures(el, path, files, store, zoom);
  const dia = [...el.querySelectorAll('.mermaid-src')]; if (dia.length) drawings(dia);
  return el;
}
export function pictures(el, path, files, store, zoom) {
  const seen = new IntersectionObserver((list) => { for (const x of list) if (x.isIntersecting) { seen.unobserve(x.target); load(x.target); } }, { rootMargin: '600px' });
  const load = async (img) => { try { img.src = await store.url(resolve(path, img.dataset.src, files)); img.onload = () => img.classList.remove('wait'); img.onerror = () => miss(img); } catch (e) { miss(img, e.message); } };
  const miss = (img, why) => img.replaceWith(h('div', { class: 'soft small' }, 'Picture not here: ' + img.dataset.src.split('/').pop() + (why && why !== 'Not found' ? ' (' + why + ')' : '')));
  for (const img of el.querySelectorAll('img[data-src]')) { seen.observe(img); img.addEventListener('click', () => img.src && zoom(img.src, img.alt)); }
}
let mermaid;
async function drawings(list) {
  mermaid ||= new Promise((res, rej) => { const s = h('script', { src: 'vendor/mermaid.min.js' }); s.onload = () => { window.mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' }); res(window.mermaid); }; s.onerror = rej; document.head.append(s); });
  try { const m = await mermaid; for (const [i, d] of list.entries()) { try { d.innerHTML = (await m.render('dia' + Date.now() + i, d.textContent)).svg; } catch { d.replaceWith(h('pre', null, d.textContent)); } } } catch {}
}
