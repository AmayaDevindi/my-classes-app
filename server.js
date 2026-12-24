// My Classes: the laptop part. Only this computer can open it (127.0.0.1).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA_FILE, emptyData, mergeData, sameData, stable } from './docs/lib.js';
import { Backup } from './git.js';

const APP = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.CLASSES_ROOT || path.join(APP, '..', 'My Classes'));
const LOCAL = path.resolve(process.env.CLASSES_LOCAL || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'MyClassesApp'));
const PORT = Number(process.env.PORT || 4321);
const API = process.env.GITHUB_API || 'https://api.github.com';
const GITHUB = process.env.GITHUB_WEB || 'https://github.com';
fs.mkdirSync(LOCAL, { recursive: true });

/* ---------- small helpers ---------- */
const CONF = path.join(LOCAL, 'settings.json');
let conf = { owner: '', repo: 'my-classes-notes', appRepo: 'my-classes-app', token: '', calUrl: '', calKey: '', last: '' };
try { conf = { ...conf, ...JSON.parse(fs.readFileSync(CONF, 'utf8')) }; } catch {}
if (!conf.calKey) { conf.calKey = crypto.randomBytes(24).toString('hex'); saveConf(); }
function saveConf() { fs.writeFileSync(CONF, JSON.stringify(conf, null, 1), { mode: 0o600 }); }

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
function inside(p) {
  const f = path.resolve(ROOT, String(p || '').replace(/\\/g, '/'));
  if (f !== ROOT && !f.startsWith(ROOT + path.sep)) throw fail(400, 'Not in the My Classes folder');
  if (rel(f).split('/').includes('.git')) throw fail(400, 'Not allowed');
  return f;
}
const fail = (code, msg, more) => Object.assign(new Error(msg), { code, more });
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function writeFile(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  for (let i = 0; ; i++) {                                     // OneDrive can hold a file for a moment
    try { fs.writeFileSync(tmp, body); fs.renameSync(tmp, file); return; }
    catch (e) { if (i >= 8) { try { fs.unlinkSync(tmp); } catch {} throw e; } await sleep(120 * (i + 1)); }
  }
}
function tree() {
  const out = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    if (/^(\.|~\$|desktop\.ini$|Thumbs\.db$)/i.test(f.name) || f.name.endsWith('.tmp')) continue;
    const p = path.join(d, f.name);
    if (f.isDirectory()) { out.push({ path: rel(p), dir: true }); walk(p); }
    else if (f.isFile()) { let s; try { s = fs.statSync(p); } catch { continue; } out.push({ path: rel(p), size: s.size, m: Math.round(s.mtimeMs) }); }
  } };
  walk(ROOT);
  return out;
}

/* ---------- data (students, classes, payments, tasks) ---------- */
const DATA = path.join(ROOT, DATA_FILE);
function readData() { try { return mergeData(emptyData(), JSON.parse(fs.readFileSync(DATA, 'utf8'))); } catch (e) { if (e.code === 'ENOENT') return emptyData(); throw fail(500, 'The data file could not be read: ' + e.message); } }
let writing = Promise.resolve();
const locked = (fn) => (writing = writing.catch(() => {}).then(fn));

/* ---------- live updates to open windows ---------- */
const listeners = new Set();
const send = (type, body = {}) => { for (const r of listeners) r.write('data: ' + JSON.stringify({ type, ...body }) + '\n\n'); };

/* ---------- backup ---------- */
const status = { ready: false, busy: false, message: '', progress: null, error: '', last: conf.last, waiting: null, big: [] };
let notes;
function makeBackup() {
  const ready = !!(conf.token && conf.owner && conf.repo);
  status.ready = ready;
  notes = ready ? new Backup({ work: ROOT, dir: path.join(LOCAL, 'notes.git'), token: conf.token, remote: GITHUB + '/' + conf.owner + '/' + conf.repo + '.git', onState: (m, progress = null) => tell({ message: m, progress }) }) : null;
}
makeBackup();
function tell(x) { Object.assign(status, x); send('status', { status }); }
let running = null;
function backup(reason) {
  if (!notes) return Promise.reject(fail(400, 'Connect GitHub in Settings first'));
  if (running) { again = true; return running; }
  tell({ busy: true, error: '', message: 'Backing up', progress: null });
  running = notes.sync(reason).then(async ({ big }) => {
    conf.last = new Date().toISOString(); saveConf();
    tell({ busy: false, message: '', last: conf.last, big, waiting: await notes.waiting() });
  }).catch((e) => {
    const offline = /could not resolve|unable to access|timed out|connection|network/i.test(e.message) && !/40[134]/.test(e.message);
    const denied = /40[134]|authentication|not found|denied/i.test(e.message);
    tell({ busy: false, message: '', error: offline ? 'No internet. It will be sent when you are back online.' : denied ? 'GitHub did not accept the key or the repository name. Check Settings.' : e.message });
    throw e;
  }).finally(() => { running = null; if (again) { again = false; later(); } });
  return running;
}
let again = false, timer = null;
function later(ms = Number(process.env.BACKUP_WAIT || 12000)) { if (!notes) return; clearTimeout(timer); timer = setTimeout(() => backup('Update').catch(() => {}), ms); }
async function count() { if (notes) try { const w = await notes.waiting(); if (w !== status.waiting) tell({ waiting: w }); } catch {} }

