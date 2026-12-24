// The book page and paper reader. The pages stay clean: marks are kept in small files in _app/marks.
import { h, btn, icon, toast } from './ui.js';
export const marksFile = (path) => '_app/marks/' + path + '.json';
const parse = (t) => { try { return JSON.parse(t).marks || []; } catch { return []; } };
const byId = (a, b) => [...new Map([...a, ...b].map((m) => [m.id, m])).values()];

// Puts page pictures into one small PDF, so papers and book pages open in the same reader.
async function pdfOf(list) {
  const enc = new TextEncoder(), parts = [], at = []; let size = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }, obj = (n, head, data) => { at[n] = size; put(n + ' 0 obj\n' + head); if (data) { put('\nstream\n'); put(data); put('\nendstream'); } put('\nendobj\n'); };
  put('%PDF-1.4\n'); const kids = list.map((_, i) => 3 + i * 3 + ' 0 R').join(' ');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${list.length}/Kids[${kids}]>>`);
  for (let i = 0; i < list.length; i++) {
    let blob = list[i], bytes = new Uint8Array(await blob.arrayBuffer()), info = jpeg(bytes);
    if (!info) { const b = await createImageBitmap(blob), c = h('canvas', { width: b.width, height: b.height }), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, b.width, b.height); x.drawImage(b, 0, 0); blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)); bytes = new Uint8Array(await blob.arrayBuffer()); info = jpeg(bytes); }
    const w = 595, t = Math.round((595 * info.h) / info.w), n = 3 + i * 3, draw = enc.encode(`q ${w} 0 0 ${t} 0 0 cm /I Do Q`);
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${t}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`); obj(n + 1, `<</Length ${draw.length}>>`, draw);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${info.w}/Height ${info.h}/BitsPerComponent 8/ColorSpace/${info.c === 1 ? 'DeviceGray' : 'DeviceRGB'}/Filter/DCTDecode/Length ${bytes.length}>>`, bytes);
  }
  const x = size; put(`xref\n0 ${at.length}\n0000000000 65535 f \n` + at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts).arrayBuffer();
}
function jpeg(b) { if (b[0] !== 0xff || b[1] !== 0xd8) return null; for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return b[i + 9] === 4 ? null : { h: b[i + 5] * 256 + b[i + 6], w: b[i + 7] * 256 + b[i + 8], c: b[i + 9] }; if (m === 0xff || (m >= 0xd0 && m <= 0xd9)) { i += m === 0xff ? 1 : 2; continue; } i += 2 + b[i + 2] * 256 + b[i + 3]; } return null; }

export function makeReader(store, { onFullEnd }) {
  const frame = h('iframe', { src: 'reader.html', title: 'Book pages', allow: 'fullscreen; clipboard-write' }), title = h('b', { class: 'name' }), said = h('span', { class: 'soft small', role: 'status' }), note = h('p', { class: 'state', role: 'status' }), extra = h('span', { class: 'row nowrap', style: { gap: '6px' } });
  const pen = (id, name) => btn(name, () => frame.contentWindow.reader?.tool(id), 'small', { 'data-tool': id, 'aria-pressed': 'false' }), pens = h('span', { class: 'row nowrap', style: { gap: '6px' } }, pen('ink', 'Pen'), pen('inkHighlighter', 'Highlighter'));
  const zoom = (d, sign, label) => h('button', { type: 'button', class: 'icon', 'aria-label': label, title: label, onclick: () => frame.contentWindow.reader?.zoom(d) }, h('b', { 'aria-hidden': 'true', style: { fontSize: '22px' } }, sign));
  const fullBtn = btn('Full screen', () => full(!el.classList.contains('full')), 'small'), el = h('section', { class: 'card reader' }, h('div', { class: 'tools' }, title, said, pens, zoom(-1, '−', 'Zoom out'), zoom(1, '+', 'Zoom in'), btn('Fit', () => frame.contentWindow.reader?.zoom(0), 'small', { title: 'Fit the width' }), extra, fullBtn), h('div', { class: 'stage' }, frame, note));
  let saving = Promise.resolve(), key = '', turn = 0, closeOnExit = null, files = [];
  function full(on) { el.classList.toggle('full', on); document.body.classList.toggle('reading', on); fullBtn.textContent = on ? 'Exit full screen' : 'Full screen'; if (on) el.requestFullscreen?.().catch(() => {}); else { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); closeOnExit?.(); onFullEnd(); } }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && el.classList.contains('full')) full(false); });
  const esc = (e) => { if (e.key === 'Escape' && el.classList.contains('full') && !document.fullscreenElement) full(false); }; document.addEventListener('keydown', esc);
  const inside = () => new Promise((ok) => { const go = () => { const w = frame.contentWindow; if (w?.readerReady) { w.addEventListener('keydown', esc); w.reader.onTool = (t) => pens.querySelectorAll('button').forEach((b) => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); return ok(w.reader); } setTimeout(go, 60); }; go(); });

  // pages: pictures [{ path, page }] or one PDF [{ path }]
  async function open(k, name, pages, opt = {}) {
    title.textContent = name; title.title = name; extra.replaceChildren(...(opt.buttons || [])); closeOnExit = opt.onExit || null; if (k === key) return; key = k; const my = ++turn; said.textContent = ''; note.hidden = false; note.textContent = 'Opening ' + name;
    try {
      const r = await inside(); if (look !== 'Classes') r.theme(look); await r.flush(); const list = [], blobs = [], saved = []; let safe = true;
      for (const p of pages) { let b; try { const q = await fetch(await store.url(p.path)); if (!q.ok) throw 0; b = await q.blob(); } catch { continue; } blobs.push(b); list.push({ path: p.path, was: undefined, last: '[]' }); }
      if (!list.length) throw new Error(store.files.some((f) => f.path === pages[0].path) ? 'Connect to the internet once to load these pages.' : 'The picture files for these pages are not in the folder.');
      const pdf = pages.length === 1 && /\.pdf$/i.test(pages[0].path);
      for (const [i, f] of list.entries()) if (store.files.some((x) => x.path === marksFile(f.path))) try { f.was = await store.read(marksFile(f.path)); const m = parse(f.was); f.last = JSON.stringify(m); saved.push(...m.map((a) => ({ ...a, pageIndex: pdf ? a.pageIndex : i }))); } catch { safe = false; }
      const buffer = pdf ? await blobs[0].arrayBuffer() : await pdfOf(blobs); if (my !== turn) return; files = list;
      await r.open({ name, buffer, saved, start: opt.start, onDirty: () => { said.textContent = safe ? 'Saving' : ''; }, onError: () => { said.textContent = 'Marks not saved'; }, onMarks: (all) => safe ? (saving = saving.then(() => keep(list, all, pdf))) : toast('Your older marks for this page could not be loaded, so new ones are not saved. Connect to the internet and open it again.', 9000) });
      if (my === turn) { note.hidden = true; if (!safe) said.textContent = 'Older marks could not be loaded'; }
    } catch (e) { if (my === turn) { note.textContent = 'This could not be opened. ' + (e?.message || e?.reason?.message || ''); key = ''; } }
  }
  async function keep(list, all, pdf) {
    try {
      for (const [i, f] of list.entries()) {
        let mine = pdf ? all : all.filter((a) => a.pageIndex === i).map((a) => ({ ...a, pageIndex: 0 })); if (JSON.stringify(mine) === f.last) continue;
        for (let n = 0; n < 3; n++) { const text = JSON.stringify({ v: 1, marks: mine }); try { await store.write(marksFile(f.path), text, f.was); f.was = text; f.last = JSON.stringify(mine); if (!store.files.some((x) => x.path === marksFile(f.path))) store.files.push({ path: marksFile(f.path), size: text.length }); break; } catch (e) { if (e.code !== 409 || n === 2) throw e; f.was = e.text; mine = byId(parse(e.text), mine); } }
      }
      said.textContent = 'Marks saved';
    } catch (e) { said.textContent = 'Marks not saved: ' + e.message; }
  }
  let look = 'Classes';
  const theme = (m) => { if (m === look) return; look = m; frame.contentWindow?.reader?.theme(m); };
  return { el, open, full, theme, get key() { return key; }, isFull: () => el.classList.contains('full'), flush: () => frame.contentWindow?.reader?.flush() };
}
