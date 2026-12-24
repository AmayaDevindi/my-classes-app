import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { Backup } from '../git.js';
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-')), p = (...x) => path.join(T, ...x), put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x' }, git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8' });
test('back up, bring in phone changes, keep both when both changed', async () => {
  git(T, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  put(p('work/A [1]/3-notes/one.md'), 'one'); put(p('work/A [1]/3-notes/two.md'), 'two'); put(p('work/_app/data.json'), JSON.stringify({ tasks: { a: { text: 'laptop', t: 1 } } })); put(p('work/~$lock.docx'), 'no');
  const b = new Backup({ work: p('work'), dir: p('local/notes.git'), remote: p('remote.git') }); await b.sync(); assert.equal(await b.waiting(), 0);
  git(T, 'clone', '-q', 'remote.git', 'phone'); assert.deepEqual(fs.readdirSync(p('phone')).filter((x) => x !== '.git').sort(), ['A [1]', '_app']); assert.ok(!fs.existsSync(p('work/.git')));
  put(p('phone/A [1]/3-notes/one.md'), 'one phone'); put(p('phone/A [1]/3-notes/two.md'), 'two phone'); put(p('phone/_app/data.json'), JSON.stringify({ tasks: { a: { text: 'laptop', t: 1 }, b: { text: 'phone', t: 5 } } })); fs.unlinkSync(p('phone/A [1]/3-notes/one.md')); put(p('phone/A [1]/3-notes/one.md'), 'one phone');
  git(p('phone'), 'add', '-A'); git(p('phone'), 'commit', '-qm', 'p'); git(p('phone'), 'push', '-q');
  put(p('work/A [1]/3-notes/two.md'), 'two laptop'); put(p('work/_app/data.json'), JSON.stringify({ tasks: { a: { text: 'laptop new', t: 9 } } })); await b.sync();
  assert.equal(fs.readFileSync(p('work/A [1]/3-notes/one.md'), 'utf8'), 'one phone'); assert.equal(fs.readFileSync(p('work/A [1]/3-notes/two.md'), 'utf8'), 'two laptop'); assert.equal(fs.readFileSync(p('work/A [1]/3-notes/two (phone copy).md'), 'utf8'), 'two phone');
  const d = JSON.parse(fs.readFileSync(p('work/_app/data.json'))); assert.equal(d.tasks.a.text, 'laptop new'); assert.equal(d.tasks.b.text, 'phone');
  git(p('phone'), 'pull', '-q'); assert.equal(fs.readFileSync(p('phone/A [1]/3-notes/two.md'), 'utf8'), 'two laptop'); assert.equal(await b.waiting(), 0);
  fs.unlinkSync(p('phone/A [1]/3-notes/one.md')); git(p('phone'), 'commit', '-qam', 'del'); git(p('phone'), 'push', '-q'); await b.sync(); assert.ok(fs.existsSync(p('work/A [1]/3-notes/one.md')), 'a delete online never deletes on the laptop');
});
test('a repository that already has a README works, and files over 95 MB are left out', async () => {
  git(T, 'init', '-q', '--bare', '-b', 'main', 'r2.git'); git(T, 'clone', '-q', 'r2.git', 'seed'); put(p('seed/README.md'), 'hi'); git(p('seed'), 'checkout', '-qb', 'main'); git(p('seed'), 'add', '-A'); git(p('seed'), 'commit', '-qm', 'r'); git(p('seed'), 'push', '-q', 'origin', 'main');
  put(p('w2/n.md'), 'n'); const f = fs.openSync(p('w2/big book.pdf'), 'w'); fs.ftruncateSync(f, 96 * 1024 * 1024); fs.closeSync(f);
  const b = new Backup({ work: p('w2'), dir: p('l2/g'), remote: p('r2.git') }), r = await b.sync(); assert.deepEqual(r.big, ['big book.pdf']); assert.ok(fs.existsSync(p('w2/README.md'))); assert.equal(await b.waiting(), 0); assert.match(git(p('r2.git'), 'ls-tree', '--name-only', 'main'), /n\.md/);
});
test('slow internet: an old big part is split, one file that is too slow is left out, the rest arrives', async () => {
  git(T, 'init', '-q', '--bare', '-b', 'main', 'r3.git'); const mb = (n) => Buffer.alloc(n * 1024 * 1024, 7);
  for (let i = 0; i < 5; i++) { const x = mb(3); x[0] = i; fs.mkdirSync(p('w3/pics'), { recursive: true }); fs.writeFileSync(p('w3/pics/' + i + '.jpg'), x); } fs.writeFileSync(p('w3/huge.pdf'), mb(30)); put(p('w3/n.md'), 'n');
  const b = new Backup({ work: p('w3'), dir: p('l3/g'), remote: p('r3.git') }); b.pause = 1; const seen = []; b.onState = (m, n) => seen.push(n); let allow = false; const real = b.git.bind(b);
  b.git = async (a, o) => { if (a[0] === 'push') { const names = await real(['log', '--name-only', '--format=', ...((await b.hasRef('refs/remotes/origin/main')) ? ['origin/main..HEAD'] : ['HEAD'])]); if (!allow || names.includes('huge.pdf')) throw new Error('error: RPC failed; HTTP 408 curl 22'); } return real(a, o); };
  await assert.rejects(b.sync()); allow = true; const r = await b.sync(); assert.deepEqual(r.big, ['huge.pdf']); assert.ok(seen.length > 2 && seen.every((n) => n >= 0 && n < 100)); assert.equal(await b.waiting(), 0);
  assert.equal(git(p('r3.git'), 'ls-tree', '-r', '--name-only', 'main').trim().split('\n').length, 6); assert.ok(fs.existsSync(p('w3/huge.pdf'))); assert.deepEqual((await b.sync()).big, ['huge.pdf']);
});
