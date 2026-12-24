// Study: the laptop part. Only this computer can open it (127.0.0.1).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA_FILE, DEGREES, SUBFOLDERS, emptyData, mergeData, modeOf, modulesOf, sameData, stable } from './docs/lib.js';
import { Backup } from './git.js';
import { makeTools } from './tools.js';

const APP = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.CLASSES_ROOT || path.join(APP, '..', 'My Classes'));
// BA and BIT live in a second folder. Without it the app still works, only for classes.
const STUDY = process.env.STUDY_ROOT && fs.existsSync(process.env.STUDY_ROOT) ? path.resolve(process.env.STUDY_ROOT) : '';
const LOCAL = path.resolve(process.env.CLASSES_LOCAL || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'StudyApp'));
const PORT = Number(process.env.PORT || 4321);
const API = process.env.GITHUB_API || 'https://api.github.com';
const GITHUB = process.env.GITHUB_WEB || 'https://github.com';
fs.mkdirSync(LOCAL, { recursive: true });

/* ---------- small helpers ---------- */
const CONF = path.join(LOCAL, 'settings.json');
let conf = { owner: '', repo: 'my-classes-notes', repoBA: 'study-ba', repoBIT: 'study-bit', appRepo: 'study-app-phone', signName: '', token: '', calUrl: '', calKey: '', last: '' };
try { conf = { ...conf, ...JSON.parse(fs.readFileSync(CONF, 'utf8')) }; } catch {}
// The first start after My Classes: keep its GitHub and calendar connection. The old settings file is only read.
const BEFORE = process.env.OLD_LOCAL || (process.env.CLASSES_LOCAL ? '' : path.join(path.dirname(LOCAL), 'MyClassesApp'));
if (BEFORE && !fs.existsSync(CONF)) try { const o = JSON.parse(fs.readFileSync(path.join(BEFORE, 'settings.json'), 'utf8')); for (const k of ['owner', 'repo', 'appRepo', 'token', 'calUrl', 'calKey', 'phoneUrl']) if (o[k]) conf[k] = o[k]; saveConf(); } catch {}
if (!conf.calKey) { conf.calKey = crypto.randomBytes(24).toString('hex'); saveConf(); }
function saveConf() { fs.writeFileSync(CONF, JSON.stringify(conf, null, 1), { mode: 0o600 }); }