let seen = null, pendingFiles = new Set();
function onFile(name) {
  if (!name) return;
  const n = String(name).split(path.sep).join('/');
  if (/(^|\/)(\.|~\$)/.test(n) || /\.tmp$/.test(n)) return;
  pendingFiles.add(n);
  clearTimeout(seen);
  seen = setTimeout(() => { const files = [...pendingFiles]; pendingFiles = new Set(); send('files', { files }); if (!running) count(); later(); }, 350);
}
try { fs.watch(ROOT, { recursive: true }, (_, f) => onFile(f)).on('error', () => {}); } catch (e) { console.error('Watching is off:', e.message); }
setInterval(() => backup('Update').catch(() => {}), Number(process.env.BACKUP_EVERY || 120000)).unref();   // also brings in phone changes
if (notes) later(3000);

/* ---------- calendar ---------- */
const CAL = path.join(LOCAL, 'calendar.json');
async function calendar(body) {
  if (!conf.calUrl) throw fail(400, 'Google Calendar is not connected');
  let r, t;
  try { r = await fetch(conf.calUrl, { method: 'POST', body: JSON.stringify({ ...body, key: conf.calKey }), headers: { 'content-type': 'text/plain' }, redirect: 'follow', signal: AbortSignal.timeout(30000) }); t = await r.text(); }
  catch { throw fail(503, 'offline'); }
  try { return JSON.parse(t); } catch { throw fail(502, 'Google did not answer as expected. Check that the script is deployed with access set to Anyone.'); }
}

