// Moodle, NotebookLM and the note maker for BA and BIT. Classes never uses these.
import fs from 'node:fs'; import path from 'node:path';
import * as Moodle from './moodle.js'; import * as NB from './notebook.js'; import * as Notes from './notes.js';
import { DEGREES, folderOf, modeOf, modulesOf, isAdded, iso, reminders } from './docs/lib.js';

export function makeTools(A) {   // A: what server.js shares
  const { LOCAL, PORT, conf, saveConf, inside, tree, writeFile, calendar, tell, send, readData, change, fail } = A;
  const file = (n) => path.join(LOCAL, n), load = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } }, keep = (n, v) => fs.writeFileSync(file(n), JSON.stringify(v), { mode: 0o600 });
  // Keys are locked with Windows itself, so they can only be opened in her Windows account.
  const box = globalThis.desktopApp?.seal ? globalThis.desktopApp : { seal: (s) => s, unseal: (s) => s };
  conf.keys ||= {}; conf.auto ||= {};
  const key = (k) => { if (!conf.keys[k]) return ''; try { return box.unseal(conf.keys[k]); } catch { return ''; } }, setKey = (k, v) => { if (v) conf.keys[k] = box.seal(v); else delete conf.keys[k]; saveConf(); };
  const M = load('moodle.json', { BA: {}, BIT: {} }), N = load('notebook.json', { sent: {} }), D = load('drafts.json', { list: [] });
  const saveM = () => keep('moodle.json', M), saveN = () => keep('notebook.json', N), saveD = () => keep('drafts.json', D);
  const say = (text) => { job.text = text; send('tools', { tools: view() }); }, job = { text: '', error: '' };
  let queue = Promise.resolve(); const line = (fn) => (queue = queue.catch(() => {}).then(fn));
  const modules = (d) => modulesOf(tree(), d), plan = (f) => readData().plans[f] || {};
  const view = () => ({ job, auto: conf.auto, way: conf.way || '', gemini: !!conf.keys.gemini, google: !!conf.keys.google, client: !!conf.keys.client, drafts: D.list.map(({ text, ...x }) => x),
    moodle: Object.fromEntries(DEGREES.map((d) => [d, { on: !!conf.keys['moodle' + d], again: !!M[d].again, name: M[d].name || '', at: M[d].at || '', error: M[d].error || '', courses: M[d].courses || [], items: (M[d].items || []).map(({ url, ...x }) => x) }])),
    sent: Object.fromEntries(Object.entries(N.sent).map(([p, x]) => [p, x.state])) });

  /* ---------- Moodle ---------- */
  const token = (d) => key('moodle' + d) || (() => { throw fail(400, 'Sign in to ' + d + ' Moodle in Settings first'); })();
  const guarded = async (d, fn) => { try { const r = await fn(); M[d].error = ''; M[d].again = false; return r; } catch (e) { if (e.message === 'signin') { M[d].again = true; e.message = 'Moodle ended the sign-in. Sign in again in Settings.'; } M[d].error = e.message; saveM(); throw fail(e.code > 99 ? e.code : 502, e.message); } };
  const guess = (c, d) => { const plans = readData().plans, n = (c.code + ' ' + c.name).toLowerCase().replace(/\s+/g, ' '); return modules(d).filter((m) => isAdded(m.folder, plans)).find((m) => (m.code && n.replace(/ /g, '').includes(m.code.toLowerCase())) || (m.title.length > 5 && n.includes(m.title.toLowerCase())))?.folder; };
  async function check(d) {
    return guarded(d, async () => {
      const t = token(d), m = M[d]; m.courses = await Moodle.courses(d, t, m.user); m.seen ||= {}; m.dates ||= {};
      const at = {}; for (const x of modules(d)) { const c = plan(x.folder).moodle; if (c) at[c] = x.folder; }
      const items = [], here = tree();
      for (const c of m.courses) {
        const folder = at[c.id]; if (!folder) continue; say('Looking at ' + c.name);
        for (const x of await Moodle.contents(d, t, c.id)) {
          const old = m.seen[x.id]; if (old !== undefined && old >= x.t) continue;
          if (x.kind === 'file' && old === undefined && here.some((f) => f.path.startsWith(folder + '/') && f.size === x.size && f.path.endsWith('/' + clean(x.name)))) { m.seen[x.id] = x.t; continue; }   // she already has it
          if (x.kind === 'link' && (plan(folder).links || []).some((l) => l.u === x.url)) { m.seen[x.id] = x.t; continue; }
          items.push({ ...x, folder, place: x.kind === 'file' ? Moodle.placeOf(x) : '', updated: old !== undefined });
        }
      }
      for (const x of await Moodle.dates(d, t).catch(() => [])) { const folder = at[x.course]; if (!folder || m.dates[x.id]?.t === x.t || m.seen[x.id] === x.t) continue; items.push({ ...x, folder, moved: !!m.dates[x.id] }); }
      m.items = items; m.at = new Date().toISOString(); saveM(); say(''); return items.length;
    });
  }
  const clean = (n) => n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+|[. ]+$/g, '').slice(0, 120) || 'file';
  const localTime = (s) => { const x = new Date(s * 1000), p = (n) => String(n).padStart(2, '0'); return iso(x) + 'T' + p(x.getHours()) + ':' + p(x.getMinutes()); };
  // Save what she picked. Nothing that is already in the folder is replaced.
  async function take(d, ids, opt) {
    const m = M[d], t = token(d), pick = (m.items || []).filter((x) => ids.includes(x.id)), done = { files: [], links: 0, dates: 0, problems: [] };
    for (const [i, x] of pick.entries()) {
      say('Saving ' + (i + 1) + ' of ' + pick.length + ': ' + x.name);
      try {
        if (x.kind === 'file') {
          const buf = await Moodle.download(d, t, x.url), name = clean(x.name), e = path.extname(name), base = name.slice(0, name.length - e.length) + (x.updated ? ' (updated ' + iso(new Date(x.t * 1000)) + ')' : ''); let rel = x.folder + '/' + x.place + '/' + base + e;
          for (let k = 2; fs.existsSync(inside(rel)); k++) rel = x.folder + '/' + x.place + '/' + base + ' (' + k + ')' + e; await writeFile(inside(rel), buf); done.files.push(rel);
        } else if (x.kind === 'link') { const p = plan(x.folder); await change({ plans: { [x.folder]: { links: [...(p.links || []), { t: x.name, u: x.url }] } } }); done.links++; }
        else {
          const event = { title: x.name, note: 'From ' + d + ' Moodle', allDay: false, start: localTime(x.t), end: localTime(x.t + 900), colour: d === 'BA' ? '9' : '3', mode: d, folder: x.folder, due: true, remind: reminders(false) }, old = m.dates[x.id];
          let r = old && await calendar({ op: 'update', scope: 'one', id: old.g, cal: old.cal, event }); if (!r || r.error) r = await calendar({ op: 'create', cal: old?.cal || 'primary', event });
          if (r.error) throw new Error(r.error); if (r.event?.mode === undefined) throw new Error('the calendar needs the new Google script'); m.dates[x.id] = { t: x.t, g: r.event.id, cal: r.event.cal || 'primary' }; done.dates++;
        }
        m.seen[x.id] = x.t; m.items = m.items.filter((y) => y.id !== x.id); saveM();
      } catch (e) { done.problems.push(x.name + ': ' + (e.message === 'signin' ? 'sign in again' : e.message)); if (e.code === 503) break; }
    }
    say(''); if (done.files.length && conf.keys.google && opt.notebook) line(() => sendNew([...new Set(done.files.map(folderOf))])).catch(() => {});
    if (opt.notes && conf.way) for (const f of done.files.filter((f) => /\/2-lectures\//.test(f) && Notes.canRead(f))) line(() => draft(f)).catch(() => {});
    return done;
  }
  async function daily() {
    const day = iso(new Date());
    for (const d of DEGREES) if (conf.keys['moodle' + d] && !M[d].again && (!M[d].at || iso(new Date(M[d].at)) !== day)) await line(async () => { await check(d); if (conf.auto.moodle && M[d].items.length) await take(d, M[d].items.map((x) => x.id), { notebook: !!conf.auto.notebook, notes: !!conf.auto.notes }); }).catch(() => say(''));
    if (conf.keys.google && conf.auto.notebook) await line(() => sendNew()).catch(() => say(''));
  }

  /* ---------- NotebookLM ---------- */
  let nb = null; const client = () => { const c = key('client'); return c ? JSON.parse(c) : null; };
  const google = () => { const c = client(), r = key('google'); if (!c || !r) throw fail(400, 'Sign in with Google in Settings first'); return (nb ||= NB.makeNotebook(c, r)); };
  const googled = async (fn) => { try { return await fn(google()); } catch (e) { if (e.message === 'signin') { nb = null; setKey('google', ''); throw fail(401, 'Google ended the sign-in. Press “Sign in with Google” in Settings again.'); } throw fail(e.code > 99 ? e.code : 502, e.message); } };
  const KIND = /^(1-outline|2-lectures|4-practice|5-past-papers|7-resources)\//;
  const sendable = (f) => tree().filter((x) => !x.dir && x.path.startsWith(f + '/') && KIND.test(x.path.slice(f.length + 1)) && !x.path.includes('/7-resources/notebooklm/') && NB.typeOf(x.path) && x.size > 0);
  async function sendNew(folders) {
    let n = 0; const problems = [];
    for (const f of folders || DEGREES.flatMap((d) => modules(d).filter((m) => plan(m.folder).nb).map((m) => m.folder))) {
      const todo = sendable(f).filter((x) => !(N.sent[x.path]?.size === x.size && N.sent[x.path]?.nb === plan(f).nb)); if (!todo.length) continue;
      await googled(async (g) => {
        let id = plan(f).nb; if (!id) { const m = modules(modeOf(f)).find((x) => x.folder === f); say('Making the notebook for ' + m.title); id = await g.make(m.title + (m.code ? ' (' + m.code + ')' : '')); await change({ plans: { [f]: { nb: id, notebook: plan(f).notebook || 'https://notebook.google.com/notebook/' + id.split('/')[1] } } }); }
        let have; try { have = (await g.sources(id)).length; } catch (e) { if (e.code === 404) { await change({ plans: { [f]: { nb: '', notebook: '' } } }); throw Object.assign(new Error('That notebook was deleted in NotebookLM. Press Send again to make a new one.'), { code: 404 }); } throw e; }
        for (const x of todo) {
          const name = x.path.split('/').pop(); if (have >= NB.MOST) { problems.push('This notebook is full. The free plan holds ' + NB.MOST + ' files in one notebook.'); break; } if (x.size > NB.BIGGEST) { problems.push(name + ' is over 200 MB'); continue; }
          say('Sending ' + name + ' to NotebookLM');
          try { const s = await g.upload(id, name, NB.typeOf(name), fs.readFileSync(inside(x.path))); N.sent[x.path] = { size: x.size, nb: id, id: s?.name || '', state: 'sent' }; saveN(); have++; n++; } catch (e) { if (['signin'].includes(e.message) || e.code === 503) throw e; problems.push(name + ': ' + e.message); }
          await new Promise((r) => setTimeout(r, process.env.FAST ? 1 : 3200));                      // Google allows 20 files a minute
        }
      });
    }
    say(''); return { sent: n, problems };
  }

  /* ---------- notes ---------- */
  async function draft(p) {
    const f = folderOf(p), m = modules(modeOf(f)).find((x) => x.folder === f), name = p.split('/').pop(), lesson = name.replace(/\.\w+$/, '').replace(/[_]+/g, ' ').trim(); if (!m) throw fail(400, 'Only for BA and BIT');
    if (!conf.way) throw fail(400, 'Choose how notes are made in Settings first'); say('Writing a note from ' + name);
    try { const r = await Notes.write({ way: conf.way, key: key('gemini'), file: inside(p), module: m.title, lesson, links: plan(f).links || [], step: (a, b) => say('Writing a note from ' + name + ', piece ' + a + ' of ' + b) });
      const x = { id: Date.now().toString(36), folder: f, from: p, lesson, by: r.by, at: new Date().toISOString(), text: r.text }; D.list = [...D.list.filter((y) => y.from !== p), x]; saveD(); job.error = ''; say(''); return { id: x.id };
    } catch (e) { job.error = name + ': ' + e.message; say(''); throw fail(e.code > 99 ? e.code : 502, e.message); }
  }

  let setting = false; const J = (b) => JSON.parse(b);
  const routes = {
    'GET /api/tools': () => view(),
    'POST /api/tools/auto': (q, b) => { const x = J(b); for (const k of ['moodle', 'notebook', 'notes']) if (k in x) conf.auto[k] = !!x[k]; saveConf(); return view(); },
    'POST /api/moodle/signin': async (q, b) => { const { degree: d, username, password } = J(b); if (!DEGREES.includes(d) || !username || !password) throw fail(400, 'Write your user name and password'); let t, w; try { t = await Moodle.signIn(d, username, password); w = await Moodle.who(d, t); } catch (e) { throw fail(e.code || 502, e.message); } setKey('moodle' + d, t); Object.assign(M[d], { user: w.userid, name: w.fullname || w.username, error: '', again: false }); const cs = await guarded(d, () => Moodle.courses(d, t, w.userid)); M[d].courses = cs; const used = new Set(), plans = {}; for (const c of cs) { const f = guess(c, d); if (f && !used.has(f) && !plan(f).moodle) { used.add(f); plans[f] = { moodle: c.id }; } } if (used.size) await change({ plans }); saveM(); return view(); },
    'POST /api/moodle/signout': (q, b) => { const { degree: d } = J(b); setKey('moodle' + d, ''); M[d] = { seen: M[d].seen, dates: M[d].dates }; saveM(); return view(); },
    'POST /api/moodle/check': async (q, b) => { const { degree } = J(b), list = degree ? [degree] : DEGREES.filter((d) => conf.keys['moodle' + d]); if (!list.length) throw fail(400, 'Sign in to Moodle in Settings first'); for (const d of list) await line(() => check(d)); return view(); },
    'POST /api/moodle/take': async (q, b) => { const { degree, ids, notebook, notes } = J(b); return { done: await line(() => take(degree, ids, { notebook, notes })), tools: view() }; },
    'POST /api/moodle/skip': (q, b) => { const { degree: d, ids } = J(b); for (const x of (M[d].items || []).filter((y) => ids.includes(y.id))) (M[d].seen ||= {})[x.id] = x.t; M[d].items = (M[d].items || []).filter((x) => !ids.includes(x.id)); saveM(); return view(); },
    'POST /api/google/client': (q, b) => { let c; try { c = NB.readClient(J(b).text); } catch (e) { throw fail(400, e.message); } setKey('client', JSON.stringify(c)); setKey('google', ''); nb = null; return view(); },
    'POST /api/google/start': () => { const c = client(); if (!c) throw fail(400, 'Add the file from Google first'); const url = NB.start(c, 'http://127.0.0.1:' + PORT + '/oauth'); if (globalThis.desktopApp?.open) { globalThis.desktopApp.open(url); return {}; } return { url }; },
    'POST /api/google/signout': () => { setKey('google', ''); nb = null; return view(); },
    'POST /api/notebook/send': async (q, b) => { const r = await line(() => sendNew([folderOf(J(b).folder)])); return { ...r, tools: view() }; },
    'POST /api/notes/way': async (q, b) => { const { way, key: k } = J(b); try { if (way === 'gemini') { const t = String(k || key('gemini')).trim(); if (!t) throw fail(400, 'Paste the key'); await Notes.checkGemini(t); setKey('gemini', t); } else if (way === 'ollama') await Notes.checkOllama(); } catch (e) { throw fail(e.code > 99 ? e.code : 502, e.message); } conf.way = way === 'gemini' || way === 'ollama' ? way : ''; if (!way) setKey('gemini', ''); saveConf(); return view(); },
    // The download is large, so it goes on in the background and the screen shows how far it is.
    'POST /api/notes/ollama': () => { if (setting) return view(); setting = true; job.error = ''; let last = ''; say('Getting the model ready'); Notes.setUpOllama((t) => { if (t !== last) say(last = t); }).then(() => { conf.way = 'ollama'; saveConf(); }, (e) => { job.error = e.message; }).finally(() => { setting = false; say(''); }); return view(); },
    'POST /api/notes/draft': async (q, b) => { const r = await line(() => draft(J(b).path)); return { ...r, tools: view() }; },
    'GET /api/notes/draft': (q) => { const x = D.list.find((y) => y.id === q.get('id')); if (!x) throw fail(404, 'That draft is gone'); return x; },
    // New lesson, or new parts at the end of a lesson she already has. Her own words are never replaced.
    'POST /api/notes/keep': async (q, b) => {
      const { id, text, to, name } = J(b), x = D.list.find((y) => y.id === id); if (!x) throw fail(404, 'That draft is gone'); let p;
      if (to) { p = to; if (!p.startsWith(x.folder + '/3-notes/') || !/\.md$/.test(p) || p.includes('..') || !fs.existsSync(inside(p))) throw fail(400, 'Not a lesson of this module'); const f = inside(p), was = fs.readFileSync(f, 'utf8'); await writeFile(f, was.replace(/\s+$/, '') + '\n\n' + text.replace(/^# .*\n+/, '').trim() + '\n'); }
      else { const n = clean(String(name || x.lesson)); p = x.folder + '/3-notes/' + n + '.md'; if (fs.existsSync(inside(p))) throw fail(409, 'There is already a lesson with this name. Choose another name, or add to that lesson.'); await writeFile(inside(p), '# ' + n + '\n\n' + text.replace(/^# .*\n+/, '').trim() + '\n'); }
      if (/\.pdf$/i.test(x.from)) await change({ plans: { [x.folder]: { beside: { ...(plan(x.folder).beside || {}), [p]: x.from } } } });
      D.list = D.list.filter((y) => y.id !== id); saveD(); return { path: p, tools: view() };
    },
    'POST /api/notes/drop': (q, b) => { D.list = D.list.filter((y) => y.id !== J(b).id); saveD(); return view(); },
  };
  // Google sends her back here after the sign-in.
  async function oauth(q) { const r = await NB.finish(client() || {}, q); setKey('google', r); nb = null; let extra = ''; try { await googled((g) => g.check()); } catch (e) { extra = e.message; } send('tools', { tools: view() }); return extra; }
  // For the Connections list.
  async function status(add) {
    for (const d of DEGREES) { if (!conf.keys['moodle' + d]) { add('moodle', d + ' Moodle', 'no', 'Not signed in yet'); continue; } try { await guarded(d, () => Moodle.who(d, token(d))); const n = modules(d).filter((m) => plan(m.folder).moodle).length; add('moodle', d + ' Moodle', n ? 'ok' : 'no', n ? 'Signed in as ' + M[d].name + '. ' + n + (n === 1 ? ' module' : ' modules') + ' matched.' : 'Signed in as ' + M[d].name + '. Now match your modules.'); } catch (e) { add('moodle', d + ' Moodle', 'bad', e.message); } }
    if (!conf.keys.client) add('notebook', 'NotebookLM', 'no', 'Not connected yet'); else if (!conf.keys.google) add('notebook', 'NotebookLM', 'no', 'Press “Sign in with Google”'); else try { const n = (await googled((g) => g.check())).length; add('notebook', 'NotebookLM', 'ok', 'Working. ' + n + (n === 1 ? ' notebook' : ' notebooks') + ' found.'); } catch (e) { add('notebook', 'NotebookLM', 'bad', e.message); }
    if (!conf.way) add('notes', 'Note maker', 'no', 'Choose Gemini or the laptop model'); else try { if (conf.way === 'gemini') await Notes.checkGemini(key('gemini')); else await Notes.checkOllama(); add('notes', 'Note maker', 'ok', conf.way === 'gemini' ? 'Gemini key works' : 'The laptop model is ready'); } catch (e) { add('notes', 'Note maker', 'bad', e.message); }
  }
  setTimeout(() => daily().catch(() => {}), process.env.FAST ? 500 : 60000).unref(); setInterval(() => daily().catch(() => {}), 1800000).unref();
  return { routes, oauth, status, daily, view };
}
