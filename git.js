// Backs up the "My Classes" folder to a private GitHub repository.
// The git data lives outside OneDrive, so OneDrive never touches it.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DATA_FILE, mergeData, stable, emptyData } from './docs/lib.js';

const EMPTY = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const TOO_BIG = 95 * 1024 * 1024;
const BATCH = 60 * 1024 * 1024;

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
  async git(args, { input, auth, ok } = {}) {
    const bin = await this.exe();
    return new Promise((res, rej) => {
      const c = spawn(bin, args, { cwd: this.work, env: this.env(auth), windowsHide: true });
      const out = [], err = [];
      c.stdout.on('data', (d) => out.push(d)); c.stderr.on('data', (d) => err.push(d));
      c.on('error', rej);
      c.on('close', (code) => {
        const o = Buffer.concat(out).toString(), e = Buffer.concat(err).toString();
        if (code === 0) res(o); else if (ok) res(null); else rej(new Error(e.trim().split('\n').slice(-3).join(' ') || 'git ' + args[0] + ' failed'));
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

  async run(reason = 'Update') {
    await this.setup();
    const big = this.only ? [] : this.bigFiles();
    this.exclude(big);
    const files = await this.changed();
    const size = (f) => { try { return fs.statSync(path.join(this.work, f)).size; } catch { return 0; } };
    // Small files (notes, fees) go first, so the important things are safe early.
    files.sort((a, b) => size(a) - size(b));
    const groups = []; let g = [], n = 0;
    for (const f of files) { const s = size(f); if (g.length && n + s > BATCH) { groups.push(g); g = []; n = 0; } g.push(f); n += s; }
    if (g.length) groups.push(g);
    const stamp = new Date().toLocaleString('en-GB');
    await this.fetch();
    for (let i = 0; i < groups.length; i++) {
      if (groups.length > 1) this.onState('Backing up part ' + (i + 1) + ' of ' + groups.length);
      await this.commit(groups[i], reason + ', ' + stamp);
      if (i === 0) await this.integrate();
      if (i < groups.length - 1) await this.push();
    }
    if (!groups.length) await this.integrate();
    await this.push();
    return { big };
  }
  async fetch() { if (this.remote) await this.git(['fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*'], { auth: true }); }
  async push() {
    if (!this.remote || !(await this.unpushed())) return;
    for (let i = 0; ; i++) {
      try { await this.git(['push', '-q', 'origin', 'HEAD:refs/heads/' + this.branch], { auth: true }); break; }
      catch (e) { if (i >= 2 || !/rejected|fetch first|non-fast-forward/i.test(e.message)) throw e; await this.fetch(); await this.integrate(); }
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
      } else if (!mine.has(f) || !local) { write(f, buf); touched.push(f); }
      else { const e = path.extname(f), copy = f.slice(0, f.length - e.length) + ' (phone copy)' + e; write(copy, buf); touched.push(copy); }
    }
    if (touched.length) await this.git(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: touched.map((f) => ':(literal)' + f).join('\0') });
    await this.git(['commit', '-q', '--no-edit', '-m', 'Changes from the phone']);
  }
}
const safe = (f) => !path.isAbsolute(f) && !f.split('/').some((x) => x === '..' || x === '.git');