/* ---------- requests ---------- */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', wasm: 'application/wasm', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', pdf: 'application/pdf', mp4: 'video/mp4', mp3: 'audio/mpeg' };
const OPENABLE = /\.(pdf|docx?|pptx?|xlsx?|csv|txt|md|png|jpe?g|webp|gif|mp4|mp3|zip)$/i;
const read = (req, max = 2e6) => new Promise((res, rej) => { const a = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > max) { rej(fail(413, 'Too big')); req.destroy(); } else a.push(d); }); req.on('end', () => res(Buffer.concat(a))); req.on('error', rej); });
function file(req, res, f, own) {
  let s; try { s = fs.statSync(f); } catch { throw fail(404, 'Not found'); }
  if (!s.isFile()) throw fail(404, 'Not found');
  const ext = path.extname(f).slice(1).toLowerCase();
  const h = { 'content-type': TYPES[ext] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', etag: '"' + s.size + '-' + Math.round(s.mtimeMs) + '"', 'x-content-type-options': 'nosniff' };
  if (!own && /^(svg|html?)$/.test(ext)) h['content-security-policy'] = 'sandbox';
  if (own && ext === 'html') h['content-security-policy'] = "frame-ancestors 'self'";
  if (req.headers['if-none-match'] === h.etag) { res.writeHead(304, h); return res.end(); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    const a = m[1] ? Number(m[1]) : Math.max(0, s.size - Number(m[2])), b = m[1] && m[2] ? Math.min(Number(m[2]), s.size - 1) : s.size - 1;
    if (a > b) { res.writeHead(416, { 'content-range': 'bytes */' + s.size }); return res.end(); }
    res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${s.size}`, 'content-length': b - a + 1 });
    return fs.createReadStream(f, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...h, 'content-length': s.size });
  fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
}
const settings = () => ({ owner: conf.owner, repo: conf.repo, appRepo: conf.appRepo, hasToken: !!conf.token, calUrl: conf.calUrl, root: ROOT, autostart: globalThis.desktopApp ? globalThis.desktopApp.starts() : fs.existsSync(startupFile()), windows: process.platform === 'win32', phoneUrl: conf.phoneUrl || '' });
const startupFile = () => path.join(process.env.APPDATA || LOCAL, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'My Classes.vbs');

const routes = {
  'GET /api/boot': () => ({ data: readData(), tree: tree(), status, settings: settings() }),
  'GET /api/tree': () => tree(),
  'GET /api/data': () => readData(),
  'POST /api/data': (q, b) => locked(async () => {
    const now = readData(), doc = mergeData(now, JSON.parse(b));
    if (!sameData(now, doc)) { await writeFile(DATA, stable(doc)); send('data'); }
    return doc;
  }),
  'GET /api/text': (q) => { const f = inside(q.get('path')); if (!fs.existsSync(f)) throw fail(404, 'Not found'); const text = fs.readFileSync(f, 'utf8'); return { text, v: hash(text) }; },
  'GET /api/notes': (q) => { const dir = q.get('folder') + '/3-notes/'; return Object.fromEntries(tree().filter((f) => f.path.startsWith(dir) && /\.md$/i.test(f.path)).map((f) => [f.path, fs.readFileSync(inside(f.path), 'utf8')])); },
  'POST /api/text': (q, b) => locked(async () => {
    const { path: p, text, was } = JSON.parse(b), f = inside(p);
    if (!/\.md$/i.test(f) && !/^_app\/marks\/.+\.json$/.test(rel(f))) throw fail(400, 'Only notes can be edited here');
    const now = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    if (now !== null && was !== undefined && now !== was) throw fail(409, 'This note was changed in Obsidian', { text: now });
    if (now !== text) await writeFile(f, text);
    return { ok: true };
  }),
  'POST /api/upload': async (q, b) => {
    let f = inside(q.get('path')); const e = path.extname(f), base = f.slice(0, f.length - e.length);
    for (let i = 2; fs.existsSync(f); i++) f = base + ' (' + i + ')' + e;
    await writeFile(f, b); return { path: rel(f) };
  },
  'POST /api/backup': async () => { clearTimeout(timer); try { await backup('Manual backup'); } catch (e) { throw fail(e.code > 99 ? e.code : 502, status.error || e.message); } return status; },
  'POST /api/settings': async (q, b) => {
    const s = JSON.parse(b), clean = (x) => String(x).trim();
    for (const k of ['owner', 'repo', 'appRepo']) if (s[k] !== undefined) { if (!/^[\w.-]{0,100}$/.test(clean(s[k]))) throw fail(400, 'That name has characters GitHub does not use'); conf[k] = clean(s[k]); }
    if (s.token) conf.token = clean(s.token);
    if (s.calUrl !== undefined) { const u = clean(s.calUrl); if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) && !process.env.CAL_ANY) throw fail(400, 'The address should start with https://script.google.com/macros/s/ and end with /exec'); conf.calUrl = u; }
    if (s.token) {
      let r; try { r = await fetch(`${API}/repos/${conf.owner}/${conf.repo}`, { headers: gh() }); } catch { throw fail(503, 'No internet'); }
      if (!r.ok) { conf.token = ''; saveConf(); makeBackup(); throw fail(400, r.status === 401 ? 'GitHub says this key is not right. Copy it again.' : 'The key works, but it cannot see ' + conf.owner + '/' + conf.repo + '. Check the repository name, and that you picked it when making the key.'); }
      const j = await r.json();
      if (!j.private) { conf.token = ''; saveConf(); makeBackup(); throw fail(400, conf.repo + ' is public. It has student names and fees, so make it private first.'); }
    }
    saveConf(); makeBackup(); if (s.token) later(500);
    return settings();
  },
  'POST /api/disconnect': () => { conf.token = ''; saveConf(); makeBackup(); tell({}); return settings(); },
  'POST /api/calendar': async (q, b) => { const body = JSON.parse(b), r = await calendar(body); if (body.op === 'list' && r.events) fs.writeFileSync(CAL, JSON.stringify(r)); return r; },
  'GET /api/calendar': () => { for (const f of [CAL, path.join(ROOT, '_app', 'calendar-start.json')]) try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} return { events: [], calendars: [] }; },
  'GET /api/script': () => ({ code: fs.readFileSync(path.join(APP, 'docs', 'calendar-script.txt'), 'utf8').replace('PUT-YOUR-KEY-HERE', conf.calKey) }),
  'GET /api/pair': () => { if (!conf.token) throw fail(400, 'Connect GitHub first'); return { a: 'my-classes', o: conf.owner, r: conf.repo, t: conf.token, c: conf.calUrl, k: conf.calUrl ? conf.calKey : '' }; },
  'POST /api/phone': async () => {
    if (!conf.token) throw fail(400, 'Connect GitHub first');
    const b = new Backup({ work: APP, dir: path.join(LOCAL, 'app.git'), token: conf.token, remote: `${GITHUB}/${conf.owner}/${conf.appRepo}.git`, only: true });
    try { await b.sync('Phone app'); } catch (e) { throw fail(502, 'The phone app could not be uploaded to ' + conf.appRepo + '. Check that the repository exists and that the key includes it. (' + e.message + ')'); }
    let pages = false;
    try { const r = await fetch(`${API}/repos/${conf.owner}/${conf.appRepo}/pages`, { method: 'POST', headers: gh(), body: JSON.stringify({ source: { branch: 'main', path: '/docs' } }) }); pages = r.status === 201 || r.status === 409; } catch {}
    conf.phoneUrl = `https://${conf.owner.toLowerCase()}.github.io/${conf.appRepo}/`; saveConf();
    return { url: conf.phoneUrl, pages, pagesSettings: `https://github.com/${conf.owner}/${conf.appRepo}/settings/pages` };
  },
  'POST /api/open': (q, b) => {
    const f = inside(JSON.parse(b).path);
    if (!fs.existsSync(f)) throw fail(404, 'Not found');
    if (process.platform !== 'win32') return { ok: false };
    if (fs.statSync(f).isFile() && !OPENABLE.test(f)) throw fail(400, 'This kind of file cannot be opened from here');
    spawn('explorer.exe', [f], { detached: true, stdio: 'ignore' }).unref(); return { ok: true };
  },
  // Obsidian only opens files that are inside one of its vaults, so look in its own list first.
  'POST /api/obsidian': (q, b) => {
    const f = inside(JSON.parse(b).path); if (!fs.existsSync(f)) throw fail(404, 'This note was moved or renamed. Press Refresh.');
    let vaults = null; try { vaults = Object.values(JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || LOCAL, 'obsidian', 'obsidian.json'), 'utf8')).vaults || {}).map((v) => v.path); } catch {}
    const low = (p) => path.resolve(p).toLowerCase(), known = !vaults || vaults.some((v) => v && low(f).startsWith(low(v) + path.sep));
    if (!known) return { known: false, root: ROOT };
    const url = 'obsidian://open?path=' + encodeURIComponent(f); if (globalThis.desktopApp?.open) { globalThis.desktopApp.open(url); return { known: true }; } return { known: true, url };
  },
  'POST /api/autostart': (q, b) => {
    if (globalThis.desktopApp) { globalThis.desktopApp.setStart(!!JSON.parse(b).on); return settings(); }
    const f = startupFile();
    if (JSON.parse(b).on) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'CreateObject("WScript.Shell").Run """' + process.execPath + '"" ""' + path.join(APP, 'server.js') + '""", 0, False\r\n', 'utf16le'); const t = fs.readFileSync(f); fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), t])); }
    else if (fs.existsSync(f)) fs.unlinkSync(f);
    return settings();
  },
};
const gh = () => ({ authorization: 'Bearer ' + conf.token, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'my-classes-app' });

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || '');
    if (host !== 'localhost:' + PORT && host !== '127.0.0.1:' + PORT) throw fail(403, 'This app only opens on this laptop');
    const u = new URL(req.url, 'http://localhost'), p = decodeURIComponent(u.pathname);
    if (p.startsWith('/api/')) {
      // Other websites open in the browser must not be able to use the app.
      const from = req.headers.origin; if (from && from !== 'http://' + host) throw fail(403, 'Not allowed');
      if (req.headers['sec-fetch-site'] && !/^(same-origin|none)$/.test(req.headers['sec-fetch-site'])) throw fail(403, 'Not allowed');
      if (p === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write('retry: 2000\n\n'); listeners.add(res); req.on('close', () => listeners.delete(res)); return; }
      if (req.method !== 'GET' && req.headers['x-app'] !== '1') throw fail(403, 'Not allowed');
      const go = routes[req.method + ' ' + p]; if (!go) throw fail(404, 'Not found');
      const body = req.method === 'POST' ? await read(req, p === '/api/upload' ? 4e8 : 2e7) : null;
      const out = await go(u.searchParams, body && p !== '/api/upload' ? body.toString() || '{}' : body);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(out));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'Not allowed');
    if (p.startsWith('/f/')) return file(req, res, inside(p.slice(3)), false);
    const f = path.resolve(APP, 'docs', '.' + (p === '/' ? '/index.html' : p));
    if (!f.startsWith(path.join(APP, 'docs') + path.sep)) throw fail(404, 'Not found');
    file(req, res, f, true);
  } catch (e) {
    const code = e.code > 99 && e.code < 600 ? e.code : 500; if (code === 500) console.error(e);
    if (!res.headersSent) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message, ...e.more })); } else res.destroy();
  }
});
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.log('My Classes is already running.'); process.exit(0); } throw e; });
server.listen(PORT, '127.0.0.1', () => { console.log('My Classes is running: http://localhost:' + PORT); count(); });
process.on('unhandledRejection', (e) => console.error(e));
