// Where the screens read and save. The laptop uses its own folders, the phone uses the private GitHub repository.
import { DATA_FILE, DEGREES, emptyData, mergeData, modeOf, modulesOf, sameData, stable, mergeMarks } from './lib.js';

class Base extends EventTarget {
  data = emptyData(); files = []; status = { ready: false, busy: false, error: '', last: '', waiting: 0, big: [] }; settings = {};
  fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  // change({ classes: { id: {...} } }) : records get a time, so the newest change wins everywhere
  change(part) {
    const t = Date.now(), add = emptyData();
    for (const [table, recs] of Object.entries(part)) for (const [id, r] of Object.entries(recs)) add[table][id] = { ...(this.data[table][id] || {}), ...r, t };
    this.data = mergeData(this.data, add);
    this.fire('data');
    return this.saveData(add);
  }
  folders() { return this.files.filter((f) => f.dir && !f.path.includes('/') && !/^[_.]/.test(f.path) && !DEGREES.includes(f.path)).map((f) => f.path); }
  modules(degree) { return modulesOf(this.files, degree); }
  under(prefix) { return this.files.filter((f) => !f.dir && f.path.startsWith(prefix + '/')); }
}

/* ---------- laptop ---------- */
export class Laptop extends Base {
  kind = 'laptop';
  async api(method, path, body) {
    let r;
    try { r = await fetch('/api/' + path, { method, headers: { 'x-app': '1' }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) }); }
    catch { throw new Error('The app has stopped. Open “Study” from the desktop again.'); }
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { code: r.status, text: j.text }); return j;
  }
  async init() {
    const b = await this.api('GET', 'boot');
    this.data = mergeData(emptyData(), b.data); this.files = b.tree; this.status = b.status; this.settings = b.settings;
    const es = new EventSource('/api/events'); let opened = false;
    es.onopen = async () => { if (opened) { this.data = mergeData(this.data, await this.api('GET', 'data')); await this.refresh(); this.fire('data'); } opened = true; };
    es.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'tools') this.fire('tools', m.tools);
      if (m.type === 'status') { this.status = m.status; this.fire('status'); }
      if (m.type === 'data' || (m.type === 'files' && m.files.includes(DATA_FILE))) { const d = mergeData(this.data, await this.api('GET', 'data')); if (!sameData(d, this.data)) { this.data = d; this.fire('data'); } }
      if (m.type === 'files' && m.files.some((f) => f !== DATA_FILE)) { this.files = await this.api('GET', 'tree'); this.fire('files', m.files); }
    };
  }
  async refresh() { this.files = await this.api('GET', 'tree'); this.fire('files', []); }
  saveData(add) { return this.api('POST', 'data', add); }
  notes(folder) { return this.api('GET', 'notes?folder=' + encodeURIComponent(folder)); }
  async read(path) { return (await this.api('GET', 'text?path=' + encodeURIComponent(path))).text; }
  write(path, text, was) { return this.api('POST', 'text', { path, text, was }); }
  async url(path) { return '/f/' + path.split('/').map(encodeURIComponent).join('/'); }
  upload(path, file) { return this.api('POST', 'upload?path=' + encodeURIComponent(path), file); }
  backup() { return this.api('POST', 'backup', {}); }
  calendar(body) { return this.api('POST', 'calendar', body); }
  calendarCache() { return this.api('GET', 'calendar'); }
  get calendarOn() { return !!this.settings.calUrl; }
  async saveSettings(s) { this.settings = await this.api('POST', 'settings', s); this.fire('status'); return this.settings; }
}

