// Runs inside the reader frame: EmbedPDF (free, MIT) shows the pages; marks are handed back to the app to save.
import EmbedPDF from './vendor/embedpdf/embedpdf.js';
const at = (p) => new URL('vendor/embedpdf/' + p, import.meta.url).href, small = innerWidth < 700;
const el = EmbedPDF.init({
  type: 'container', target: document.getElementById('v'), worker: true, wasmUrl: at('pdfium.wasm'), fontFallback: null, tabBar: 'never',
  fonts: { ui: { stylesheetUrl: null, family: 'system-ui, sans-serif' }, signature: null }, stamp: { manifests: [], defaultLibrary: false },
  disabledCategories: ['redaction', 'form', 'insert', 'stamp', 'signature', 'document', 'security', 'mode-insert', 'mode-form', 'mode-redact', 'annotation-link', 'annotation-group', 'panel-comment', 'annotation-comment'],
  zoom: { defaultZoomLevel: 'fit-width' }, annotations: { annotationAuthor: 'Me' },
  theme: { preference: 'dark', dark: { background: { app: '#0b0e0d', surface: '#18201d', surfaceAlt: '#18201d', elevated: '#212b27', input: '#101513' }, foreground: { primary: '#e8eeeb', secondary: '#c4d0ca', muted: '#a3b1ab' }, border: { default: '#46554f', subtle: '#2b3632' }, accent: { primary: '#2f9668', primaryHover: '#38a877', primaryActive: '#227a53', primaryLight: '#1c3529', primaryForeground: '#ffffff' }, interactive: { hover: '#212b27', active: '#2b3632', selected: '#1c3529', focus: '#8fd6b1' } } },
});
const reg = await el.registry, get = (id) => reg.getPlugin(id)?.provides(), task = (t) => t.toPromise();
const docs = get('document-manager'), marks = get('annotation');
let now = null, timer;
const collect = async (d) => (await task(marks.forDocument(d.id).exportAnnotations())).map((x) => x.annotation).filter((a) => !d.own.has(a.id)).map(({ appearanceModes, ...a }) => a);
async function save(d) { clearTimeout(timer); if (!d || !d.dirty) return; d.dirty = false; try { d.onMarks(await collect(d)); } catch (e) { d.onError(e); } }
marks.onAnnotationEvent((e) => { if (!now || e.documentId !== now.id || !now.live || e.type === 'loaded') return; now.dirty = true; now.onDirty(); clearTimeout(timer); const d = now; timer = setTimeout(() => save(d), 900); });
const date = (a) => { for (const k of ['created', 'modified']) if (a[k]) a[k] = new Date(a[k]); return a; };
globalThis.reader = {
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
