// The new parts: All, BA and BIT. Classes stays in app.js as it was.
import * as L from './lib.js';
import { h, icon, btn, field, toast, dialog, ask } from './ui.js';
import { today, PAINT } from './calendar.js';

const bad = /[\\/:*?"<>|]/g, junk = /^(\.|~\$|desktop\.ini$|Thumbs\.db$)/i, web = (u) => /^https?:\/\/\S+$/i.test(u);
export const TABS = ['Overview', 'Notes', 'Files', 'Past papers', 'Assignments', 'Links', 'NotebookLM'];
const KEEP = '7-resources/notebooklm';

export function makeDegrees(A) {   // A: what app.js shares
  const { store, cal, S, paint, go, safely, laptop, head, searchBox, addTask, taskRow, taskInput, allTasks, fileRow: plainRow, openModule, showPdf, slot, C } = A;
  const fileRow = (x) => { const b = C().noteButton(x.path); return b ? h('div', { class: 'row nowrap', style: { gap: '4px' } }, h('div', { class: 'grow' }, plainRow(x)), b) : plainRow(x); };
  const tag = (m) => h('span', { class: 'tag', style: { background: PAINT[m] || PAINT.Other } }, m);
  const plan = (f) => store.data.plans?.[f] || {}, setPlan = (f, x) => store.change({ plans: { [f]: x } });
  const all = (m) => store.modules(m), added = (m) => all(m).filter((x) => L.isAdded(x.folder, store.data.plans));
  const info = (f) => all(L.modeOf(f)).find((x) => x.folder === f) || { title: f.split('/').pop(), code: '', year: '', semester: '' };
  const link = (href, text, cls = 'btn') => h('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer' }, text);

  /* ---------- side panel ---------- */
  function sideList(m) {
    const groups = new Map(); for (const x of added(m)) { const k = x.year + ', ' + x.semester.toLowerCase(); groups.set(k, [...(groups.get(k) || []), x]); }
    const row = (x) => h('a', { class: 'nav', href: '#notes', onclick: () => openModule(x.folder) }, x.title), dot = (p) => h('span', { class: 'dot', style: { background: PAINT[p] } });
    if (m === 'All') return ['BA', 'BIT'].map((d) => [h('div', { class: 'sidehead', style: { justifyContent: 'flex-start', gap: '9px' } }, dot(d), h('h3', null, d)), added(d).map(row), !added(d).length && h('div', { class: 'grp' }, 'No modules yet')]).concat([[h('div', { class: 'sidehead', style: { justifyContent: 'flex-start', gap: '9px' } }, dot('Classes'), h('h3', null, 'Classes')), h('a', { class: 'nav', href: '#today', onclick: () => A.setMode('Classes') }, 'Open my classes')]]);
    const years = [...new Set(all(m).map((x) => x.year))].filter((y) => !added(m).some((x) => x.year === y));
    return [[...groups].reverse().map(([k, list]) => [h('div', { class: 'sidehead' }, h('h3', null, k)), list.map(row)]),
      years.map((y) => [h('div', { class: 'sidehead' }, h('h3', null, y), btn('Add', () => addYear(m, y), 'bare', { 'aria-label': 'Add ' + y })), h('div', { class: 'grp' }, 'Not added yet')]),
      h('div', { style: { paddingTop: '8px' } }, laptop && btn('Add a module', () => addModule(m), 'bare'), btn('Refresh', safely(async () => { await store.refresh(); S.notes = {}; toast(added(m).length + ' modules'); paint(); }), 'bare'))];
  }
  async function addYear(m, y) {
    const list = all(m).filter((x) => x.year === y); if (!await ask('Add ' + m + ' ' + y + '?', list.length + ' modules will show in the list, with the files you already have. Nothing is moved.', 'Add')) return;
    await store.change({ plans: Object.fromEntries(list.map((x) => [x.folder, { added: true }])) }); paint();
  }
  function addModule(m) {
    const last = all(m).at(-1), v = { name: '', year: Number(last?.year.slice(5)) || 2, semester: Number(last?.semester.slice(9)) || 3 }, err = h('div', { class: 'warn small', role: 'alert' });
    const num = (k, label, max) => h('div', { class: 'grow' }, field(label, h('input', { type: 'number', min: 1, max, value: v[k], oninput: (e) => { v[k] = Number(e.target.value); } })));
    const d = dialog('Add a ' + m + ' module', h('div', { class: 'col' }, field('Name, with the code if you know it', h('input', { type: 'text', placeholder: 'IT3203 Web Development', oninput: (e) => { v.name = e.target.value; } })), h('div', { class: 'row nowrap' }, num('year', 'Year', 6), num('semester', 'Semester', 12)), err,
      h('div', null, btn('Add', async () => { try { const r = await store.api('POST', 'module', { degree: m, ...v }); d.close(); await store.refresh(); await setPlan(r.folder, { added: true }); openModule(r.folder); toast('Added'); } catch (e) { err.textContent = e.message; } }, 'go'))));
  }

  /* ---------- today ---------- */
  function deadlineCards(list) { return h('div', { class: 'dues' }, list.map((e) => { const d = e.start.slice(0, 10), n = L.gap(today(), d), f = cal.folderOf(e); return h('button', { type: 'button', class: 'due', onclick: () => cal.form(e) }, h('div', { class: 'row sp' }, S.mode === 'All' && tag(cal.modeOf(e)), h('b', { class: n <= 2 ? 'warn' : n <= 7 ? 'amber' : '' }, L.daysLeft(d, today()))), h('b', null, e.title), h('div', { class: 'soft small' }, [f && S.tab && info(f).title, L.longDate(d) + (e.allDay ? '' : ', ' + cal.times(e).split(' to ')[0] + (/ [ap]m/.test(cal.times(e).split(' to ')[0]) ? '' : cal.times(e).slice(-3)))].filter(Boolean).join('. '))); })); }
  const newDeadline = (folder = '') => cal.form(null, today(), 480, { due: true, allDay: true, folder, ...(folder ? { mode: L.modeOf(folder) } : {}) });
  function where(e) {
    const m = cal.modeOf(e), f = m === 'Classes' ? A.classFolder(e) : cal.folderOf(e); if (!f) return {};
    const n = S.notes[f]; if (!n) { A.load(f); return { f }; } const w = L.lessons(n, plan(f)); return { f, text: w.list.length ? w.where : '' };
  }
  function todayPage() {
    const m = S.mode, next = cal.nextUp((e) => m === 'All' ? cal.modeOf(e) !== 'Other' : cal.modeOf(e) === m), at = next ? where(next) : {}, part = next && cal.modeOf(next), dues = cal.deadlines().slice(0, 8);
    const pair = m === 'All' && L.clashes(cal.deadlines().map((e) => ({ title: e.title, date: e.start.slice(0, 10), mode: cal.modeOf(e) })))[0];
    const list = allTasks(m), forWhom = m === 'All' && h('select', { 'aria-label': 'This task is for', style: { width: '120px' }, onchange: (e) => { S.taskFor = e.target.value; paint(); } }, ['BA', 'BIT', 'Classes', 'Other'].map((x) => h('option', { value: x }, x))); if (forWhom) forWhom.value = S.taskFor ||= 'BA';
    const dark = m === 'All' && part ? { background: { BA: '#1f4e80', BIT: '#59347f', Classes: '#1b5e41' }[part] } : {}, name = m === 'All' ? 'BA, BIT or classes' : m;
    return [h('div', { class: 'row sp' }, h('div', { id: 'top' }, h('h1', null, L.longDate(today()))), searchBox()),
      h('section', { class: 'next', style: dark }, h('div', { class: 'grow', style: { flexBasis: '300px' } }, h('div', { style: { color: 'var(--herosoft)' } }, next ? 'Next, ' + L.longDate(next.start.slice(0, 10)) + ', ' + cal.times(next) : 'Next'), h('h2', null, next ? next.title : 'Nothing coming up for ' + name), at.text && h('div', null, at.text), !next && h('div', null, 'Add your lectures to the calendar below.')),
        at.f && h('div', { class: 'row' }, btn(part === 'Classes' ? 'Open class' : 'Open module', () => openModule(at.f), 'go'))),
      h('section', { class: 'col' }, h('div', { class: 'row sp' }, h('h2', null, 'Deadlines'), btn('Add a deadline', () => newDeadline())), pair && h('div', { class: 'clash', role: 'status' }, 'BA and BIT are close together: ' + pair[0].title + ' on ' + L.longDate(pair[0].date) + ', ' + pair[1].title + ' on ' + L.longDate(pair[1].date) + '.'),
        dues.length ? [deadlineCards(dues), h('div', { class: 'soft small' }, 'Google Calendar reminds you 14, 7 and 2 days before.')] : h('div', { class: 'soft' }, 'No deadlines yet. Each one you add shows here with the days left.')),
      C().cards(), cal.view(), m === 'All' && h('div', { class: 'row small soft', style: { marginTop: '-14px', gap: '6px 18px' } }, ['BA', 'BIT', 'Classes'].map((x) => h('span', { class: 'row', style: { gap: '7px' } }, h('span', { class: 'dot', style: { background: PAINT[x] } }), x))),
      h('section', { class: 'col', style: { gap: '8px' } }, h('h2', null, 'To do'), list.map((t) => taskRow(t, true, m === 'All' && tag(A.taskMode(t)))), h('div', { class: 'row nowrap' }, h('div', { class: 'grow' }, taskInput('newtask', 'Something to do', list, { mode: m === 'All' ? S.taskFor : m })), forWhom))];
  }

  /* ---------- a module ---------- */
  const lecture = (f) => cal.nextUp((e) => cal.folderOf(e) === f);
  function start(f) {
    const pick = (dir, multi) => h('input', { type: 'file', hidden: true, multiple: true, ...(multi ? { webkitdirectory: true } : {}), onchange: (e) => put(f + '/' + dir, [...e.target.files].map((x) => [x.webkitRelativePath || x.name, x])) });
    const step = (n, title, text, label, input) => h('div', { class: 'card begin' }, h('b', { 'aria-hidden': 'true' }, n), h('div', { class: 'grow', style: { flexBasis: '260px' } }, h('div', { class: 'b' }, title), h('div', { class: 'soft' }, text)), input, btn(label, () => input.click(), n === 1 ? 'go' : ''));
    return h('div', { class: 'col' }, h('h2', null, 'Start this module'), step(1, 'Add the course outline', 'It is kept at the top of Files.', 'Choose file', pick('1-outline')), step(2, 'Add lecture notes and slides', 'PDF, PowerPoint, Word, photos or handwritten notes.', 'Choose files', pick('2-lectures')), step(3, 'Add past papers', 'Pick the whole folder at once.', 'Choose folder', pick('5-past-papers', true)));
  }
  function dueCard(f) { const list = cal.deadlines(f).slice(0, 4); return h('section', { class: 'card col', style: { flex: '1 1 300px', gap: '8px' } }, h('div', { class: 'row sp' }, h('h2', null, 'Deadlines'), btn('Add', () => newDeadline(f), 'bare', { 'aria-label': 'Add a deadline' })), list.length ? list.map((e) => h('div', { class: 'file' }, h('div', { class: 'grow' }, h('b', null, e.title), h('div', { class: 'soft small' }, L.longDate(e.start.slice(0, 10)))), h('b', { class: L.gap(today(), e.start.slice(0, 10)) <= 7 ? 'amber' : 'soft' }, L.daysLeft(e.start.slice(0, 10), today())))) : h('p', { class: 'soft' }, 'None yet for this module.')); }

  /* ---------- files ---------- */
  async function put(dir, list) {
    list = list.filter(([p]) => !p.split('/').some((x) => junk.test(x))); if (!list.length) return; let n = 0;
    try { for (const [p, file] of list) { toast('Adding ' + ++n + ' of ' + list.length + ': ' + file.name, 60000); await store.upload(dir + '/' + p.split('/').map((x) => x.replace(bad, '-')).join('/'), file); } toast(list.length === 1 ? 'Added' : 'Added ' + list.length + ' files'); }
    catch (e) { toast('Stopped at ' + list[n - 1][1].name + ': ' + e.message, 9000); }
    if (laptop) await store.refresh(); paint();
  }
  // Everything inside a dropped folder, with its place in the folder.
  async function dropped(items) {
    const out = [], walk = async (en, at) => { if (en.isFile) out.push([at + en.name, await new Promise((r, no) => en.file(r, no))]); else { const rd = en.createReader(); for (let list; (list = await new Promise((r, no) => rd.readEntries(r, no))).length;) for (const x of list) await walk(x, at + en.name + '/'); } };
    for (const en of [...items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean)) await walk(en, ''); return out;
  }
  function dropBox(title, dir, folderToo) {
    const pick = (more) => h('input', { type: 'file', multiple: true, hidden: true, ...more, onchange: (e) => put(dir(), [...e.target.files].map((x) => [x.webkitRelativePath || x.name, x])) }), one = pick({}), many = folderToo && pick({ webkitdirectory: true });
    const el = h('div', { class: 'drop', ondragover: (e) => { e.preventDefault(); el.classList.add('over'); }, ondragleave: () => el.classList.remove('over'), ondrop: safely(async (e) => { e.preventDefault(); el.classList.remove('over'); await put(dir(), await dropped(e.dataTransfer.items)); }) },
      h('b', null, title), laptop && h('span', { class: 'soft' }, 'Drop them here, or choose'), h('div', { class: 'row', style: { marginTop: '6px', justifyContent: 'center' } }, btn('Choose files', () => one.click(), 'go'), many && laptop && btn('Choose a folder', () => many.click())), one, many); return el;
  }
  const inDirs = (f, dirs) => store.under(f).filter((x) => dirs.some((d) => x.path.startsWith(f + '/' + d + '/'))).sort((a, b) => L.byName(a.path, b.path));
  const reading = (list) => S.read?.path && list.some((x) => x.path === S.read.path) && slot();
  const openFolder = (path) => laptop && h('div', null, btn('Open the folder', safely(() => store.api('POST', 'open', { path }))));
  function filesTab(f) {
    const KINDS = [['1-outline', 'Course outline'], ['2-lectures', 'Lecture notes and slides'], ['2-lectures/handwritten', 'My handwritten notes'], ['4-practice', 'Practice and tutorials'], ['7-resources', 'Other resources']];
    const to = h('select', { onchange: (e) => { S.kind = e.target.value; } }, KINDS.map(([v, n]) => h('option', { value: v }, n))); to.value = S.kind ||= '2-lectures';
    const list = inDirs(f, ['1-outline', '2-lectures', '4-practice', '7-resources']).filter((x) => !x.path.startsWith(f + '/' + KEEP + '/')), kindOf = (p) => KINDS.map((k) => k[0]).filter((k) => p.startsWith(f + '/' + k + '/')).sort((a, b) => b.length - a.length)[0];
    return h('div', { class: 'col' }, h('div', { style: { maxWidth: '320px' } }, field('These files are', to)), dropBox('Add files or handwritten notes', () => f + '/' + to.value, true), reading(list),
      KINDS.map(([k, n]) => { const own = list.filter((x) => kindOf(x.path) === k); return own.length > 0 && h('section', { class: 'card' }, h('h2', null, n), own.map(fileRow)); }), !list.length && h('p', { class: 'soft' }, 'No files yet.'), openFolder(f));
  }
  function papersTab(f) {
    const list = inDirs(f, ['5-past-papers']), done = plan(f).papers || {};
    return h('div', { class: 'col' }, dropBox('Add a folder of past papers', () => f + '/5-past-papers', true), reading(list), list.length > 0 && h('section', { class: 'card' }, h('div', { class: 'soft' }, list.filter((x) => done[x.path]).length + ' of ' + list.length + ' done'),
      list.map((x) => h('div', { class: 'row nowrap' }, h('input', { type: 'checkbox', checked: !!done[x.path], 'aria-label': 'Done: ' + x.path.split('/').pop(), onchange: () => setPlan(f, { papers: { ...done, [x.path]: !done[x.path] } }).then(paint) }), h('div', { class: 'grow' }, fileRow(x))))), openFolder(f + '/5-past-papers'));
  }
  function workTab(f) { const list = inDirs(f, ['6-assignments']); return h('div', { class: 'col' }, dueCard(f), dropBox('Add an assignment', () => f + '/6-assignments', true), reading(list), list.length > 0 && h('section', { class: 'card' }, list.map(fileRow)), openFolder(f + '/6-assignments')); }
  function linksTab(f) {
    const list = plan(f).links || [], v = { t: '', u: '' }, inp = (k, label, ph) => h('div', { style: { flex: '1 1 220px' } }, field(label, h('input', { type: k === 'u' ? 'url' : 'text', placeholder: ph, oninput: (e) => { v[k] = e.target.value.trim(); } })));
    return h('div', { class: 'col' }, h('section', { class: 'card col' }, h('h2', null, 'Add a link'), h('div', { class: 'row end' }, inp('u', 'Address', 'https://'), inp('t', 'Name', 'Lecture videos'), btn('Add', () => { if (!web(v.u)) return toast('The address should start with https://'); setPlan(f, { links: [...list, { t: v.t || v.u.replace(/^https?:\/\//, '').slice(0, 60), u: v.u }] }).then(paint); }, 'go'))),
      list.length ? h('section', { class: 'card' }, list.map((x, i) => h('div', { class: 'file' }, h('div', { class: 'grow', style: { overflowWrap: 'anywhere' } }, web(x.u) ? link(x.u, x.t, '') : x.t), h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove link: ' + x.t, onclick: () => setPlan(f, { links: list.filter((_, j) => j !== i) }).then(paint) }, icon('x', 18))))) : h('p', { class: 'soft' }, 'No links yet.'));
  }
  function notebookTab(f) {
    const at = plan(f).notebook || '', list = inDirs(f, [KEEP]), v = { u: '' }, good = (u) => /^https:\/\/([\w-]+\.)*google\.com\//.test(u);
    return h('div', { class: 'col' }, h('section', { class: 'card col' }, h('h2', null, info(f).title + ' notebook'), at ? h('div', { class: 'row' }, link(at, 'Open notebook', 'btn go'), btn('Change the address', () => setPlan(f, { notebook: '' }).then(paint))) : [h('p', { class: 'soft' }, C().ready() ? 'The app makes the notebook when you send the first files. If you already have one, paste its address here.' : 'Make a notebook for this module in NotebookLM once, then paste its address here.'), h('div', { class: 'row end' }, h('div', { class: 'grow' }, field('Notebook address', h('input', { type: 'url', placeholder: 'https://notebook.google.com/notebook/...', oninput: (e) => { v.u = e.target.value.trim(); } }))), btn('Save', () => good(v.u) ? setPlan(f, { notebook: v.u }).then(paint) : toast('Paste the address of the notebook from your browser'), 'go'), link('https://notebook.google.com/', 'Open NotebookLM'))], C().notebookSend(f)),
      dropBox('Add a saved chat or mind map', () => f + '/' + KEEP), reading(list), list.length > 0 && h('section', { class: 'card' }, list.map(fileRow)));
  }
  // Slides or other pages next to the note.
  function beside(f, path) {
    const list = store.under(f).filter((x) => /\.pdf$/i.test(x.path) && x.size < 6e7).sort((a, b) => L.byName(a.path, b.path)); if (!list.length) return null;
    const now = plan(f).beside?.[path] || '', s = h('select', { onchange: (e) => setPlan(f, { beside: { ...(plan(f).beside || {}), [path]: e.target.value } }).then(paint) }, h('option', { value: '' }, 'Nothing'), list.map((x) => h('option', { value: x.path }, x.path.split('/').pop()))); s.value = now; if (s.selectedIndex < 0) s.value = '';
    return { path: s.value, el: field('Beside the note', s) };
  }
  function newLesson(f) {
    const v = { n: '' }, err = h('div', { class: 'warn small', role: 'alert' }), d = dialog('New lesson', h('div', { class: 'col' }, field('Name, with its number', h('input', { type: 'text', placeholder: '1 What econometrics is', oninput: (e) => { v.n = e.target.value; } })), err,
      h('div', null, btn('Make it', async () => { const n = v.n.trim().replace(bad, '-').replace(/[. ]+$/, ''); if (!n) return (err.textContent = 'Write a name'); const path = f + '/3-notes/' + n + '.md'; if (S.notes[f]?.[path] !== undefined) return (err.textContent = 'That lesson is already here'); try { const text = '# ' + n + '\n\n## ' + n + '\n\nWrite your notes here.\n'; await store.write(path, text, undefined); (S.notes[f] ||= {})[path] = text; d.close(); A.openNote(f, path, 0); } catch (e) { err.textContent = e.message; } }, 'go'))));
  }
  function tab(f, name) { return { Files: filesTab, 'Past papers': papersTab, Assignments: workTab, Links: linksTab, NotebookLM: notebookTab }[name](f); }
  const empty = (f) => !store.under(f).length;
  return { sideList, addModule, addYear, todayPage, info, added, all, lecture, start, dueCard, tab, beside, newLesson, empty };
}
