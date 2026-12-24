// Backs up the "My Classes" folder to a private GitHub repository.
// The git data lives outside OneDrive, so OneDrive never touches it.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DATA_FILE, mergeData, stable, emptyData, mergeMarks } from './docs/lib.js';

const EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const TOO_BIG = 95 * 1024 * 1024;
const BATCH = 8 * 1024 * 1024;

export function findGit() {
  const list = ['git'];
  if (process.platform === 'win32') {
    for (const p of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) if (p) list.push(path.join(p, 'Git', 'cmd', 'git.exe'));
    const gd = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'GitHubDesktop');
    if (gd && fs.existsSync(gd)) for (const v of fs.readdirSync(gd).filter((x) => x.startsWith('app-')).sort().reverse()) list.push(path.join(gd, v, 'resources', 'app', 'git', 'cmd', 'git.exe'));
  }
  return list;
}

export class Backup {
  constructor({ work, dir, remote, token, branch = 'main', onState = () => {}, only }) {
    Object.assign(this, { work, dir, remote, token, branch, onState, only });
    this.queue = Promise.resolve();
  }
  async exe() {
    if (this.bin) return this.bin;
    for (const g of findGit()) if (await new Promise((r) => execFile(g, ['--version'], { windowsHide: true }, (e) => r(!e)))) return (this.bin = g);
    throw new Error('Git was not found. Install GitHub Desktop or Git for Windows, then try again.');
  }
  env(auth) {
    const conf = [['core.quotepath', 'false'], ['core.autocrlf', 'false'], ['core.longpaths', 'true'], ['core.fsmonitor', 'false'], ['http.version', 'HTTP/1.1'], ['http.postBuffer', '157286400'], ['credential.helper', ''], ['gc.auto', '0']];
    if (auth && this.token) conf.push(['http.extraHeader', 'Authorization: Basic ' + Buffer.from('x-access-token:' + this.token).toString('base64')]);
    const e = { ...process.env, GIT_DIR: this.dir, GIT_WORK_TREE: this.work, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C', GIT_CONFIG_COUNT: String(conf.length) };
    conf.forEach(([k, v], i) => { e['GIT_CONFIG_KEY_' + i] = k; e['GIT_CONFIG_VALUE_' + i] = v; });
    return e;
  }
  async git(args, { input, auth, ok, onLine, env } = {}) {
    const bin = await this.exe();
    return new Promise((res, rej) => {
      const c = spawn(bin, args, { cwd: this.work, env: { ...this.env(auth), ...env }, windowsHide: true });
      const out = [], err = [];
      c.stdout.on('data', (d) => out.push(d)); c.stderr.on('data', (d) => { err.push(d); onLine?.(String(d)); });
      c.on('error', rej);
      c.on('close', (code) => {
        const o = Buffer.concat(out).toString(), e = Buffer.concat(err).toString();
        if (code === 0) res(o); else if (ok) res(null); else rej(new Error(e.split(/[\r\n]+/).filter((l) => l.trim() && !/(objects|deltas): |^(Delta|Total)/.test(l)).slice(-3).join(' ') || 'git ' + args[0] + ' failed'));
      });
      if (input !== undefined) c.stdin.end(input); else c.stdin.end();
    });
  }
  async setup() {
    if (!fs.existsSync(path.join(this.dir, 'HEAD'))) {
      fs.mkdirSync(this.dir, { recursive: true });
      await this.git(['init', '-q']);
      await this.git(['symbolic-ref', 'HEAD', 'refs/heads/' + this.branch]);
      await this.git(['config', 'user.name', os.userInfo().username || 'My Classes']);
      await this.git(['config', 'user.email', 'my-classes@localhost']);
    }
    await this.git(['remote', 'remove', 'origin'], { ok: true });
    if (this.remote) await this.git(['remote', 'add', 'origin', this.remote]);
  }
  bigFiles() {
    const big = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== '.git') walk(p); } else if (f.isFile()) { try { if (fs.statSync(p).size > TOO_BIG) big.push(path.relative(this.work, p).split(path.sep).join('/')); } catch {} } } };
    walk(this.work);
    return big;
  }
  exclude(big) {
    const base = ['.obsidian/workspace*', '~$*', '*.tmp', 'desktop.ini', 'Thumbs.db', '.DS_Store', '.git/', 'node_modules/'];
    fs.mkdirSync(path.join(this.dir, 'info'), { recursive: true });
    fs.writeFileSync(path.join(this.dir, 'info', 'exclude'), [...base, ...big.map((p) => '/' + p.replace(/([[\]*?\\ ])/g, '\\$1'))].join('\n') + '\n');
  }
  async changed() {
    const o = await this.git(['status', '--porcelain=v1', '-z', '-uall', '--no-renames']);
    return o.split('\0').filter(Boolean).map((l) => l.slice(3));
  }
  async hasRef(r) { return !!(await this.git(['rev-parse', '-q', '--verify', r], { ok: true })); }
  async unpushed() {
    if (!(await this.hasRef('HEAD'))) return 0;
    const range = (await this.hasRef('refs/remotes/origin/' + this.branch)) ? ['origin/' + this.branch + '..HEAD'] : ['HEAD'];
    return Number((await this.git(['rev-list', '--count', ...range])).trim());
  }
  async waiting() {
    if (!fs.existsSync(path.join(this.dir, 'HEAD'))) return null;
    const n = (await this.changed()).length;
    return n || ((await this.unpushed()) ? 1 : 0);
  }
  async commit(files, msg) {
    await this.git(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: files.map((f) => ':(literal)' + f).join('\0') });
    if ((await this.git(['diff', '--cached', '--quiet'], { ok: true })) === null) await this.git(['commit', '-q', '-m', msg]);
  }
  sync(reason) { return (this.queue = this.queue.catch(() => {}).then(() => this.run(reason))); }

  // Files that GitHub gave up on because the internet was too slow. Tried again only when the file changes.
  slowFile() { return path.join(this.dir, 'too-slow.json'); }
  slow() { try { return JSON.parse(fs.readFileSync(this.slowFile(), 'utf8')); } catch { return {}; } }
  // Undo saved parts that never reached GitHub, so they can be sent again in smaller parts. Files are not touched.
  async rewind() {
    if (!this.remote || !(await this.unpushed())) return;
    const up = 'refs/remotes/origin/' + this.branch;
    if (!(await this.hasRef(up))) { await this.git(['update-ref', '-d', 'refs/heads/' + this.branch]); await this.git(['read-tree', '--empty']); }
    else if ((await this.git(['merge-base', '--is-ancestor', up, 'HEAD'], { ok: true })) !== null) await this.git(['reset', '-q', '--mixed', up]);
  }
  async run(reason = 'Update') {
    await this.setup();
    await this.fetch();
    await this.rewind();
    const size = (f) => { try { return fs.statSync(path.join(this.work, f)).size; } catch { return 0; } };
    const slow = this.slow(), late = Object.keys(slow).filter((f) => size(f) === slow[f]);
    const big = this.only ? [] : [...this.bigFiles(), ...late];
    this.exclude(big);
    // A file that has grown too big leaves the normal backup and is sent in parts instead.
    if (big.length && (await this.hasRef('HEAD'))) {
      const tracked = (await this.git(['ls-files', '-z', '--', ...big.map((f) => ':(literal)' + f)])).split('\0').filter(Boolean);
      if (tracked.length) { await this.git(['rm', '-q', '--cached', '--', ...tracked.map((f) => ':(literal)' + f)]); await this.git(['commit', '-q', '-m', 'Large files are kept in parts']); }
    }
    const files = await this.changed();
    // Small files (notes, fees) go first, so the important things are safe early.
    files.sort((a, b) => size(a) - size(b));
    const groups = []; let g = [], n = 0;
    for (const f of files) { const s = size(f); if (g.length && n + s > BATCH) { groups.push(g); g = []; n = 0; } g.push(f); n += s; }
    if (g.length) groups.push(g);
    const stamp = new Date().toLocaleString('en-GB');
    const sizes = groups.map((x) => x.reduce((a, f) => a + size(f) + 1, 0)), all = sizes.reduce((a, b) => a + b, 0); let sent = 0, shown = -1;
    for (let i = 0; i < groups.length; i++) {
      this.sent = (part) => { const p = Math.min(99, Math.floor(((sent + sizes[i] * part) / all) * 100)); if (p > shown) this.onState('Backing up', (shown = p)); };
      if (groups.length > 1) this.sent(0); else this.sent = null;   // a small everyday change needs no bar
      await this.commit(groups[i], reason + ', ' + stamp);
      if (i === 0) await this.integrate();
      try { await this.push(); }
      catch (e) {
        const one = groups[i].length === 1 && groups[i][0];
        if (!one || size(one) < BATCH || !SLOW.test(e.message)) throw e;
        slow[one] = size(one); fs.writeFileSync(this.slowFile(), JSON.stringify(slow)); big.push(one); this.exclude(big);
        await this.fetch(); await this.rewind();
      }
      sent += sizes[i];
    }
    this.sent = null;
    if (!groups.length) await this.integrate();
    await this.push();
    return { big };
  }
  /* ----- large files: cut into parts on their own branch, so no parts are ever left in her folders ----- */
  // list.json on that branch says which parts make which file: { path: { id, size, parts: [sha, ...] } }. id is the hash of the whole file.
  knownFile() { return path.join(this.dir, 'big-files.json'); }
  known() { try { return JSON.parse(fs.readFileSync(this.knownFile(), 'utf8')); } catch { return {}; } }
  async blob(name) { const bin = await this.exe(); return new Promise((res, rej) => execFile(bin, ['cat-file', 'blob', name], { env: this.env(), cwd: this.work, encoding: 'buffer', maxBuffer: 2e8, windowsHide: true }, (e, o) => (e ? rej(e) : res(o)))); }
  syncBig(big) { return (this.queue = this.queue.catch(() => {}).then(() => this.runBig(big))); }
  async runBig(big = []) {
    if (!this.remote) return;
    await this.setup(); await this.fetch();
    const known = this.known(), remember = () => fs.writeFileSync(this.knownFile(), JSON.stringify(known)), at = (f) => path.join(this.work, f);
    let online = (await this.hasRef(BIGUP)) ? JSON.parse((await this.blob(BIGUP + ':list.json').catch(() => '{}')).toString()) : {};
    for (const f of big) {
      const s = fs.statSync(at(f), { throwIfNoEntry: false }); if (!s) continue;
      const k = known[f], m = Math.round(s.mtimeMs);
      if (k && k.size === s.size && k.m === m && online[f]?.id === k.id) continue;
      const id = await hashFile(at(f));
      if (online[f]?.id !== id) online = await this.sendParts(f, id, s.size, online);
      known[f] = { size: s.size, m, id }; remember();
    }
    const gone = [];
    for (const [f, x] of Object.entries(online)) {
      if (big.includes(f)) continue;
      if (fs.existsSync(at(f)) || known[f]) { gone.push(f); continue; }             // small again, or she deleted it here
      if (!safe(f)) continue;
      await this.restore(f, x); const s = fs.statSync(at(f)); known[f] = { size: s.size, m: Math.round(s.mtimeMs), id: x.id }; remember();
    }
    if (gone.length) { for (const f of gone) { delete online[f]; delete known[f]; } await this.pushParts(online, [], 'Update the list'); remember(); }
  }
  async sendParts(f, id, size, online) {
    const have = new Map((await this.hasRef(BIGUP)) ? (await this.git(['ls-tree', '-r', '-z', BIGUP])).split('\0').filter(Boolean).map((l) => [l.split('\t')[1], l.split(/[ \t]/)[2]]) : []);
    const fd = fs.openSync(path.join(this.work, f), 'r'), parts = [], count = Math.ceil(size / PART); let shown = -1;
    try {
      for (let i = 0; i < count; i++) {
        const buf = Buffer.alloc(Math.min(PART, size - i * PART)); fs.readSync(fd, buf, 0, buf.length, i * PART);
        const sha = (await this.git(['hash-object', '-w', '--stdin'], { input: buf })).trim(), name = id + '/' + String(i + 1).padStart(4, '0'); parts.push(sha);
        if (have.get(name) !== sha) await this.pushParts(online, [[name, sha]], path.basename(f) + ', part ' + (i + 1) + ' of ' + count);   // after a stop, only the missing parts are sent
        const p = Math.floor(((i + 1) / count) * 99); if (p > shown) this.onState('Sending ' + path.basename(f) + ' in parts', (shown = p));
      }
    } finally { fs.closeSync(fd); }
    const next = { ...online, [f]: { id, size, parts } };
    // Join the parts again and compare with the file before it counts as backed up.
    const x = crypto.createHash('sha256'); for (const p of parts) x.update(await this.blob(p));
    if (x.digest('hex') !== id) throw new Error(path.basename(f) + ' changed while it was being sent. It will be sent again.');
    await this.pushParts(next, [], path.basename(f) + ' is complete');
    const there = new Set((await this.git(['ls-tree', '-r', BIGUP])).split('\n').map((l) => l.split(/[ \t]/)[2]));
    if (!parts.every((p) => there.has(p))) throw new Error(path.basename(f) + ' did not arrive complete. It will be sent again.');
    return next;
  }
  // One small commit on the big-files branch. The normal files and their history are not touched.
  async pushParts(list, add, msg) {
    const env = { GIT_INDEX_FILE: path.join(this.dir, 'big-index') }, g = (a, o) => this.git(a, { ...o, env }), has = await this.hasRef(BIGUP), keep = new Set(Object.values(list).map((x) => x.id));
    await g(['read-tree', ...(has ? [BIGUP] : ['--empty'])]);
    if (!add.length) {                                                                // the file is complete: drop parts that no file needs
      const old = (await g(['ls-files', '-z'])).split('\0').filter((n) => n && n !== 'list.json' && !keep.has(n.split('/')[0]));
      if (old.length) await g(['update-index', '--force-remove', '-z', '--stdin'], { input: old.join('\0') });
      add = [['list.json', (await g(['hash-object', '-w', '--stdin'], { input: JSON.stringify(list, null, 1) })).trim()]];
    }
    for (const [name, sha] of add) await g(['update-index', '--add', '--cacheinfo', '100644,' + sha + ',' + name]);
    const tree = (await g(['write-tree'])).trim(), c = (await g(['commit-tree', tree, ...(has ? ['-p', BIGUP] : []), '-m', msg])).trim();
    for (let i = 0; ; i++) {
      try { await this.git(['push', '-q', 'origin', c + ':refs/heads/' + BIG], { auth: true }); break; }
      catch (e) { if (i >= 2 || !SLOW.test(e.message)) throw e; await new Promise((r) => setTimeout(r, this.pause ?? 3000)); }
    }
    await this.fetch();
  }
  async restore(f, x) {
    const to = path.join(this.work, f), tmp = path.join(this.dir, 'joining.tmp'), hash = crypto.createHash('sha256'), fd = fs.openSync(tmp, 'w');
    try { for (const p of x.parts) { const b = await this.blob(p); hash.update(b); fs.writeSync(fd, b); } } finally { fs.closeSync(fd); }
    if (hash.digest('hex') !== x.id) { fs.unlinkSync(tmp); throw new Error(path.basename(f) + ' could not be put back together. It was not restored.'); }
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(tmp, to); fs.unlinkSync(tmp);
  }
  async fetch() { if (this.remote) await this.git(['fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*'], { auth: true }); }
  async push() {
    if (!this.remote || !(await this.unpushed())) return;
    for (let i = 0; ; i++) {
      try { await this.git(['push', '--progress', 'origin', 'HEAD:refs/heads/' + this.branch], { auth: true, onLine: (t) => { const m = [...t.matchAll(/Writing objects:\s+(\d+)%/g)].pop(); if (m) this.sent?.(m[1] / 100); } }); break; }
      catch (e) {
        if (i >= 2) throw e;
        if (SLOW.test(e.message)) { await new Promise((r) => setTimeout(r, this.pause ?? 3000)); await this.fetch(); if (!(await this.unpushed())) return; continue; }
        if (!/rejected|fetch first|non-fast-forward/i.test(e.message)) throw e; await this.fetch(); await this.integrate();
      }
    }
    await this.fetch();
  }
  // Brings in changes made on the phone.
  async integrate() {
    const up = 'refs/remotes/origin/' + this.branch;
    if (!(await this.hasRef(up))) return;
    if (!(await this.hasRef('HEAD'))) { await this.git(['commit', '-q', '--allow-empty', '-m', 'Start']); }
    const behind = Number((await this.git(['rev-list', '--count', 'HEAD..' + up])).trim());
    if (!behind) return;
    const base = ((await this.git(['merge-base', 'HEAD', up], { ok: true })) || EMPTY).trim();
    const names = async (to) => { const a = (await this.git(['diff', '--name-status', '--no-renames', '-z', base, to])).split('\0').filter(Boolean), m = new Map(); for (let i = 0; i < a.length; i += 2) m.set(a[i + 1], a[i][0]); return m; };
    const theirs = await names(up), mine = await names('HEAD');
    await this.git(['merge', '-q', '-s', 'ours', '--no-commit', '--no-ff', '--allow-unrelated-histories', up]);
    const show = async (f) => { const bin = await this.exe(); return new Promise((res, rej) => execFile(bin, ['show', up + ':' + f], { env: this.env(), cwd: this.work, encoding: 'buffer', maxBuffer: 2e8, windowsHide: true }, (e, o) => (e ? rej(e) : res(o)))); };
    const write = (f, buf) => { const p = path.join(this.work, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, buf); };
    const touched = [];
    for (const [f, kind] of theirs) {
      if (kind === 'D' || !safe(f)) continue;               // never delete her files because of a change online
      const buf = await show(f), here = path.join(this.work, f);
      const local = fs.existsSync(here) ? fs.readFileSync(here) : null;
      if (local && local.equals(buf)) continue;
      if (f === DATA_FILE) {
        const doc = mergeData(local ? JSON.parse(local) : emptyData(), JSON.parse(buf));
        write(f, stable(doc)); touched.push(f);
      } else if (local && mine.has(f) && f.startsWith('_app/marks/')) {   // drawings from both sides are kept
        try { write(f, JSON.stringify(mergeMarks(JSON.parse(local), JSON.parse(buf)))); touched.push(f); } catch {}
      } else if (!mine.has(f) || !local) { write(f, buf); touched.push(f); }
      else { const e = path.extname(f), copy = f.slice(0, f.length - e.length) + ' (phone copy)' + e; write(copy, buf); touched.push(copy); }
    }
    if (touched.length) await this.git(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: touched.map((f) => ':(literal)' + f).join('\0') });
    await this.git(['commit', '-q', '--no-edit', '-m', 'Changes from the phone']);
  }
}
const BIG = 'big-files', BIGUP = 'refs/remotes/origin/' + BIG;
export const PART = 8 * 1024 * 1024;
const hashFile = (f) => new Promise((res, rej) => { const x = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => x.update(d)).on('end', () => res(x.digest('hex'))).on('error', rej); });
const SLOW = /HTTP 408|RPC failed|hung up|unexpected disconnect|timed? ?out|connection was reset/i;
const safe = (f) => !path.isAbsolute(f) && !f.split('/').some((x) => x === '..' || x === '.git');