/* ---------- small database on the phone ---------- */
const DB = (() => {
  let db;
  const open = () => db ||= new Promise((res, rej) => { const r = indexedDB.open('my-classes', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('blobs'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = async (s, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const q = fn(d.transaction(s, mode).objectStore(s)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); };
  return { get: (s, k) => run(s, 'readonly', (o) => o.get(k)), set: (s, k, v) => run(s, 'readwrite', (o) => o.put(v, k)), del: (s, k) => run(s, 'readwrite', (o) => o.delete(k)), keys: (s) => run(s, 'readonly', (o) => o.getAllKeys()), clear: (s) => run(s, 'readwrite', (o) => o.clear()) };
})();
const b64 = async (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1] || ''); r.readAsDataURL(blob); });

/* ---------- phone ---------- */
export class Phone extends Base {
  kind = 'phone'; api = globalThis.GITHUB_API || 'https://api.github.com'; pending = {}; shas = {}; urls = new Map();
  async init() {
    this.settings = (await DB.get('kv', 'settings')) || {};
    this.data = mergeData(emptyData(), await DB.get('kv', 'data'));
    this.shas = (await DB.get('kv', 'shas')) || {}; this.pending = (await DB.get('kv', 'pending')) || {}; this.mods = (await DB.get('kv', 'mods')) || [];
    this.unsent = !!(await DB.get('kv', 'unsent')); this.status.last = (await DB.get('kv', 'last')) || '';
    this.status.ready = !!this.settings.t; this.list(); this.count();
    if (this.status.ready) {
      navigator.storage?.persist?.();
      if (!Object.keys(this.shas).length) await this.sync().catch(() => {}); else this.sync().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sync().catch(() => {}); });
      addEventListener('online', () => this.sync().catch(() => {}));
      setInterval(() => { if (!document.hidden) this.sync().catch(() => {}); }, 90000);
    }
  }
  async pair(s) {
    const r = await this.gh('', { settings: s }); if (!r.ok) throw new Error(r.status === 401 ? 'GitHub says this key is not right' : 'This key cannot see ' + s.o + '/' + s.r);
    await DB.set('kv', 'settings', s); this.settings = s; this.status.ready = true; await this.sync();
  }
  async forget() { await DB.clear('kv'); await DB.clear('blobs'); }
  // Three private repositories: classes, BA and BIT. A path that starts with BA/ or BIT/ belongs to that one.
  repos() { const s = this.settings; return [['', s.r], ['BA/', s.ba], ['BIT/', s.bit]].filter((x) => x[1]); }
  repoOf(path) { const m = modeOf(path); return m === 'Classes' ? this.settings.r : m === 'BA' ? this.settings.ba : this.settings.bit; }
  async gh(path, { method = 'GET', body, raw, settings: s = this.settings, repo = s.r } = {}) {
    try { return await fetch(`${this.api}/repos/${s.o}/${repo}${path}`, { method, cache: 'no-store', headers: { authorization: 'Bearer ' + s.t, accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' }, body: body && JSON.stringify(body) }); }
    catch { throw Object.assign(new Error('No internet. Changes wait here and are sent later.'), { offline: true }); }
  }
  list() {
    const dirs = new Set(), out = [];
    for (const [path, f] of Object.entries(this.shas)) { out.push({ path, size: f.size }); const p = path.split('/'); for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join('/')); }
    for (const m of this.mods || []) { const p = m.split('/'); for (let i = 1; i <= p.length; i++) dirs.add(p.slice(0, i).join('/')); }
    for (const path of Object.keys(this.pending)) if (!this.shas[path]) out.push({ path, size: 0 });
    this.files = [...[...dirs].map((path) => ({ path, dir: true })), ...out].sort((a, b) => a.path.localeCompare(b.path));
  }
  count() { this.status.waiting = Object.keys(this.pending).length + (this.unsent ? 1 : 0); }
  tell(x) { Object.assign(this.status, x); this.count(); this.fire('status'); }
  sync() { return (this.going ||= this.doSync().finally(() => { this.going = null; if (this.more) { this.more = false; this.sync().catch(() => {}); } })); }
  async doSync() {
    this.tell({ busy: true, error: '' });
    try {
      await this.tree();
      await this.flush();
      const last = new Date().toISOString(); await DB.set('kv', 'last', last); this.tell({ busy: false, last });
      this.keepNotes();
    } catch (e) { this.tell({ busy: false, error: e.message }); throw e; }
  }
  async tree() {
    const before = this.shas, now = {};
    for (const [prefix, repo] of this.repos()) {
      const r = await this.gh('/git/trees/main?recursive=1', { repo }), none = r.status === 404 || r.status === 409;
      if (none && prefix) continue;                              // BA or BIT has no backup yet
      if (none) throw new Error('The laptop has not backed up yet. Press “Back up to GitHub” on the laptop first.');
      if (!r.ok) throw new Error(r.status === 401 ? 'The GitHub key has ended. Sign in again in Settings.' : 'GitHub did not answer (' + r.status + '). Try again soon.');
      for (const x of (await r.json()).tree) if (x.type === 'blob') now[prefix + x.path] = { sha: x.sha, size: x.size, repo };
      const b = await this.gh('/git/trees/big-files', { repo }); if (!b.ok) continue;
      const at = (await b.json()).tree.find((x) => x.path === 'list.json'); if (!at) continue;
      for (const [f, x] of Object.entries(JSON.parse(await (await this.blob({ sha: at.sha, size: at.size, repo })).text()))) now[prefix + f] = { sha: x.id, size: x.size, repo, parts: x.parts };
    }
    this.shas = now; await DB.set('kv', 'shas', now);
    if (DEGREES.some((d) => now[d + '/_app/modules.json']?.sha !== before[d + '/_app/modules.json']?.sha)) {
      this.mods = []; for (const d of DEGREES) { const f = now[d + '/_app/modules.json']; if (f) this.mods.push(...JSON.parse(await (await this.blob(f)).text())); } await DB.set('kv', 'mods', this.mods);
    }
    this.list();
    if (now[DATA_FILE] && now[DATA_FILE].sha !== before[DATA_FILE]?.sha) {
      const d = mergeData(this.data, JSON.parse(await (await this.blob(now[DATA_FILE])).text()));
      if (!sameData(d, this.data)) { this.data = d; await DB.set('kv', 'data', d); this.fire('data'); }
    }
    const changed = Object.keys(now).filter((p) => p !== DATA_FILE && before[p]?.sha !== now[p].sha);
    if (changed.length || Object.keys(before).length !== Object.keys(now).length) this.fire('files', changed);
  }
  async put(path, content, sha, message) {
    const repo = this.repoOf(path); if (!repo) throw new Error('This phone does not know that backup yet. Sign in again in Settings.');
    const r = await this.gh('/contents/' + path.split('/').slice(modeOf(path) === 'Classes' ? 0 : 1).map(encodeURIComponent).join('/'), { method: 'PUT', repo, body: { message, content, sha, branch: 'main' } });
    if (r.status === 409 || r.status === 422) return null;
    if (!r.ok) throw new Error('GitHub did not save it (' + r.status + '). It will try again.');
    const j = await r.json(); this.shas[path] = { sha: j.content.sha, size: j.content.size, repo }; await DB.set('kv', 'shas', this.shas); return j.content.sha;
  }
  async flush() {
    for (let i = 0; this.unsent && i < 4; i++) {
      const sending = this.data, text = stable(sending);
      if (await this.put(DATA_FILE, await b64(new Blob([text])), this.shas[DATA_FILE]?.sha, 'Changes from the phone')) { if (this.data === sending) { this.unsent = false; await DB.set('kv', 'unsent', false); } }
      else await this.tree();                                    // someone else saved first: merge, then try again
    }
    for (const path of Object.keys(this.pending)) {
      const p = this.pending[path]; let to = path;
      if (path.startsWith('_app/marks/') && this.shas[path] && this.shas[path].sha !== p.base) { try { p.text = JSON.stringify(mergeMarks(JSON.parse(p.text), JSON.parse(await (await this.blob(this.shas[path])).text()))); } catch { this.more = true; continue; } }
      else if (p.base && this.shas[path] && this.shas[path].sha !== p.base) to = path.replace(/(\.\w+)?$/, ' (phone copy)$1');
      const sha = await this.put(to, await b64(p.blob || new Blob([p.text])), this.shas[to]?.sha, 'Note changed on the phone');
      if (sha) { if (p.text !== undefined) await DB.set('blobs', sha, new Blob([p.text])); if (this.pending[path] === p) delete this.pending[path]; else this.pending[path].base = sha; await DB.set('kv', 'pending', this.pending); } else this.more = true;
    }
    this.list();
  }
  soon() { this.count(); this.fire('status'); clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.going) this.more = true; else this.sync().catch(() => {}); }, 1500); }
  async saveData() { this.unsent = true; await DB.set('kv', 'data', this.data); await DB.set('kv', 'unsent', true); this.soon(); }
  async blob(f) {
    let b = await DB.get('blobs', f.sha); if (b) return b;
    const one = async (sha) => { const r = await this.gh('/git/blobs/' + sha, { raw: true, repo: f.repo || this.settings.r }); if (!r.ok) throw new Error('This file could not be opened (' + r.status + ')'); return r.blob(); };
    if (!f.parts) b = await one(f.sha);
    else {                                                       // a large file: join its parts, and check that it is whole
      const all = []; for (const p of f.parts) all.push(await one(p)); b = new Blob(all);
      const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('');
      if (sum !== f.sha) throw new Error('This file did not arrive whole. Try again.');
    }
    if (b.size < 3e7) await DB.set('blobs', f.sha, b).catch(() => {}); return b;
  }
  async read(path) { const p = this.pending[path]; if (p && p.text !== undefined) return p.text; if (!this.shas[path]) throw new Error('Not found'); return (await this.blob(this.shas[path])).text(); }
  async notes(folder) {
    const list = this.files.filter((f) => !f.dir && f.path.startsWith(folder + '/3-notes/') && /\.md$/i.test(f.path)), out = {};
    await Promise.all(list.map(async (f) => { try { out[f.path] = await this.read(f.path); } catch (e) { this.missing = e.message; } })); return out;
  }
  async write(path, text) { const old = this.pending[path]; this.pending[path] = { text, base: old ? old.base : this.shas[path]?.sha }; await DB.set('kv', 'pending', this.pending); this.list(); this.soon(); }
  async upload(path, file) { let p = path; for (let i = 2; this.shas[p] || this.pending[p]; i++) p = path.replace(/(\.\w+)?$/, ' (' + i + ')$1'); this.pending[p] = { blob: file }; await DB.set('kv', 'pending', this.pending); this.list(); this.fire('files', [p]); this.soon(); return { path: p }; }
  async url(path) {
    const f = this.shas[path], sha = f?.sha; if (!sha) throw new Error('Not found'); if (this.urls.has(sha)) return this.urls.get(sha);
    const b = await this.blob(f), ext = path.split('.').pop().toLowerCase(), type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' }[ext] || 'application/octet-stream';
    const u = URL.createObjectURL(new Blob([b], { type })); this.urls.set(sha, u); return u;
  }
  // All note text is kept on the phone, so notes open without internet. Pictures are kept once seen, or with "Keep on this phone".
  async keepNotes() { for (const [p, f] of Object.entries(this.shas)) if (/\.md$/i.test(p)) try { await this.blob(f); } catch { return; } }
  async keep(folder, onStep) {
    const list = Object.entries(this.shas).filter(([p, f]) => p.startsWith(folder + '/3-notes/') && f.size < 2e7); let n = 0;
    const work = async () => { for (let x; (x = list.pop());) { await this.blob(x[1]); onStep(++n, n + list.length); } }; await Promise.all([1, 2, 3, 4].map(work));
  }
  async refresh() { await this.sync(); }
  backup() { return this.sync(); }
  get calendarOn() { return !!this.settings.c; }
  async calendar(body) {
    let j; try { const r = await fetch(this.settings.c, { method: 'POST', body: JSON.stringify({ ...body, key: this.settings.k }) }); j = await r.json(); } catch { throw Object.assign(new Error('offline'), { code: 503 }); }
    if (body.op === 'list' && j.events) await DB.set('kv', 'calendar', j); return j;
  }
  async calendarCache() { const c = await DB.get('kv', 'calendar'); if (c) return c; try { return JSON.parse(await this.read('_app/calendar-start.json')); } catch { return { events: [], calendars: [] }; } }
}
export const kv = DB;