const under = (f, dir) => !!dir && (f === dir || f.startsWith(dir + path.sep));
const rel = (p) => path.relative(under(p, STUDY) ? STUDY : ROOT, p).split(path.sep).join('/');
function inside(p) {
  const s = String(p || '').replace(/\\/g, '/'), degree = modeOf(s) !== 'Classes';
  if (degree && !STUDY) throw fail(404, 'The Study folder was not found');
  const f = path.resolve(degree ? STUDY : ROOT, s);
  if (degree ? !DEGREES.some((d) => under(f, path.join(STUDY, d))) : !under(f, ROOT)) throw fail(400, 'Not in your class or study folders');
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
  if (STUDY) for (const d of DEGREES) { const p = path.join(STUDY, d); if (fs.existsSync(p)) { out.push({ path: d, dir: true }); walk(p); } }
  return out;
}
// GitHub does not keep empty folders, so the phone gets the list of modules from a small file.
async function listModules() {
  if (!STUDY) return; const files = tree();
  for (const d of DEGREES) {
    const f = path.join(STUDY, d, '_app', 'modules.json'), text = JSON.stringify(modulesOf(files, d).map((m) => m.folder), null, 1);
    if (fs.existsSync(path.join(STUDY, d)) && (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text)) await writeFile(f, text);
  }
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
const status = { ready: false, busy: false, message: '', progress: null, error: '', last: conf.last, waiting: null, big: [], missing: [] };
let backs = [], missing = [];
const REPOS = () => [['Classes', conf.repo, ROOT], ...(STUDY ? DEGREES.map((d) => [d, conf['repo' + d], path.join(STUDY, d)]) : [])].filter(([, repo, dir]) => repo && fs.existsSync(dir));
function makeBackup() {
  const ready = !!(conf.token && conf.owner && conf.repo);
  status.ready = ready;
  backs = !ready ? [] : REPOS().map(([name, repo, work]) => Object.assign(new Backup({ work, dir: path.join(LOCAL, name === 'Classes' ? 'notes.git' : name + '.git'), token: conf.token, remote: GITHUB + '/' + conf.owner + '/' + repo + '.git', onState: (m, progress = null) => tell({ message: name + ': ' + m, progress }) }), { name })); missing = [];
  checked = 0;
}
let checked = 0;
makeBackup();
function tell(x) { Object.assign(status, x); send('status', { status }); }
// None of the three may ever be public. Looked at when the app starts and once a day.
async function mustBePrivate() {
  if (Date.now() - checked < (missing.length ? 6e5 : 864e5)) return; const gone = [];
  for (const [name, repo] of REPOS()) { let r; try { r = await fetch(`${API}/repos/${conf.owner}/${repo}`, { headers: gh() }); } catch { return; } if (name !== 'Classes' && [403, 404].includes(r.status)) { gone.push(name); continue; } if (r.ok && !(await r.json()).private) throw new Error(repo + ' is public on GitHub. Make it private, then back up again.'); }
  checked = Date.now(); missing = gone;
}
let running = null;
function backup(reason) {
  if (!backs.length) return Promise.reject(fail(400, 'Connect GitHub in Settings first'));
  if (running) { again = true; return running; }
  tell({ busy: true, error: '', message: 'Backing up', progress: null });
  running = (async () => {
    await mustBePrivate();
    const now = backs.filter((b) => !missing.includes(b.name)), big = []; for (const b of now) big.push((await b.sync(reason)).big);      // notes and dates of all three first
    tell({ last: (conf.last = new Date().toISOString()) }); saveConf();
    for (let i = 0; i < now.length; i++) await now[i].syncBig(big[i]);            // then the large files, in parts
    tell({ busy: false, message: '', progress: null, last: conf.last, waiting: await waitingAll(), missing });
  })().catch((e) => {
    const offline = /could not resolve|unable to access|timed out|connection|network/i.test(e.message) && !/40[134]/.test(e.message);
    const denied = /40[134]|authentication|not found|denied/i.test(e.message);
    tell({ busy: false, message: '', progress: null, error: offline ? 'No internet. It will be sent when you are back online.' : denied ? 'GitHub did not accept the key or a repository name. Check Settings.' : e.message });
    throw e;
  }).finally(() => { running = null; if (again) { again = false; later(); } });
  return running;
}
async function waitingAll() { let n = 0; for (const b of backs.filter((x) => !missing.includes(x.name))) n += (await b.waiting()) || 0; return n; }
let again = false, timer = null;
function later(ms = Number(process.env.BACKUP_WAIT || 12000)) { if (!backs.length) return; clearTimeout(timer); timer = setTimeout(() => backup('Update').catch(() => {}), ms); }
async function count() { if (backs.length) try { const w = await waitingAll(); if (w !== status.waiting) tell({ waiting: w }); } catch {} }

let seen = null, pendingFiles = new Set();
function onFile(name) {
  if (!name) return;
  const n = String(name).split(path.sep).join('/');
  if (/(^|\/)(\.|~\$)/.test(n) || /\.tmp$/.test(n)) return;
  pendingFiles.add(n);
  clearTimeout(seen);
  seen = setTimeout(() => { const files = [...pendingFiles]; pendingFiles = new Set(); send('files', { files }); listModules().catch(() => {}); if (!running) count(); later(); }, 350);
}
try { fs.watch(ROOT, { recursive: true }, (_, f) => onFile(f)).on('error', () => {}); } catch (e) { console.error('Watching is off:', e.message); }
for (const d of STUDY ? DEGREES : []) try { fs.watch(path.join(STUDY, d), { recursive: true }, (_, f) => f && onFile(d + path.sep + f)).on('error', () => {}); } catch {}
listModules().catch((e) => console.error(e.message));
setInterval(() => backup('Update').catch(() => {}), Number(process.env.BACKUP_EVERY || 120000)).unref();   // also brings in phone changes
if (backs.length) later(3000);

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
const settings = () => ({ owner: conf.owner, repo: conf.repo, repoBA: conf.repoBA, repoBIT: conf.repoBIT, study: STUDY, signName: conf.signName, appRepo: conf.appRepo, hasToken: !!conf.token, calUrl: conf.calUrl, root: ROOT, autostart: globalThis.desktopApp ? globalThis.desktopApp.starts() : fs.existsSync(startupFile()), windows: process.platform === 'win32', phoneUrl: conf.phoneUrl || '' });
const startupFile = () => path.join(process.env.APPDATA || LOCAL, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Study.vbs');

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
  'POST /api/module': async (q, b) => {
    const { degree, year, semester, name } = JSON.parse(b), n = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '');
    if (!STUDY) throw fail(404, 'The Study folder was not found'); if (!DEGREES.includes(degree) || !(year >= 1 && year <= 6) || !(semester >= 1 && semester <= 12)) throw fail(400, 'Choose the year and the semester'); if (!n || /^([_.]|0-|other$)/i.test(n)) throw fail(400, 'Write the module name');
    const folder = `${degree}/Year ${Number(year)}/Semester ${Number(semester)}/${n}`; for (const s of SUBFOLDERS) fs.mkdirSync(inside(folder + '/' + s), { recursive: true });
    await listModules(); return { folder };
  },
  'POST /api/backup': async () => { clearTimeout(timer); try { await backup('Manual backup'); } catch (e) { throw fail(e.code > 99 ? e.code : 502, status.error || e.message); } return status; },
  'POST /api/settings': async (q, b) => {
    const s = JSON.parse(b), clean = (x) => String(x).trim();
    for (const k of ['owner', 'repo', 'repoBA', 'repoBIT', 'appRepo']) if (s[k] !== undefined) { if (!/^[\w.-]{0,100}$/.test(clean(s[k]))) throw fail(400, 'That name has characters GitHub does not use'); conf[k] = clean(s[k]); }
    if (s.token) conf.token = clean(s.token);
    if (s.calUrl !== undefined) { const u = clean(s.calUrl); if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) && !process.env.CAL_ANY) throw fail(400, 'The address should start with https://script.google.com/macros/s/ and end with /exec'); conf.calUrl = u; }
    if (s.signName !== undefined) conf.signName = clean(s.signName);
    if (s.token) {
      const stop = (m) => { conf.token = ''; saveConf(); makeBackup(); throw fail(400, m); };
      for (const [name, repo] of REPOS()) {
        let r; try { r = await fetch(`${API}/repos/${conf.owner}/${repo}`, { headers: gh() }); } catch { throw fail(503, 'No internet'); }
        if (!r.ok) stop(r.status === 401 ? 'GitHub says this key is not right. Copy it again.' : 'The key works, but it cannot see ' + conf.owner + '/' + repo + ' (' + name + '). Check the name, and that you picked it when making the key.');
        if (!(await r.json()).private) stop(repo + ' is public. It has your notes and class details, so make it private first.');
      }
    }
    saveConf(); makeBackup(); if (s.token) later(500);
    return settings();
  },
  // Looks at every connection and says in plain words what works. Nothing is changed anywhere.
  'POST /api/check': async () => {
    const list = [], add = (id, name, state, text) => list.push({ id, name, state, text });     // state: ok, no (not set up yet) or bad
    add('folders', 'Your folders', STUDY ? 'ok' : 'bad', STUDY ? 'Classes, BA and BIT were found' : 'The Study folder is not on your Desktop, so BA and BIT are empty');
    for (const [name, repo, open] of [['Classes', conf.repo], ['BA', conf.repoBA], ['BIT', conf.repoBIT], ['Phone app', conf.appRepo, true]]) {
      const title = open ? 'GitHub, phone app' : 'GitHub, ' + name + ' backup';
      if (!conf.token) { add('github', title, 'no', 'Not connected yet'); continue; }
      let r; try { r = await fetch(`${API}/repos/${conf.owner}/${repo}`, { headers: gh(), signal: AbortSignal.timeout(20000) }); } catch { add('github', title, 'bad', 'No internet, or GitHub did not answer'); continue; }
      const j = r.ok ? await r.json() : {};
      if (r.status === 401) add('github', title, 'bad', 'GitHub does not accept the key. It may have ended. Make a new one.');
      else if (!r.ok) add('github', title, 'no', 'The key cannot see “' + repo + '”. Make the repository, then a key that includes it.');
      else if (!open && !j.private) add('github', title, 'bad', '“' + repo + '” is public. Make it private on GitHub.');
      else if (j.permissions && !j.permissions.push) add('github', title, 'bad', 'The key can read “' + repo + '” but not save to it. Make a key with Contents: Read and write.');
      else add('github', title, 'ok', open ? 'Ready' : 'Private, and the key works');
    }
    let fresh = false;
    if (!conf.calUrl) add('calendar', 'Google Calendar', 'no', 'Not connected yet');
    else try {
      const now = new Date(), r = await calendar({ op: 'list', from: now.toISOString(), to: new Date(now.getTime() + 7 * 864e5).toISOString() });
      if (r.error) add('calendar', 'Google Calendar', 'bad', /Wrong key/.test(r.error) ? 'This script has a different key. Copy the script again from here and deploy it.' : /Services/.test(r.error) ? 'In the script, press + next to Services, add Google Calendar API, then deploy a new version.' : r.error);
      else add('calendar', 'Google Calendar', 'ok', 'Working. ' + r.events.length + (r.events.length === 1 ? ' event' : ' events') + ' in the next 7 days.');
      // An incomplete sign-up is refused by the new script and unknown to the old one, so nothing is saved.
      const t = await calendar({ op: 'signup' }); fresh = /not complete/.test(t.error || '');
      if (fresh) add('script', 'Deadlines and reminders', 'ok', 'The new script is answering');
      else if (/Unknown request/.test(t.error || '')) add('script', 'Deadlines and reminders', 'no', 'This address still runs the old script');
    } catch (e) { add('calendar', 'Google Calendar', 'bad', e.message === 'offline' ? 'No internet, or Google did not answer' : e.message); }
    if (!conf.signName) add('phone', 'Phone sign-in', 'no', !fresh ? 'Needs the new Google script first' : 'Choose a name and password');
    else add('phone', 'Phone sign-in', 'ok', 'Saved for ' + conf.signName + '. Try it on your phone.');
    if (!conf.phoneUrl) add('phone', 'Phone app', 'no', 'Not uploaded yet');
    else try {
      const r = await fetch(conf.phoneUrl + 'connect.json?' + Date.now(), { signal: AbortSignal.timeout(20000) }), j = r.ok ? await r.json().catch(() => ({})) : null;
      if (!j) add('phone', 'Phone app', 'no', 'The new version is not online yet. Upload it, then wait about two minutes.');
      else if (j.c !== conf.calUrl) add('phone', 'Phone app', 'no', 'The Google address has changed. Upload the phone app again.');
      else add('phone', 'Phone app', 'ok', 'Online at ' + conf.phoneUrl);
    } catch { add('phone', 'Phone app', 'bad', 'No internet, or the page did not answer'); }
    try {
      const v = Object.values(JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || LOCAL, 'obsidian', 'obsidian.json'), 'utf8')).vaults || {}).map((x) => path.resolve(x.path).toLowerCase()), has = (d) => v.some((x) => (d.toLowerCase() + path.sep).startsWith(x + path.sep));
      const miss = [!has(ROOT) && 'My Classes', STUDY && !has(STUDY) && 'Study'].filter(Boolean); add('obsidian', 'Obsidian', miss.length ? 'no' : 'ok', miss.length ? 'It does not know your ' + miss.join(' and ') + ' folder yet. Open a note there and press “Open in Obsidian” to add it.' : 'Your notes open in Obsidian');
    } catch { add('obsidian', 'Obsidian', 'no', 'Obsidian was not found on this laptop'); }
    if (tools) await tools.status(add);
    return { list, fresh, at: new Date().toISOString() };
  },
  'POST /api/disconnect': () => { conf.token = ''; saveConf(); makeBackup(); tell({}); return settings(); },
  'POST /api/calendar': async (q, b) => { const body = JSON.parse(b), r = await calendar(body); if (body.op === 'list' && r.events) fs.writeFileSync(CAL, JSON.stringify(r)); return r; },
  'GET /api/calendar': () => { for (const f of [CAL, path.join(ROOT, '_app', 'calendar-start.json')]) try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} return { events: [], calendars: [] }; },
  'GET /api/script': () => ({ code: fs.readFileSync(path.join(APP, 'docs', 'calendar-script.txt'), 'utf8').replace('PUT-YOUR-KEY-HERE', conf.calKey) }),
  'GET /api/pair': () => { if (!conf.token) throw fail(400, 'Connect GitHub first'); return { a: 'my-classes', o: conf.owner, r: conf.repo, ...(STUDY ? { ba: conf.repoBA, bit: conf.repoBIT } : {}), t: conf.token, c: conf.calUrl, k: conf.calUrl ? conf.calKey : '' }; },
  'POST /api/phone': async () => {
    if (!conf.token) throw fail(400, 'Connect GitHub first');
    fs.writeFileSync(path.join(APP, 'docs', 'connect.json'), JSON.stringify({ c: conf.calUrl }));   // only the address of her own script, never a key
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
    if (!known) return { known: false, root: under(f, STUDY) ? STUDY : ROOT };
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
// A change made by the app itself, for example a link from Moodle.
const change = (part) => locked(async () => { const now = readData(), t = Date.now(), add = emptyData(); for (const [table, recs] of Object.entries(part)) for (const [id, r] of Object.entries(recs)) add[table][id] = { ...(now[table][id] || {}), ...r, t }; await writeFile(DATA, stable(mergeData(now, add))); send('data'); });
const tools = STUDY ? makeTools({ LOCAL, PORT, conf, saveConf, inside, tree, writeFile, calendar, tell, send, readData, change, fail }) : null;
if (tools) Object.assign(routes, tools.routes);
const gh = () => ({ authorization: 'Bearer ' + conf.token, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'study-app' });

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
    if (p === '/oauth' && tools) {
      let title = 'Signed in', text = 'NotebookLM is connected. You can close this page and go back to Study.';
      try { const x = await tools.oauth(u.searchParams); if (x) { title = 'Signed in, but one more step'; text = x; } } catch (e) { title = 'That did not work'; text = e.message; }
      const safe = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'referrer-policy': 'no-referrer' }); return res.end('<!doctype html><title>Study</title><body style="font:18px system-ui;background:#111213;color:#e8eeeb;padding:60px;max-width:640px"><h1>' + safe(title) + '</h1><p>' + safe(text));
    }
    if (p.startsWith('/f/')) return file(req, res, inside(p.slice(3)), false);
    const f = path.resolve(APP, 'docs', '.' + (p === '/' ? '/index.html' : p));
    if (!f.startsWith(path.join(APP, 'docs') + path.sep)) throw fail(404, 'Not found');
    file(req, res, f, true);
  } catch (e) {
    const code = e.code > 99 && e.code < 600 ? e.code : 500; if (code === 500) console.error(e);
    if (!res.headersSent) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message, ...e.more })); } else res.destroy();
  }
});
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.log('Study is already running.'); process.exit(0); } throw e; });
server.listen(PORT, '127.0.0.1', () => { console.log('Study is running: http://localhost:' + PORT); count(); });
process.on('unhandledRejection', (e) => console.error(e));
