// Runs inside the reader frame: EmbedPDF (free, MIT) shows the pages; marks are handed back to the app to save.
import EmbedPDF from './vendor/embedpdf/embedpdf.js';
const at = (p) => new URL('vendor/embedpdf/' + p, import.meta.url).href, small = innerWidth < 700;
// The same colours as the app around it.
function themeOf(mode) {
  const [bg, card, raise, line, edge, soft, go, over, tint, lit] = { All: ['#111213', '#1a1c1e', '#24272a', '#303437', '#51575c', '#a9afb4', '#5a636a', '#69737b', '#2d3235', '#d5dbe0'], BA: ['#0e1319', '#16202b', '#1f2d3c', '#28394c', '#466180', '#a2b1c1', '#2b67a8', '#3377c0', '#1b3654', '#9cc8f7'], BIT: ['#131018', '#1e1828', '#2a2238', '#382c4a', '#5f4c7a', '#b0a5be', '#7a4bab', '#8a58bf', '#392454', '#d0b3f4'] }[mode] || ['#101513', '#18201d', '#212b27', '#2b3632', '#46554f', '#a3b1ab', '#2f9668', '#38a877', '#1c3529', '#8fd6b1'];
  return { preference: 'dark', dark: { background: { app: '#0b0e0d', surface: card, surfaceAlt: card, elevated: raise, input: bg }, foreground: { primary: '#e8eeeb', secondary: '#c4d0ca', muted: soft }, border: { default: edge, subtle: line }, accent: { primary: go, primaryHover: over, primaryActive: go, primaryLight: tint, primaryForeground: '#ffffff' }, interactive: { hover: raise, active: line, selected: tint, focus: lit } } };
}
const el = EmbedPDF.init({
  type: 'container', target: document.getElementById('v'), worker: true, wasmUrl: at('pdfium.wasm'), fontFallback: null, tabBar: 'never',
  fonts: { ui: { stylesheetUrl: null, family: 'system-ui, sans-serif' }, signature: null }, stamp: { manifests: [], defaultLibrary: false },
  disabledCategories: ['redaction', 'form', 'insert', 'stamp', 'signature', 'document', 'security', 'mode-insert', 'mode-form', 'mode-redact', 'annotation-link', 'annotation-group', 'panel-comment', 'annotation-comment'],
  zoom: { defaultZoomLevel: 'fit-width' }, annotations: { annotationAuthor: 'Me' },
  theme: themeOf(new URLSearchParams(location.search).get('mode')),
});
const reg = await el.registry, get = (id) => reg.getPlugin(id)?.provides(), task = (t) => t.toPromise();
const docs = get('document-manager'), marks = get('annotation');
let now = null, timer;
const collect = async (d) => (await task(marks.forDocument(d.id).exportAnnotations())).map((x) => x.annotation).filter((a) => !d.own.has(a.id)).map(({ appearanceModes, ...a }) => a);
async function save(d) { clearTimeout(timer); if (!d || !d.dirty) return; d.dirty = false; try { d.onMarks(await collect(d)); } catch (e) { d.onError(e); } }
marks.onAnnotationEvent((e) => { if (!now || e.documentId !== now.id || !now.live || e.type === 'loaded') return; now.dirty = true; now.onDirty(); clearTimeout(timer); const d = now; timer = setTimeout(() => save(d), 900); });
const date = (a) => { for (const k of ['created', 'modified']) if (a[k]) a[k] = new Date(a[k]); return a; };
globalThis.reader = {
  theme: (mode) => { try { el.setTheme?.(themeOf(mode)); } catch {} },
  async open({ name, buffer, saved, onMarks, onDirty, onError, start }) {
    const old = now; await save(old); const id = 'd' + Math.random().toString(36).slice(2), d = (now = { id, own: new Set(), live: false, onMarks, onDirty, onError });
    const loaded = new Promise((ok) => { const off = marks.onAnnotationEvent((e) => { if (e.documentId === id && e.type === 'loaded') { off(); ok(); } }); setTimeout(ok, 6000); });
    const res = await task(docs.openDocumentBuffer({ buffer, name, documentId: id, autoActivate: true })); await task(res.task); if (old) task(docs.closeDocument(old.id)).catch(() => {});
    await loaded; if (now !== d) return;
    for (const x of await task(marks.forDocument(id).exportAnnotations())) d.own.add(x.annotation.id);
    if (saved.length) marks.forDocument(id).importAnnotations(saved.map((a) => ({ annotation: date({ ...a }) })));
    if (start > 1) setTimeout(() => get('scroll')?.forDocument(id).scrollToPage({ pageNumber: start, behavior: 'instant' }), 200);
    try { get('commands').execute('mode:annotate', id); } catch {}   // pen and highlighter are ready
    setTimeout(() => { d.live = true; }, 400);
  },
  zoom: (d) => { const z = get('zoom').forDocument(now.id); d > 0 ? z.zoomIn() : d < 0 ? z.zoomOut() : z.requestZoom('fit-width'); },
  tool: (t) => { const a = marks.forDocument(now.id); a.setActiveTool(a.getActiveTool()?.id === t ? null : t); }, onTool: null,
  flush: () => save(now), page: () => { try { return get('scroll').forDocument(now.id).getCurrentPage(); } catch { return 1; } }, el, reg,
};
marks.onActiveToolChange((e) => globalThis.reader.onTool?.(e.tool?.id || '')); globalThis.readerReady = true;
