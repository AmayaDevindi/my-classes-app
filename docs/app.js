import * as L from './lib.js';
import { h, icon, btn, field, toast, dialog, ask, when } from './ui.js';
import { Laptop, Phone } from './store.js';
import { Calendar, today } from './calendar.js';
import { render, bookPages, resolve } from './md.js';
import { makeReader } from './reader.js';
import { makeDegrees, TABS } from './degrees.js';
import { makeConnect } from './connect.js';
import { lock, signIn, SHORT } from './sign.js';

const laptop = ['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('phone');
const store = laptop ? new Laptop() : new Phone();
const root = document.getElementById('app');
const cal = new Calendar(store, () => { if (page() === 'today' || (page() === 'notes' && ['Overview', 'Assignments'].includes(S.tab) && document.activeElement?.id !== 'plannote')) paint(); });
const S = { mode: sessionStorage.mode || 'All', shut: localStorage.shut === '1' || innerWidth <= 760, cls: localStorage.cls || '', tab: 'Overview', read: null, open: {}, folds: {}, edit: null, notes: {}, form: null, path: '', sec: 0, side: '', pageNo: 0 };
const page = () => (location.hash.slice(1).split('/')[0] || 'today');
const go = (p) => { location.hash = p; };
const safely = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 7000); } };
const students = () => L.live(store.data.students).sort((a, b) => (a.order || 0) - (b.order || 0));
const active = () => students().filter((s) => !s.from || s.from <= L.addDays(today(), 14));
const nice = (f) => { if (L.modeOf(f) !== 'Classes') return D.info(f).title; const m = /^(?:(.+?)-)?G(\d+)-(.+)$/.exec(f); return m ? (m[1] ? m[1] + ', Grade ' + m[2] + ' ' : 'Grade ' + m[2] + ' ') + m[3].replace(/-/g, ' ') : f.replace(/-/g, ', '); };

/* ================= frame ================= */
function paint() {
  if (theReader?.isFull() && theReader.el.parentNode.isConnected) { S.wait = true; return; }   // wait until the full screen is closed
  let p = page(); if ((p === 'fees' && S.mode !== 'Classes') || (p === 'notes' && S.mode === 'All') || (p === 'moodle' && S.mode === 'Classes')) p = 'today';
  const deg = S.mode !== 'Classes', keep = document.activeElement?.id, side = root.querySelector('.side')?.scrollTop, y = scrollY;
  root.className = S.shut ? 'shut' : ''; document.body.dataset.mode = cal.mode = S.mode; theReader?.theme(S.mode);
  document.getElementById('modes').replaceChildren(...['All', ...L.MODES].map((m) => h('button', { type: 'button', 'aria-current': m === S.mode && 'page', onclick: () => switchTo(m) }, m)));
  const screen = { today: deg ? D.todayPage : todayPage, notes: notesPage, fees: feesPage, settings: settingsPage, moodle: deg && (() => C.moodlePage()) }[p] || (deg ? D.todayPage : todayPage);
  const nav = [['today', 'Today', 'today'], ['notes', 'Notes and lessons', 'notes'], ['fees', 'Attendance and fees', 'fees'], ['settings', 'Settings', 'cog']].filter(([id]) => (id !== 'fees' || !deg) && (id !== 'notes' || S.mode !== 'All'));
  const link = (short) => nav.map(([id, name, ic]) => h('a', { class: short ? '' : 'nav', href: '#' + id, 'aria-current': p === id && 'page', onclick: closeDrawer }, icon(ic), short ? name.split(' ')[0] : name));
  const main = h('main', null, screen());
  if (theReader?.el.closest('#app')) { if (park?.moveBefore) park.moveBefore(theReader.el, null); else (park || document.body).append(theReader.el); }
  root.replaceChildren(
    h('nav', { class: 'side', 'aria-label': 'Main' }, h('div', { class: 'brand' }, { All: 'Study', BA: 'My BA', BIT: 'My BIT', Classes: 'My classes' }[S.mode], h('button', { type: 'button', class: 'icon', 'aria-label': 'Hide the side panel', title: 'Hide', onclick: () => shut(true) }, icon('side'))),
      link(), backupBox(), p === 'notes' ? lessonList() : deg ? D.sideList(S.mode) : classList()),
    main, h('nav', { class: 'tabs', 'aria-label': 'Pages' }, link(true)));
  const opener = h('button', { id: 'opener', type: 'button', class: 'icon', 'aria-label': 'Show the side panel', title: 'Show', onclick: () => shut(false) }, icon('menu'));
  const head = main.querySelector('#top'); innerWidth <= 760 && head ? head.prepend(opener) : root.append(opener);
  if (side) root.querySelector('.side').scrollTop = side;
  placeReader(); scrollTo(0, y); if (keep) document.getElementById(keep)?.focus();
}
// All, BA, BIT or Classes. The page stays the same when the other part has it too.
async function switchTo(m) {
  if (m === S.mode) return; if (S.edit) await closeEdit(); setMode(m); closeDrawer();
  const p = page(); if ((p === 'fees' && m !== 'Classes') || (p === 'notes' && m === 'All')) go('today'); paint(); scrollTo(0, 0);
}
function setMode(m) { if (m === S.mode) return; S.mode = m; sessionStorage.mode = m; S.path = ''; S.tab = 'Overview'; S.read = null; S.form = null; cal.scroll = null; S.cls = localStorage['cls' + m] || (m === 'Classes' && localStorage.cls) || ''; }
const D = makeDegrees({ store, cal, S, paint, go, safely, laptop, setMode, load: (f) => load(f), openModule: (f) => { pickClass(f); closeDrawer(); if (page() !== 'notes') go('notes'); else { paint(); scrollTo(0, 0); } }, openNote: (...a) => openNote(...a), classFolder: (e) => L.studentsIn(e.title, students()).map((id) => store.data.students[id]?.folder).filter(Boolean)[0],
  head: (...a) => head(...a), searchBox: () => searchBox(), addTask: (...a) => addTask(...a), taskRow: (...a) => taskRow(...a), taskInput: (...a) => taskInput(...a), allTasks: (m) => allTasks(m), taskMode: (t) => taskMode(t), fileRow: (x) => fileRow(x), slot: () => slot(), C: () => C });
const C = makeConnect({ store, S, paint, go, laptop, out: (...a) => out(...a), info: (f) => D.info(f), added: (m) => D.added(m), openNote: (...a) => openNote(...a), recheck: () => { S.check = null; }, preview: (text, path) => render(text.replace(/^# .*\n/, ''), { path, files: new Set(store.files.map((x) => x.path)), store, zoom, onMark: () => {}, onWiki: () => {}, onTick: () => {} }) });
cal.modules = (m) => D.added(m);
cal.guess = (title) => { const t = title.toLowerCase(); for (const m of L.DEGREES) for (const x of D.added(m)) if ((x.code && t.includes(x.code.toLowerCase())) || (x.title.length > 5 && t.includes(x.title.toLowerCase()))) return x.folder; return ''; };
function shut(v) { S.shut = v; if (innerWidth > 760) localStorage.shut = v ? '1' : '0'; paint(); }
function closeDrawer() { if (innerWidth <= 760) S.shut = true; }
document.addEventListener('click', (e) => { if (innerWidth <= 760 && !S.shut && !e.target.closest('.side,#opener,dialog')) shut(true); }, true);
addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === '\\') { e.preventDefault(); shut(!S.shut); } });

function backupBox() {
  const s = store.status, w = s.waiting;
  const line = s.busy ? s.message || (laptop ? 'Backing up' : 'Updating') : s.error ? s.error : !s.ready ? (laptop ? 'GitHub is not connected yet' : 'Not connected yet') : w ? w + (w === 1 ? ' change' : ' changes') + ' waiting' : laptop ? 'Everything is backed up' : 'Everything is up to date';
  return h('div', { class: 'back', id: 'backup' }, h('div', { class: 'soft' }, laptop ? 'Last backup' : 'Last updated'), h('div', { class: 'b' }, when(s.last)), h('div', { role: 'status', class: s.error || (!s.ready) ? 'warn' : w && !s.busy ? 'amber' : 'soft' }, line),
    laptop && !s.busy && s.missing?.length > 0 && h('div', { class: 'amber' }, s.missing.join(' and ') + (s.missing.length > 1 ? ' have' : ' has') + ' no backup yet. See Settings.'),
    s.busy && s.progress != null && h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Backup', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': s.progress }, h('div', null, h('i', { style: { width: s.progress + '%' } })), h('b', null, s.progress + '%')),
    s.ready ? btn(laptop ? 'Back up to GitHub' : 'Update now', safely(async () => { await store.backup(); toast(laptop ? 'Backed up to GitHub' : 'Up to date'); }), '', { disabled: s.busy }) : btn('Connect', () => go('settings')));
}
const paintBackup = () => { document.getElementById('backup')?.replaceWith(backupBox()); };
function classList() {
  const noFolder = active().filter((s) => !s.folder);
  return [h('div', { class: 'sidehead' }, h('h3', null, 'Classes'), btn('Refresh', safely(async () => { await store.refresh(); S.notes = {}; toast(store.folders().length + ' class folders found'); }), 'bare')),
    store.folders().map((f) => h('a', { class: 'nav', href: '#notes', onclick: () => { pickClass(f); closeDrawer(); } }, nice(f))),
    noFolder.map((s) => h('div', { class: 'nav soft', style: { background: 'none' } }, s.name + ', ' + s.subject + ' (no folder yet)'))];
}
const head = (title, ...more) => h('div', { class: 'row sp' }, h('div', { id: 'top' }, h('h1', null, title)), more);

/* ================= today ================= */
function todayPage() {
  const next = cal.nextClass(), who = next ? L.studentsIn(next.title, students()) : [], folders = [...new Set(who.map((id) => store.data.students[id]?.folder).filter(Boolean))];
  const lines = folders.map((f) => { const n = S.notes[f]; if (!n) { load(f); return null; } const w = lessonsOf(f, n); return w.list.length ? nice(f) + ': ' + w.where : null; }).filter(Boolean);
  const owe = L.feeRows(store.data, today()).filter((r) => r.due > 0 && who.includes(r.student.id)).map((r) => 'Ask ' + r.student.name + ' for ' + L.rs(r.due));
  return [h('div', { class: 'row sp' }, h('div', { id: 'top' }, h('h1', null, L.longDate(today()))), searchBox()),
    h('section', { class: 'next' }, h('div', { class: 'grow', style: { flexBasis: '300px' } }, h('div', { style: { color: 'var(--herosoft)' } }, next ? 'Next class, ' + L.longDate(next.start.slice(0, 10)) + ', ' + cal.times(next) : 'Next class'), h('h2', null, next ? next.title : 'No classes coming up in your calendar'), [...lines, ...owe].map((x) => h('div', null, x))),
      next && h('div', { class: 'row' }, folders[0] && btn('Open class', () => { pickClass(folders[0]); go('notes'); }, 'go'), btn('Class done', () => classDone(next)))),
    cal.view(), tasks()];
}
function classDone(e) { const who = L.studentsIn(e.title, students()); S.form = { who, date: e.start.slice(0, 10), start: e.allDay ? '' : e.start.slice(11, 16), end: e.allDay ? '' : e.end.slice(11, 16) }; go('fees'); }
const taskMode = (t) => t.mode || (t.folder ? L.modeOf(t.folder) : 'Classes');
const allTasks = (m = S.mode) => L.live(store.data.tasks).filter((t) => m === 'All' || taskMode(t) === m).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.made || 0) - (b.made || 0));
const addTask = (text, more = {}) => store.change({ tasks: { [L.newId()]: { text, done: false, made: Date.now(), ...more } } });
const taskRow = (t, tag, mark) => h('div', { class: 'task' + (t.done ? ' done' : '') }, h('label', null, h('input', { type: 'checkbox', checked: t.done, onchange: () => store.change({ tasks: { [t.id]: { done: !t.done } } }) }), h('span', null, t.text, tag && t.folder && h('span', { class: 'soft small' }, '  ' + nice(t.folder)))), mark, h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove task: ' + t.text, onclick: () => store.change({ tasks: { [t.id]: { del: true } } }) }, icon('x', 18)));
function taskInput(id, label, list, more) {
  const input = h('input', { type: 'text', id, placeholder: label, 'aria-label': label, onkeydown: (e) => { if (e.key === 'Enter') enter(); } });
  const enter = () => { const t = input.value.trim(); if (!t) return input.focus(); if (list.some((x) => x.text.toLowerCase() === t.toLowerCase())) return toast('That is already here'); input.value = ''; addTask(t, more); document.getElementById(id)?.focus(); };
  return h('div', { class: 'row nowrap' }, input, btn('Add', enter));
}
function tasks() {
  const list = allTasks(), has = (t) => list.some((x) => x.text.toLowerCase() === t.toLowerCase()), add = (t) => addTask(t);
  const ideas = [];
  for (const r of L.feeRows(store.data, today())) if (r.due > 0) ideas.push({ text: 'Ask ' + r.student.name + ' for ' + L.rs(r.due) + ' (' + r.student.subject + ')' });
  for (const s of active()) if (!s.folder) ideas.push({ text: 'Make a notes folder for ' + s.name + ' (' + s.subject + ')' });
  const missed = cal.events.filter((e) => cal.isClass(e) && !e.allDay && e.start.slice(0, 10) >= L.addDays(today(), -14) && e.end < L.iso(new Date()) + 'T' + L.hhmm(new Date().getHours() * 60 + new Date().getMinutes()))
    .map((e) => ({ e, who: L.studentsIn(e.title, active()) })).filter((x) => x.who.length && !L.live(store.data.classes).some((c) => c.date === x.e.start.slice(0, 10) && x.who.some((w) => c.who.includes(w))));
  return h('section', { class: 'col' }, h('h2', null, 'To sort out'), h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px 28px' } },
    h('div', { class: 'col', style: { flex: '3 1 300px', minWidth: 0, gap: '8px' } }, list.map((t) => taskRow(t, true)),
      taskInput('newtask', 'Write a task', list)),
    h('div', { style: { flex: '2 1 280px', minWidth: 0 } }, missed.length > 0 && [h('h3', null, 'In your calendar, not added yet'), missed.slice(-5).map((x) => h('div', { class: 'file' }, h('div', { class: 'grow' }, x.e.title, h('div', { class: 'soft small' }, L.longDate(x.e.start.slice(0, 10)) + ', ' + cal.times(x.e))), btn('Add', () => classDone(x.e), 'bare', { 'aria-label': 'Add class: ' + x.e.title })))],
      ideas.filter((i) => !has(i.text)).length > 0 && [h('h3', { style: { marginTop: missed.length ? '16px' : 0 } }, 'Suggested for you'), ideas.filter((i) => !has(i.text)).slice(0, 5).map((i) => h('div', { class: 'file' }, h('div', { class: 'grow' }, i.text), btn('Add', () => add(i.text), 'bare', { 'aria-label': 'Add task: ' + i.text })))])));
}
function searchBox() {
  return h('form', { role: 'search', style: { flex: '0 1 340px' }, onsubmit: (e) => { e.preventDefault(); search(e.target.q.value.trim()); } }, h('input', { type: 'search', name: 'q', 'aria-label': 'Search notes, books and papers', placeholder: 'Search notes, books, papers' }));
}
async function search(q) {
  if (q.length < 2) return; const box = h('div', { class: 'col' }, 'Searching'); const d = dialog('Results for “' + q + '”', box, 'wide'), low = q.toLowerCase();
  const folders = [...(['All', 'Classes'].includes(S.mode) ? store.folders() : []), ...L.DEGREES.filter((m) => S.mode === 'All' || S.mode === m).flatMap((m) => D.added(m).map((x) => x.folder))]; for (const f of folders) await load(f, true);
  const hits = [];
  for (const [folder, files] of Object.entries(S.notes)) if (folders.includes(folder)) for (const [path, text] of Object.entries(files)) { const n = L.parseNote(text, path.split('/').pop()); for (const s of n.sections) { const body = n.lines.slice(Math.max(0, s.start), s.end), k = body.findIndex((l) => l.toLowerCase().includes(low) && !/^>? ?!\[/.test(l)); if (k >= 0) hits.push({ folder, path, i: s.i, title: s.title, line: body[k].replace(/^[#>\-*\s]+/, '').slice(0, 140) }); } }
  const files = store.files.filter((f) => !f.dir && folders.includes(L.folderOf(f.path)) && !/\/images\/|^_app\//.test(f.path) && !/\.md$/i.test(f.path) && f.path.toLowerCase().includes(low));
  box.replaceChildren(...(hits.length || files.length ? [files.length > 0 && h('div', null, h('h3', null, 'Books and papers'), files.slice(0, 20).map(fileRow)), hits.length > 0 && h('div', null, h('h3', null, 'Notes'), hits.slice(0, 60).map((x) => h('div', { class: 'file' }, h('button', { type: 'button', class: 'btn bare grow', style: { display: 'block', textAlign: 'left', padding: '4px 0' }, onclick: () => { d.close(); openNote(x.folder, x.path, x.i); } }, x.title, h('div', { class: 'soft small', style: { fontWeight: 400 } }, nice(x.folder) + ', ' + x.path.split('/').pop().replace('.md', '')), h('div', { class: 'small', style: { fontWeight: 400, color: 'var(--ink)' } }, x.line)))))].filter(Boolean) : [h('p', null, 'Nothing found.')]));
}

/* ================= notes ================= */
const loading = {};
async function load(folder, quiet) {
  if (S.notes[folder]) return S.notes[folder];
  loading[folder] ||= store.notes(folder).then((n) => { S.notes[folder] = n; }).catch((e) => { S.notes[folder] = {}; toast(e.message); }).finally(() => { delete loading[folder]; if (!quiet) paint(); });
  await loading[folder]; return S.notes[folder];
}
function pickClass(f) { const m = L.modeOf(f); setMode(m); if (S.cls !== f) { S.cls = f; localStorage[m === 'Classes' ? 'cls' : 'cls' + m] = f; S.path = ''; S.edit = null; } S.tab = 'Overview'; }
const foldersNow = () => (S.mode === 'Classes' ? store.folders() : D.added(S.mode).map((x) => x.folder));
function current() { const fs = foldersNow(); if (!fs.includes(S.cls)) S.cls = fs[0] || ''; return S.cls; }
function openNote(folder, path, i, tab = 'Notes') { pickClass(folder); S.path = path; S.sec = i; S.pageNo = 0; S.tab = tab; S.open[path] = true; if (page() !== 'notes') go('notes'); else { paint(); scrollTo(0, 0); } }
async function saveNote(path, make) {
  const folder = L.folderOf(path), was = S.notes[folder][path], text = make(was); if (text === was) return true;
  S.notes[folder][path] = text;
  try { await store.write(path, text, was); return true; }
  catch (e) { if (e.code === 409) { S.notes[folder][path] = e.text; toast('This note was just changed in Obsidian. It is loaded again, please repeat your change.', 7000); } else { S.notes[folder][path] = was; toast(e.message, 7000); } paint(); return false; }
}
async function mark(path, i, headName, on) {
  const folder = L.folderOf(path);
  for (const [p, t] of Object.entries(S.notes[folder])) if (p !== path && L.clearMark(t) !== t) await saveNote(p, L.clearMark);
  await saveNote(path, (t) => on ? L.setMark(t, i, headName, path.split('/').pop()) : L.clearMark(t)); paint();
}
const tick = async (path, list, on) => { const n = path.split('/').pop(); const wait = saveNote(path, (t) => list.reduce((x, i) => L.setTaught(x, i, on, n), t)); paint(); await wait; };

const lessonsOf = (f, files = S.notes[f]) => L.lessons(files, store.data.plans?.[f]);
// Move a lesson to another term, or up and down inside its term.
function moveLesson(f, l, term, step = 0) {
  const all = lessonsOf(f), terms = store.data.plans[f].terms.map((t, i) => ({ ...t, files: all.list.filter((x) => x.term === i).map((x) => x.path) }));
  if (step) { const a = terms[l.term].files, i = a.indexOf(l.path), j = i + step; if (j < 0 || j >= a.length || all.list.find((x) => x.path === a[j]).plan) return; [a[i], a[j]] = [a[j], a[i]]; }
  else { terms[l.term].files = terms[l.term].files.filter((p) => p !== l.path); terms[term].files.push(l.path); S.folds[f + term] = true; }
  store.change({ plans: { [f]: { terms } } }).then(paint, (e) => toast(e.message)); paint();
}
function termTools(f, l) {
  const terms = store.data.plans?.[f]?.terms; if (!terms?.length) return null; const s = h('select', { 'aria-label': 'Term for ' + l.name, onchange: (e) => moveLesson(f, l, Number(e.target.value)) }, terms.map((t, i) => h('option', { value: i }, t.name))); s.value = l.term;
  return h('div', { class: 'row nowrap', style: { gap: '4px', padding: '4px 0' } }, s, h('button', { type: 'button', class: 'icon', title: 'Teach earlier', 'aria-label': 'Move ' + l.name + ' up', onclick: () => moveLesson(f, l, l.term, -1) }, '↑'), h('button', { type: 'button', class: 'icon', title: 'Teach later', 'aria-label': 'Move ' + l.name + ' down', onclick: () => moveLesson(f, l, l.term, 1) }, '↓'));
}
function lessonList() {
  const deg = S.mode !== 'Classes', DONE = deg ? 'Done' : 'Taught', f = current(); if (!f) return deg ? D.sideList(S.mode) : null; if (!S.notes[f]) { load(f); return h('div', { class: 'grp' }, 'Opening notes'); }
  const all = lessonsOf(f), out = [h('div', { style: { padding: '12px 0 4px' } }, field(deg ? 'Module' : 'Class', (() => { const s = h('select', { onchange: (e) => { pickClass(e.target.value); paint(); } }, foldersNow().map((x) => h('option', { value: x }, nice(x)))); s.value = f; return s; })()))];
  let group = null; if (!S.path && all.current) { S.path = (all.stopped || all.current).path; S.sec = all.stopped ? all.stopped.marked.i : all.next.i; S.open[S.path] = true; }
  if (!all.list.length) out.push(h('div', { class: 'grp' }, deg ? 'No lessons yet' : 'No notes in 3-notes yet. Make them in the class chat, then press Refresh.'));
  const terms = store.data.plans?.[f]?.terms, isOpen = (i) => S.folds[f + i] ?? (all.current ? all.current.term === i : true), heads = new Set();
  const termHead = (i) => { const ls = all.list.filter((x) => x.term === i && !x.plan), n = ls.filter((x) => x.done).length; heads.add(i); out.push(h('button', { type: 'button', class: 'term' + (isOpen(i) ? ' open' : ''), 'aria-expanded': String(isOpen(i)), onclick: () => { S.folds[f + i] = !isOpen(i); paint(); } }, icon('chev', 16), h('span', { class: 'grow' }, terms[i].name), h('small', { class: ls.length && n === ls.length ? 'lit' : 'soft' }, !ls.length ? 'Not set yet' : n === ls.length ? 'Done' : n + ' of ' + ls.length + ' done'))); };
  for (const l of [...all.list, null]) {
    if (terms) for (let i = 0; i <= (l ? l.term : terms.length - 1); i++) if (!heads.has(i)) termHead(i);
    if (!l) break;
    if (terms) { if (!isOpen(l.term)) continue; } else if (l.group !== group) { group = l.group; if (group) out.push(h('div', { class: 'grp' }, group)); }
    const open = !!S.open[l.path], now = l === all.current, state = l.done ? 'Done' : l.partly ? 'Partly done' : now ? 'Next' : '';
    if (l.plan) { out.push(h('button', { type: 'button', class: 'les' + (S.path === l.path ? ' now' : ''), onclick: () => { openNote(f, l.path, 0); closeDrawer(); paint(); } }, h('span', { class: 'grow', style: { paddingLeft: '24px' } }, 'Lesson plan'))); continue; }
    const row = (s) => { const here = !!s.mark, shown = S.path === l.path && S.sec === s.i && S.tab === 'Notes', next = !here && now && s === all.next && !all.stopped;
      return h('div', { class: 'pt' + (here ? ' here' : shown ? ' shown' : '') + (shown ? ' shown' : '') }, s.extra ? h('span', { style: { width: '38px' } }) : h('label', null, h('input', { type: 'checkbox', checked: s.taught, 'aria-label': DONE + ': ' + s.title, onchange: () => tick(l.path, [s.i], !s.taught) })),
        h('button', { type: 'button', class: 't', onclick: () => { closeDrawer(); openNote(f, l.path, s.i); } }, h('span', { class: s.extra && 'soft' }, s.title), s.covered && h('small', { class: 'soft' }, 'Taught in ' + s.covered), here ? h('small', { class: 'amber' }, 'Stopped here' + (s.mark.head ? ': ' + s.mark.head : '')) : next && h('small', { class: 'lit' }, 'Next')),
        h('button', { type: 'button', class: 'icon', style: { width: '38px', color: here ? 'var(--amber)' : '' }, 'aria-pressed': String(here), 'aria-label': 'Bookmark: stopped at ' + s.title, onclick: () => mark(l.path, s.i, '', !here) }, icon('mark', 17, here))); };
    out.push(h('div', null, h('button', { type: 'button', class: 'les' + (now ? ' now' : '') + (open ? ' open' : ''), 'aria-expanded': String(open), onclick: () => { S.open[l.path] = !open; paint(); } }, icon('chev', 16), h('span', { class: 'grow' }, l.name, state && h('small', { class: l.partly ? 'amber' : '' }, state))),
      open && h('div', { style: { padding: '2px 0 8px 6px' } }, l.note.sections.map(row), termTools(f, l), btn(l.done ? 'Mark lesson not done' : 'Mark whole lesson done', () => tick(l.path, l.parts.map((s) => s.i), !l.done), 'bare small'))));
  }
  if (deg) out.push(btn('New lesson', () => D.newLesson(f), 'bare small'));
  return out;
}
function notesPage() {
  const deg = S.mode !== 'Classes', f = current(); if (!f && deg) return [head('Notes and lessons'), h('p', null, laptop ? 'No modules here yet. Add the first one.' : 'No modules here yet. Add them on the laptop, then press Update now.'), laptop && h('div', null, btn('Add a module', () => D.addModule(S.mode), 'go'))]; if (!f) return [head('Notes and lessons'), h('p', null, laptop ? 'No class folders found in ' + store.settings.root : 'No classes here yet. Connect in Settings, or press Update now.')];
  if (!S.notes[f]) { load(f); return head(nice(f)); }
  const all = lessonsOf(f), who = students().filter((s) => s.folder === f).map((s) => s.name);
  const tabs = deg ? TABS : ['Overview', 'Notes', 'Books', 'Revision papers', 'Class log'], m = deg && D.info(f); if (!tabs.includes(S.tab)) S.tab = 'Overview';
  return [h('div', { class: 'row sp end' }, h('div', null, h('div', { id: 'top' }, h('h1', null, nice(f))), h('div', { class: 'soft' }, (deg ? [m.code || m.year + ', ' + m.semester.toLowerCase(), all.list.length && all.where] : [who.join(' and '), all.where]).filter(Boolean).join('. '))),
    h('div', { class: 'seg' }, tabs.map((t) => h('button', { type: 'button', 'aria-pressed': String(S.tab === t), onclick: () => { S.tab = t; paint(); } }, t)))),
  S.tab === 'Overview' ? (deg && D.empty(f) ? D.start(f) : [deg && C.cards(f), overview(f, all)]) : S.tab === 'Notes' ? noteView(f) : deg ? D.tab(f, S.tab) : S.tab === 'Books' ? filesView(f, (p) => !/\/(images|4-revision)\//.test(p) && p.split('/').length > 2 && !/\.md$/i.test(p), '2-resources', 'No books or files yet.') : S.tab === 'Revision papers' ? filesView(f, (p) => p.startsWith(f + '/4-revision/'), '4-revision', 'No revision papers yet. Papers saved in the 4-revision folder show here with their answer sheets.') : logView(f)];
}
const zoom = (src, alt) => { const z = h('div', { class: 'zoom', role: 'dialog', 'aria-label': alt || 'Picture', onclick: () => z.remove() }, h('img', { src, alt: alt || '' }), h('button', { type: 'button', class: 'icon', 'aria-label': 'Close' }, icon('x'))); document.body.append(z); z.querySelector('button').focus(); z.onkeydown = (e) => { if (e.key === 'Escape') z.remove(); }; };

const findPicture = (note, src, files) => { const p = resolve(note, decodeURI(src), files); return p && files.has(p) ? p : null; };
// The bar between the note and the book pages: drag it, use the arrow keys, or double-click to reset.
function splitPair(left, right) {
  const start = 55, clamp = (n) => Math.min(75, Math.max(25, n)); let at = clamp(Number(localStorage.split) || start);
  const set = (n, keep) => { at = clamp(n); pair.style.setProperty('--left', at + '%'); bar.setAttribute('aria-valuenow', Math.round(at)); if (keep) try { localStorage.split = at; } catch {} };
  const bar = h('div', { class: 'split', role: 'separator', tabindex: 0, id: 'split', 'aria-orientation': 'vertical', 'aria-label': 'Resize the note and the book pages', 'aria-valuemin': 25, 'aria-valuemax': 75, title: 'Drag to resize. Double-click to reset.',
    onpointerdown: (e) => { if (e.button) return; e.preventDefault(); bar.setPointerCapture(e.pointerId); pair.classList.add('moving'); },
    onpointermove: (e) => { if (!pair.classList.contains('moving')) return; const r = pair.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100); },
    onpointerup: () => stop(), onpointercancel: () => stop(), onlostpointercapture: () => stop(), ondblclick: () => set(start, true),
    onkeydown: (e) => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (d) { e.preventDefault(); set(at + d, true); } else if (e.key === 'Home') { e.preventDefault(); set(start, true); } } }, h('i'));
  const stop = () => { if (pair.classList.contains('moving')) { pair.classList.remove('moving'); set(at, true); } };
  const pair = h('div', { class: 'pair can-split' }, left, bar, right); set(at); return pair;
}
function noteView(f) {
  const all = lessonsOf(f); if (!S.path || !S.notes[f][S.path]) { if (!all.list.length) return S.mode === 'Classes' ? h('div', { class: 'card' }, 'No notes yet for this class.') : h('div', { class: 'card col' }, h('p', null, 'No lessons yet for this module. Lessons you make in Obsidian, in its 3-notes folder, show here too.'), h('div', null, btn('New lesson', () => D.newLesson(f), 'go'))); if (!S.path) lessonList(); if (!S.notes[f][S.path]) { S.path = all.list[0].path; S.sec = 0; } }
  const path = S.path, name = path.split('/').pop(), text = S.notes[f][path], note = L.parseNote(text, name), sec = note.sections[S.sec] || note.sections[S.sec = 0];
  const body = L.sectionText(text, sec.i, name), { pages, rest } = bookPages(sec.start >= 0 ? body.split('\n').slice(1).join('\n') : body), here = !!sec.mark, files = new Set(store.files.map((x) => x.path));
  const wiki = (t) => { let [file, sub] = t.split('#'); const to = file ? Object.keys(S.notes[f]).find((p) => p.split('/').pop().replace(/\.md$/, '').toLowerCase() === file.split('/').pop().toLowerCase()) : path; if (!to) return toast('That note was not found'); const n = L.parseNote(S.notes[f][to], to.split('/').pop()), s = sub && n.sections.find((x) => x.title.toLowerCase() === sub.toLowerCase()); openNote(f, to, s ? s.i : 0); };
  const k = note.sections.indexOf(sec), step = (d) => { const s = note.sections[k + d]; return s && btn([d < 0 && icon('left', 16), h('span', null, s.title), d > 0 && icon('right', 16)], () => openNote(f, path, s.i), 'small'); };
  const art = h('article', { class: 'card' }, h('div', { class: 'row sp' }, h('h2', { style: { fontSize: '23px' } }, sec.title), h('div', { class: 'row', style: { gap: '8px' } },
      S.edit ? null : btn(here ? 'Remove bookmark' : 'Bookmark here', () => mark(path, sec.i, '', !here), here ? 'on' : ''), S.edit ? btn('Done', closeEdit, 'go') : btn('Edit', () => { S.edit = { path, i: sec.i, whole: false, text: body, state: '' }; paint(); }),
      laptop && !S.edit && btn('Open in Obsidian', safely(() => obsidian(path))))),
    h('div', { class: 'soft small', id: 'savestate', role: 'status' }, S.edit ? S.edit.state || 'This is the same file Obsidian uses. It saves as you type.' : name),
    S.edit ? editor() : [!sec.extra && !L.parseNote(text, name).sections.every((s) => s.start < 0) && h('label', { class: 'row', style: { minHeight: '44px', fontWeight: 700, cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: sec.taught, onchange: () => tick(path, [sec.i], !sec.taught) }), S.mode === 'Classes' ? 'Taught' : 'Done'),
      render(rest, { path, files, store, zoom, mark: sec.mark, onWiki: wiki, onMark: (hd) => mark(path, sec.i, hd, !(sec.mark && sec.mark.head === hd)), onTick: (line) => saveNote(path, (t) => L.toggleBox(t, sec.i, line + (sec.start >= 0 ? 1 : 0), name)) }),
      h('div', { class: 'row sp', style: { marginTop: '24px' } }, step(-1) || h('span'), step(1))]);
  const pics = pages.map((p) => ({ path: findPicture(path, p, files), num: Number((/p0*(\d+)\.\w+$/.exec(p) || [])[1]) })).filter((p) => p.path);
  if (!pics.length && S.mode !== 'Classes') {
    const b = D.beside(f, path), open = () => reader().open('p:' + b.path, b.path.split('/').pop(), [{ path: b.path }]); if (!b) return h('div', { class: 'pair' }, art);
    if (!b.path) return h('div', { class: 'col' }, h('div', { style: { maxWidth: '360px' } }, b.el), art);
    if (innerWidth <= 1050) return h('div', { class: 'col' }, b.el, h('div', null, btn('Open it', () => { reader(); S.read = { kind: 'full' }; paint(); open(); reader().full(true); }, 'go')), art, S.read?.kind === 'full' && slot());
    open(); return splitPair(art, h('aside', { class: 'col' }, b.el, slot()));
  }
  if (!pics.length) return h('div', { class: 'pair' }, art);
  const nums = pics.map((p) => p.num).filter(Boolean), label = nums.length ? 'Book page ' + nums[0] + (nums.length > 1 ? ' to ' + nums.at(-1) : '') : 'Book pages', show = () => reader().open('s:' + path + '#' + sec.i + ':' + pics.length, label, pics);
  if (innerWidth <= 1050) return h('div', { class: 'col' }, h('div', null, btn(label, () => { reader(); S.read = { kind: 'full' }; paint(); show(); reader().full(true); }, 'go')), art, S.read?.kind === 'full' && slot());
  show(); return splitPair(art, h('aside', null, slot()));
}
function editor() {
  const E = S.edit, box = h('textarea', { class: 'edit', id: 'editbox', value: E.text, spellcheck: 'false', 'aria-label': 'Note text' });
  const put = (a, z, line) => { const t = box.value, one = line ? t.lastIndexOf('\n', box.selectionStart - 1) + 1 : box.selectionStart, end = box.selectionEnd, sel = t.slice(one, end); box.focus(); box.setSelectionRange(one, end); const add = a + (sel || (z ? 'text' : '')) + z; if (!document.execCommand('insertText', false, add)) { box.setRangeText(add, one, end); } box.setSelectionRange(one + a.length, one + add.length - z.length); typed(); };
  const typed = () => { E.text = box.value; say('Not saved yet'); clearTimeout(E.timer); E.timer = setTimeout(saveEdit, 900); };
  box.addEventListener('input', typed);
  box.addEventListener('paste', async (e) => { const file = [...e.clipboardData.files].find((x) => /^image\//.test(x.type)); if (!file) return; e.preventDefault(); try { const dir = E.path.split('/3-notes/')[0] + '/3-notes/', up = E.path.slice(dir.length).split('/').length - 1, r = await store.upload(dir + 'images/pasted-' + L.iso(new Date()) + '.' + (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg'), file); put('![](' + '../'.repeat(up) + r.path.slice(dir.length) + ')', '', false); } catch (x) { toast(x.message); } });
  const tools = [['Bold', '**', '**'], ['Heading', '### ', '', 1], ['List', '- ', '', 1], ['Tick box', '- [ ] ', '', 1], ['Mistakes box', '> [!warning] Common mistakes\n> - ', '', 1], ['Hidden answers', '> [!success]- Answers\n> 1. ', '', 1]];
  return h('div', { class: 'col', style: { marginTop: '10px' } }, h('div', { class: 'row', style: { gap: '6px' }, role: 'toolbar', 'aria-label': 'Formatting' }, tools.map(([n, a, z, l]) => h('button', { type: 'button', class: 'btn small', onmousedown: (e) => e.preventDefault(), onclick: () => put(a, z, l) }, n)),
    h('label', { class: 'row small', style: { minHeight: '44px' } }, h('input', { type: 'checkbox', checked: E.whole, onchange: async () => { await saveEdit(); const t = S.notes[L.folderOf(E.path)][E.path]; E.whole = !E.whole; E.text = E.whole ? t : L.sectionText(t, E.i, E.path.split('/').pop()); paint(); } }), 'Whole file')), box);
}
const say = (t) => { S.edit && (S.edit.state = t); const el = document.getElementById('savestate'); if (el) el.textContent = t; };
async function saveEdit() {
  const E = S.edit; if (!E) return; clearTimeout(E.timer); const text = E.text, name = E.path.split('/').pop(), folder = L.folderOf(E.path);
  const part = (t) => E.whole ? t : L.sectionText(t, E.i, name), put = (t) => E.whole ? text : L.replaceSection(t, E.i, text, name);
  if (E.saved === text || (E.saved === undefined && part(S.notes[folder][E.path]) === text)) return;
  for (let i = 0; i < 3; i++) {
    const was = S.notes[folder][E.path], next = put(was);
    try { await store.write(E.path, next, was); S.notes[folder][E.path] = next; E.saved = text; return say('Saved to ' + name); }
    catch (e) {
      if (e.code !== 409) return say('Not saved: ' + e.message);
      S.notes[folder][E.path] = e.text; if (part(e.text) === part(was)) continue; // only another part of the file changed: put this part in the new file
      const copy = E.path.replace(/\.md$/, ' (my copy ' + new Date().toTimeString().slice(0, 5).replace(':', '.') + ').md');
      await store.write(copy, text, undefined); S.notes[folder][copy] = text; S.edit = null; toast('This part was also changed in Obsidian. Your text is safe in “' + copy.split('/').pop() + '”.', 12000); return paint();
    }
  }
}
async function closeEdit() { await saveEdit(); S.edit = null; paint(); }

async function obsidian(path) {
  const r = await store.api('POST', 'obsidian', { path }); if (r.url) location.href = r.url; if (r.known) return;
  dialog('Add this folder to Obsidian once', h('div', { class: 'col' }, h('p', null, 'Obsidian does not know this folder yet, so it cannot open these notes.'), h('ol', { class: 'steps' },
    h('li', null, h('div', null, 'Copy the folder address.', btn('Copy the address', async () => { await navigator.clipboard.writeText(r.root); toast('Copied'); }))),
    h('li', null, h('div', null, 'In Obsidian, click the vault name at the bottom left, then Manage vaults.')),
    h('li', null, h('div', null, 'Next to “Open folder as vault” press Open, paste the address at the top, press Enter, then Select folder.')),
    h('li', null, h('div', null, 'Come back here and press Open in Obsidian again.')))));
}
// One reader for everything. It lives in one place and is moved, never made again, so nothing reloads while you draw.
let theReader, park; const slot = () => h('div', { class: 'slot' });
const reader = () => { theReader ||= makeReader(store, { onFullEnd: () => { if (S.read?.kind === 'full') S.read = null; if (S.wait) S.wait = false; paint(); } }); theReader.theme(S.mode); return theReader; };
function placeReader() {
  if (!theReader) return; if (!park) { park = h('div', { id: 'park', 'aria-hidden': 'true' }); document.body.append(park); }
  const to = root.querySelector('.slot') || park, el = theReader.el; if (el.parentNode === to) return;
  if (el.isConnected && to.moveBefore) to.moveBefore(el, null); else to.append(el);
}
function showPdf(path) {
  reader();
  document.querySelectorAll('dialog').forEach((d) => d.close()); const f = L.folderOf(path), small = innerWidth <= 1050, name = path.split('/').pop();
  pickClass(f); S.tab = L.modeOf(f) !== 'Classes' ? (/^5-/.test(path.slice(f.length + 1)) ? 'Past papers' : /^6-/.test(path.slice(f.length + 1)) ? 'Assignments' : path.includes('/7-resources/notebooklm/') ? 'NotebookLM' : 'Files') : path.startsWith(f + '/4-revision/') ? 'Revision papers' : 'Books'; S.read = { kind: small ? 'full' : 'pdf', path }; if (page() !== 'notes') go('notes'); else paint();
  reader().open('p:' + path, name, [{ path }], { buttons: small ? [] : [laptop && btn('Open in PDF app', safely(() => store.api('POST', 'open', { path })), 'small'), btn('Close', () => { theReader.flush(); S.read = null; paint(); }, 'small')].filter(Boolean) });
  if (small) reader().full(true); else setTimeout(() => theReader.el.scrollIntoView({ block: 'start' }), 60);
}
function nextFor(f) {
  const now = L.iso(new Date()) + 'T' + L.hhmm(new Date().getHours() * 60 + new Date().getMinutes()), ids = students().filter((s) => s.folder === f).map((s) => s.id);
  return cal.events.filter((e) => cal.isClass(e) && !e.allDay && e.end > now && L.studentsIn(e.title, students()).some((i) => ids.includes(i))).sort((a, b) => a.start.localeCompare(b.start))[0];
}
function readLog(f) {
  const path = f + '/progress.md'; if (S.log?.path !== path) { S.log = { path, text: null }; store.read(path).then((t) => { S.log = { path, text: t }; paint(); }).catch(() => { S.log = { path, text: '' }; paint(); }); } return S.log.text;
}
function overview(f, all) {
  const deg = S.mode !== 'Classes', e = deg ? D.lecture(f) : nextFor(f), last = deg ? null : L.lastLog(readLog(f)), mine = allTasks().filter((t) => t.folder === f), plan = store.data.plans?.[f] || {}, files = S.notes[f];
  const ahead = all.list.filter((l) => !l.plan).flatMap((l) => l.parts.filter((s) => !s.taught || s.mark).map((s) => ({ l, s }))), start = Math.max(0, ahead.findIndex((x) => all.stopped ? x.s.mark : x.l === all.current)), teach = ahead.slice(start, start + 4);
  const pagesOf = (x) => { const n = bookPages(L.sectionText(files[x.l.path], x.s.i, x.l.path.split('/').pop())).pages.map((p) => Number((/p0*(\d+)\.\w+$/.exec(p) || [])[1])).filter(Boolean); return n.length ? 'Book page ' + n[0] + (n.length > 1 ? ' to ' + n.at(-1) : '') : ''; };
  const owe = L.feeRows(store.data, today()).filter((r) => r.due > 0 && r.student.folder === f);
  const has = (t) => mine.some((x) => x.text === t), ideas = [teach[0] && 'Read through ' + teach[0].s.title + (pagesOf(teach[0]) ? ' (' + pagesOf(teach[0]).toLowerCase() + ')' : ''), last?.homework && 'Check homework: ' + last.homework, teach[0] && 'Make practice questions for ' + teach[0].s.title].filter((t) => t && !has(t));
  const box = (kind, title, label) => { const list = mine.filter((t) => (t.kind || 'todo') === kind); return h('section', { class: 'card col', style: { flex: '1 1 300px', gap: '8px' } }, h('div', { class: 'row sp' }, h('h2', null, title), list.some((t) => t.done) && btn('Clear done', () => store.change({ tasks: Object.fromEntries(list.filter((t) => t.done).map((t) => [t.id, { del: true }])) }), 'bare small')), list.map((t) => taskRow(t)), taskInput('add-' + kind, label, list, { folder: f, kind }),
    kind === 'prepare' && ideas.length > 0 && h('div', null, h('h3', { style: { marginTop: '10px' } }, 'Suggested'), ideas.map((t) => h('div', { class: 'file' }, h('div', { class: 'grow' }, t), btn('Add', () => addTask(t, { folder: f, kind }), 'bare', { 'aria-label': 'Add: ' + t }))))); };
  let timer; const note = h('textarea', { id: 'plannote', class: 'plan', 'aria-label': deg ? 'Notes for the next lecture' : 'Notes for the next class', placeholder: deg ? 'Anything to remember or ask' : 'Anything to remember for the next class', value: plan.note || '', oninput: () => { said.textContent = 'Not saved yet'; clearTimeout(timer); timer = setTimeout(save, 700); }, onblur: () => save() });
  const said = h('span', { class: 'soft small', role: 'status' }), save = async () => { clearTimeout(timer); if (note.value === (store.data.plans?.[f]?.note || '')) { said.textContent = ''; return; } await store.change({ plans: { [f]: { note: note.value } } }); said.textContent = 'Saved'; };
  return h('div', { class: 'col' },
    h('section', { class: 'next' }, h('div', { class: 'grow' }, h('div', { style: { color: 'var(--herosoft)' } }, deg ? 'Next lecture' : 'Next class'), h('h2', null, e ? L.longDate(e.start.slice(0, 10)) + ', ' + cal.times(e) : 'None in your calendar yet'), h('div', null, all.where), owe.map((r) => h('div', null, 'Ask ' + r.student.name + ' for ' + L.rs(r.due)))), !deg && e && h('div', { class: 'row' }, btn('Class done', () => classDone(e)))),
    h('div', { class: 'row', style: { alignItems: 'stretch', gap: '20px' } },
      h('section', { class: 'card', style: { flex: '1 1 300px' } }, h('h2', null, deg ? 'What to study next' : 'What to teach next'), teach.length ? teach.map((x) => h('div', { class: 'file' }, h('div', { class: 'grow' }, h('b', null, x.s.title), h('div', { class: 'soft small' }, [x.l.name, x.s.mark && 'Stopped here' + (x.s.mark.head ? ': ' + x.s.mark.head : ''), pagesOf(x)].filter(Boolean).join('. '))), btn('Open', () => openNote(f, x.l.path, x.s.i), '', { 'aria-label': 'Open ' + x.s.title }))) : h('p', { class: 'soft' }, all.list.length ? deg ? 'Every lesson is done.' : 'Every lesson is marked taught.' : deg ? 'No lessons yet. Make the first one in the Notes tab.' : 'No lesson notes yet. Write what to teach in the notes below.')),
      deg ? D.dueCard(f) : h('section', { class: 'card', style: { flex: '1 1 300px' } }, h('h2', null, 'Last class'), last ? [h('p', null, h('b', null, last.date)), last.pages && h('p', null, 'Pages: ' + last.pages), last.did && h('p', null, 'Did: ' + last.did), last.homework && h('p', null, 'Homework: ' + last.homework)] : h('p', { class: 'soft' }, 'Nothing in the class log yet.'), btn('Write in the class log', () => { S.tab = 'Class log'; paint(); }, 'bare small'))),
    h('div', { class: 'row', style: { alignItems: 'stretch', gap: '20px' } }, box('prepare', 'To prepare', 'Something to prepare'), box('todo', 'To do', 'Something to do')),
    h('section', { class: 'card col' }, h('div', { class: 'row sp' }, h('h2', null, deg ? 'Notes for the next lecture' : 'Notes for the next class'), said), note));
}
function fileRow(f) {
  const name = f.path.split('/').pop(), size = f.size > 1e6 ? Math.round(f.size / 1e6) + ' MB' : Math.max(1, Math.round((f.size || 0) / 1e3)) + ' KB', web = /\.(pdf|png|jpe?g|webp|gif|mp4|mp3)$/i.test(name);
  const pdf = /\.pdf$/i.test(name) && f.size < 6e7, open = safely(async () => {
    if (pdf) return showPdf(f.path);
    if (laptop && !web) { await store.api('POST', 'open', { path: f.path }); return toast('Opening ' + name); }
    const w = web && laptop ? window.open('about:blank') : null; if (!laptop) toast('Opening ' + name, 60000); const u = await store.url(f.path); if (w) return void (w.location = u);
    document.querySelector('.toast')?.remove(); const a = h('a', { href: u, target: '_blank', ...(web ? {} : { download: name }) }); document.body.append(a); a.click(); a.remove();
  });
  return h('div', { class: 'file' }, h('div', { class: 'grow' }, h('div', { class: 'b', style: { overflowWrap: 'anywhere' } }, name), h('div', { class: 'soft small' }, f.path.slice(L.folderOf(f.path).length + 1).split('/').slice(0, -1).join(' / ') + (f.size ? ', ' + size : ''))), btn(pdf ? 'Preview' : 'Open', open, '', { 'aria-label': (pdf ? 'Preview ' : 'Open ') + name }));
}
function filesView(f, keep, to, empty) {
  const list = store.under(f).filter((x) => keep(x.path)).sort((a, b) => L.byName(a.path, b.path)), folder = h('select', { 'aria-label': 'Save in' }, ['1-textbook', '1-workbook', '2-resources', '3-notes', '4-revision'].map((x) => h('option', { value: x }, x))); folder.value = to;
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: safely(async () => { for (const x of input.files) { toast('Adding ' + x.name, 60000); await store.upload(f + '/' + folder.value + '/' + x.name.replace(/[\\/:*?"<>|]/g, '-'), x); } toast('Added'); await (laptop && store.refresh()); paint(); }) });
  return h('div', { class: 'col' }, S.read?.path && list.some((x) => x.path === S.read.path) && slot(), h('section', { class: 'card' }, list.length ? list.map(fileRow) : h('p', { class: 'soft' }, empty), h('div', { class: 'row', style: { marginTop: '14px' } }, btn('Add files', () => input.click(), 'go'), h('span', { class: 'soft' }, 'to'), h('div', { style: { width: '170px' } }, folder), input, laptop && btn('Open the folder', safely(() => store.api('POST', 'open', { path: f }))))));
}
function logForm(f, preset = {}) {
  const v = { date: L.longDate(preset.date || today()), pages: '', did: '', homework: '', book: '' };
  const inp = (k, label, ph) => h('div', { style: { flex: '1 1 200px' } }, field(label, h('input', { type: 'text', value: v[k], placeholder: ph, oninput: (e) => { v[k] = e.target.value; } })));
  return { v, el: h('div', { class: 'row end' }, inp('pages', 'Pages', '36 to 38'), inp('did', 'What you did', 'Keyboard groups'), inp('homework', 'Homework', 'Workbook page 22')) };
}
async function addLog(folder, v) {
  const path = folder + '/progress.md'; let was; try { was = await store.read(path); } catch { was = undefined; }
  await store.write(path, L.addToLog(was || '# Progress - ' + folder + '\n', v), was); delete S.log;
}
function logView(f) {
  const path = f + '/progress.md', files = new Set(store.files.map((x) => x.path)); readLog(f);
  const form = logForm(f);
  return h('section', { class: 'col' }, h('div', { class: 'card col' }, h('h2', null, 'Add today’s class'), form.el, h('div', null, btn('Add to the log', safely(async () => { if (!form.v.pages && !form.v.did) return toast('Write the pages or what you did'); await addLog(f, form.v); toast('Added to the class log'); paint(); }), 'go'))),
    S.log.text ? h('div', { class: 'card' }, render(S.log.text.replace(/^# .*\n/, ''), { path, files, store, zoom, onMark: () => {}, onWiki: () => {}, onTick: () => {} })) : null);
}

/* ================= fees ================= */
const blank = () => ({ who: [], date: today(), start: '08:00', end: '09:30', note: '', menu: false });
function feesPage() {
  const F = (S.form = { ...blank(), ...S.form }), rows = L.feeRows(store.data, today()).filter((r) => !r.coming), pays = L.payments(store.data), all = students(), total = rows.reduce((n, r) => n + r.due, 0);
  const later = L.feeRows(store.data, today()).filter((r) => r.coming).map((r) => r.student.name + ' (' + r.student.subject + ')');
  const names = (ids) => { const list = ids.map((id) => store.data.students[id]).filter(Boolean), same = list.every((s) => s.subject === list[0].subject && s.grade === list[0].grade); const j = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1); return same ? j(list.map((s) => s.name)) + ', ' + L.studentName(list[0]).split(', ').slice(1).join(', ') : j(list.map((s) => s.name + ' (' + s.subject + ')')); };
  const choose = (id) => {
    const on = F.who.includes(id); F.who = on ? F.who.filter((x) => x !== id) : [...F.who, id]; const s = store.data.students[id];
    if (!on && F.who.length === 1 && s.start) { F.start = s.start; F.end = s.end; } F.note = ''; paint();
  };
  const add = safely(async () => {
    const clash = L.live(store.data.classes).find((c) => c.date === F.date && c.start < F.end && c.end > F.start && c.who.some((i) => F.who.includes(i)));
    F.note = !F.who.length ? 'Pick a student first' : !F.date ? 'Pick a date' : !(F.start && F.end > F.start) ? 'The end must be after the start' : clash ? names(clash.who.filter((i) => F.who.includes(i))) + ' already has a class then' : ''; if (F.note) return paint();
    const text = 'Added: ' + names(F.who) + ', ' + L.longDate(F.date), folders = [...new Set(F.who.map((i) => store.data.students[i].folder).filter(Boolean))], log = F.log;
    await store.change({ classes: { [L.newId()]: { date: F.date, start: F.start, end: F.end, who: [...F.who].sort() } } });
    if (log && (log.pages || log.did || log.homework)) { for (const f of folders) await addLog(f, { ...log, date: L.longDate(F.date) }); if (!folders.length) toast('Class added. There is no notes folder for the class log yet.'); }
    S.form = { ...blank(), date: F.date }; toast(text); paint();
  });
  const pay = (r, c, on) => ({ [L.payKey(c.id, r.student.id)]: on ? { on: today(), amount: L.eachClass(r.student), del: false } : { del: true } });
  const inp = (k, label, type) => field(label, h('input', { type, id: 'f-' + k, value: F[k], style: { minWidth: '140px' }, onchange: (e) => { F[k] = e.target.value; } }));
  const log = F.log ||= { pages: '', did: '', homework: '' };
  return [head('Attendance and fees', h('div', { style: { fontSize: '18px' } }, 'To pay so far: ', h('b', { class: total ? 'warn' : '' }, L.rs(total)))),
    h('section', { class: 'card col', style: { overflow: 'visible' } }, h('h2', null, 'Add a class'),
      h('div', { class: 'row end' }, h('div', { class: 'pick', style: { flex: '1 1 300px' } }, h('div', { class: 'soft small', style: { marginBottom: '4px' } }, 'Students and classes'), h('button', { type: 'button', id: 'pick', 'aria-expanded': String(F.menu), onclick: () => { F.menu = !F.menu; paint(); } }, h('span', null, F.who.length ? names(F.who) : 'Select one or more'), icon('down', 16)),
        F.menu && h('div', { class: 'menu', style: { top: '76px' } }, all.map((s) => h('label', { class: F.who.includes(s.id) ? 'on' : '' }, h('input', { type: 'checkbox', checked: F.who.includes(s.id), onchange: () => choose(s.id) }), L.studentName(s))), h('button', { type: 'button', class: 'btn go', style: { width: '100%', marginTop: '6px' }, onclick: () => { F.menu = false; paint(); } }, 'Done'))),
        inp('date', 'Date', 'date'), inp('start', 'Starts', 'time'), inp('end', 'Ends', 'time'), btn('Add class', add, 'go')),
      h('details', { open: !!F.logOpen, ontoggle: (e) => { F.logOpen = e.target.open; } }, h('summary', { class: 'lit', style: { cursor: 'pointer', minHeight: '32px' } }, 'Also write what you did in the class log'), h('div', { class: 'row', style: { marginTop: '8px' } }, [['pages', 'Pages', '36 to 38'], ['did', 'What you did', 'Keyboard groups'], ['homework', 'Homework', 'Workbook page 22']].map(([k, l, p]) => h('div', { style: { flex: '1 1 180px' } }, field(l, h('input', { type: 'text', id: 'l-' + k, value: log[k], placeholder: p, oninput: (e) => { log[k] = e.target.value; } })))))),
      F.note && h('div', { class: 'warn small', role: 'alert' }, F.note)),
    h('section', { class: 'col' }, h('div', { class: 'row sp' }, h('h2', null, 'Classes and fees'), btn('Students and fees', studentsBox)), h('div', { class: 'soft' }, 'New classes start red, not paid. Click a box to turn it green when it is paid. Click again to change it back. Coming classes count from their date.'),
      h('div', { class: 'card', style: { padding: 0, overflowX: 'auto' } }, h('table', { class: 'fees' }, h('thead', null, h('tr', null, ['Student', 'Classes, click when paid', 'Fee', 'To pay so far', 'Paid?'].map((t, i) => h('th', { scope: 'col', style: { width: ['170px', '', '170px', '130px', '130px'][i] } }, t)))), h('tbody', null, rows.map((r) => h('tr', null,
        h('th', { scope: 'row' }, h('b', null, r.student.name), h('div', { class: 'soft small' }, L.studentName(r.student).split(', ').slice(1).join(', ')), h('div', { class: 'soft small' }, r.classes.length ? r.classes.length + (r.classes.length === 1 ? ' class added' : ' classes added') : '')),
        h('td', null, h('div', { class: 'dates' }, dates(r).map((c) => h('span', { class: 'dt' + (c.paid ? ' paid' : '') + (c.date > today() ? ' soon' : '') }, h('button', { type: 'button', class: 'm', title: L.longDate(c.date) + ', ' + L.span(L.mins(c.start), L.mins(c.end)) + (c.paid ? ', paid on ' + L.shortDate(c.paid.on) : ', not paid'), 'aria-pressed': String(!!c.paid), 'aria-label': r.student.name + ', ' + L.longDate(c.date) + ', ' + (c.paid ? 'paid' : 'not paid'), onclick: () => store.change({ payments: pay(r, c, !c.paid) }) }, h('span', null, L.MONTHS[L.day(c.date).getMonth()].slice(0, 3)), h('b', null, L.day(c.date).getDate())),
          !c.paid && h('button', { type: 'button', class: 'x', 'aria-label': 'Remove ' + L.longDate(c.date) + ' for ' + r.student.name, onclick: async () => { const who = c.who.filter((x) => x !== r.student.id); await store.change({ classes: { [c.id]: who.length ? { who } : { del: true } } }); toast('Removed ' + r.student.name + ', ' + L.longDate(c.date)); } }, '×'))), r.classes.length === 0 && h('span', { class: 'soft' }, 'None'),
          r.classes.length > 16 && btn(S.folds[r.student.id] ? 'Show fewer' : 'Show all ' + r.classes.length, () => { S.folds[r.student.id] = !S.folds[r.student.id]; paint(); }, 'bare small'))),
        h('td', null, h('div', null, L.rs(r.student.fee) + (r.student.per === 1 ? ' each class' : ' for ' + r.student.per + ' classes')), r.student.per > 1 && h('div', { class: 'soft small' }, L.rs(L.eachClass(r.student)) + ' each class')),
        h('td', { class: r.due ? 'warn b' : 'soft' }, L.rs(r.due)),
        h('td', null, r.due > 0 ? btn('Mark paid', () => store.change({ payments: Object.assign({}, ...r.open.map((c) => pay(r, c, true))) }), 'go', { 'aria-label': 'Mark ' + L.rs(r.due) + ' paid by ' + L.studentName(r.student) }) : r.classes.length > 0 && r.classes.every((c) => c.paid) ? h('span', { style: { padding: '6px 12px', borderRadius: '8px', background: 'var(--paid)', color: '#12442f', fontWeight: 700 } }, 'Paid') : null)))))),
      later.length > 0 && h('div', { class: 'soft' }, 'Starting later: ' + later.join(', ') + '. They join the list by themselves.')),
    h('section', { class: 'col' }, h('h2', null, 'Payments received'), h('div', { class: 'card col' }, h('div', { class: 'row sp' }, h('div', null, h('b', null, 'Total received from all classes'), h('div', { class: 'soft small' }, 'Up to ' + L.longDate(today()))), h('div', { class: 'big' }, L.rs(pays.reduce((n, p) => n + p.amount, 0)))),
      pays.length ? [h('div', null, h('h3', null, 'By student'), bySt(pays).map(([n, a]) => h('div', { class: 'row sp' }, h('span', null, n), h('b', null, L.rs(a))))), h('div', null, h('h3', null, 'Every payment'), pays.map((p) => h('div', { class: 'file', style: { flexWrap: 'wrap' } }, h('div', { style: { width: '160px' } }, h('input', { type: 'date', value: p.on, 'aria-label': 'Date paid by ' + p.student.name, onchange: (e) => { if (e.target.value) store.change({ payments: Object.fromEntries(p.keys.map((k) => [k, { on: e.target.value }])) }); } })), h('div', { class: 'grow', style: { flexBasis: '180px' } }, L.studentName(p.student), h('div', { class: 'soft small' }, 'For ' + p.dates.map(L.shortDate).join(', '))), h('b', null, L.rs(p.amount)), btn('Undo', () => store.change({ payments: Object.fromEntries(p.keys.map((k) => [k, { del: true }])) }), 'bare'))))] : h('div', { class: 'soft' }, 'None recorded yet. Each payment is listed here with its date, amount and the classes it covers.')))];
}
const dates = (r) => S.folds[r.student.id] || r.classes.length <= 16 ? r.classes : [...r.classes.filter((c) => !c.paid), ...r.classes.filter((c) => c.paid).slice(-16)].sort((a, b) => a.date.localeCompare(b.date));
const bySt = (pays) => { const m = new Map(); for (const p of pays) m.set(L.studentName(p.student), (m.get(L.studentName(p.student)) || 0) + p.amount); return [...m].sort((a, b) => b[1] - a[1]); };
document.addEventListener('mousedown', (e) => { if (S.form?.menu && !e.target.closest('.pick')) { S.form.menu = false; setTimeout(paint, 180); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.form?.menu) { S.form.menu = false; paint(); } });

function studentsBox() {
  const d = dialog('Students and fees', h('div', { class: 'col' }, h('div', null, students().map((s) => h('div', { class: 'file' }, h('div', { class: 'grow' }, h('b', null, L.studentName(s)), h('div', { class: 'soft small' }, L.rs(s.fee) + (s.per === 1 ? ' each class' : ' for ' + s.per + ' classes') + (s.from && s.from > today() ? ', from ' + L.shortDate(s.from) : ''))), btn('Edit', () => { d.close(); studentForm(s); })))), h('div', null, btn('Add a student', () => { d.close(); studentForm(); }, 'go'))));
}
function studentForm(s) {
  const v = { name: '', grade: '', subject: '', fee: '', per: 4, start: '08:00', end: '09:30', folder: '', from: '', also: [], ...s }, err = h('div', { class: 'warn small', role: 'alert' });
  const inp = (k, label, type = 'text', more = {}) => h('div', { style: { flex: '1 1 150px' } }, field(label, h('input', { type, value: v[k] ?? '', oninput: (e) => { v[k] = e.target.value; }, ...more })));
  const folder = h('select', { onchange: (e) => { v.folder = e.target.value; } }, h('option', { value: '' }, 'No folder yet'), store.folders().map((f) => h('option', { value: f }, nice(f)))); folder.value = v.folder || '';
  const d = dialog(s ? 'Edit ' + s.name : 'Add a student', h('div', { class: 'col' }, h('div', { class: 'row' }, inp('name', 'Name'), inp('grade', 'Grade'), inp('subject', 'Subject')), h('div', { class: 'row' }, inp('fee', 'Fee in rupees', 'number', { min: 0 }), inp('per', 'For how many classes', 'number', { min: 1 })), h('div', { class: 'row' }, inp('start', 'Usually starts', 'time'), inp('end', 'Usually ends', 'time')), h('div', { class: 'row' }, h('div', { style: { flex: '1 1 150px' } }, field('Notes folder', folder)), inp('from', 'Starts from (optional)', 'date')),
    h('p', { class: 'soft small' }, 'A new fee counts for classes not paid yet. Payments already recorded stay the same.'), err,
    h('div', { class: 'row' }, btn('Save', async () => { const fee = Number(v.fee), per = Number(v.per); if (!v.name.trim() || !v.subject.trim()) return (err.textContent = 'Write a name and a subject'); if (!(fee >= 0) || v.fee === '' || !(per >= 1)) return (err.textContent = 'Write the fee and the number of classes'); const { id, t, ...rec } = v; d.close(); await store.change({ students: { [s ? s.id : L.newId()]: { ...rec, name: v.name.trim(), subject: v.subject.trim(), fee, per, order: v.order ?? students().length + 1 } } }); toast('Saved'); }, 'go'),
      s && btn('Remove', async () => { d.close(); if (await ask('Remove ' + s.name + '?', L.studentName(s) + ' leaves the lists. Payments already recorded stay in the total.', 'Remove')) store.change({ students: { [s.id]: { del: true } } }); }, 'bad'))));
}

/* ================= settings ================= */
function settingsPage() { return [head('Settings'), laptop ? laptopSettings() : phoneSettings()]; }
const out = (href, text) => h('a', { class: 'btn', href, target: '_blank', rel: 'noopener' }, text);
function laptopSettings() {
  const s = store.settings, v = { owner: s.owner, repo: s.repo, repoBA: s.repoBA, repoBIT: s.repoBIT, appRepo: s.appRepo, token: '' }, box = (k, label, type = 'text', more = {}) => h('div', { style: { flex: '1 1 200px' } }, field(label, h('input', { type, id: 's-' + k, value: v[k], autocomplete: 'off', spellcheck: 'false', oninput: (e) => { v[k] = e.target.value; }, ...more })));
  const url = { v: '' }, address = (label) => h('div', { class: 'row end' }, h('div', { class: 'grow' }, field(label, h('input', { type: 'url', id: 's-cal', placeholder: 'https://script.google.com/macros/s/.../exec', oninput: (e) => { url.v = e.target.value; } }))), btn(s.calUrl ? 'Use this address' : 'Connect', safely(async () => { if (!url.v.trim()) return toast('Paste the address first'); await store.saveSettings({ calUrl: url.v }); cal.pulling = false; await cal.pull(); await checkAll(); if (cal.error) toast(cal.error, 9000); else toast('Connected. ' + cal.events.length + ' events read.'); }), 'go'));
  const old = S.check ? S.check.list.some((x) => x.id === 'script' && x.state === 'no') : cal.old, copyScript = safely(async () => { const { code } = await store.api('GET', 'script'); await navigator.clipboard.writeText(code); toast('Copied'); });
  if (!S.check && !S.checking) checkAll();
  return [connections(),
    h('section', { class: 'card col', id: 'set-github' }, h('h2', null, 'GitHub backup'), store.status.ready && !S.newKey ? [h('p', null, 'Connected to ' + s.owner + '. Classes go to ' + s.repo + (s.study ? ', BA to ' + s.repoBA + ' and BIT to ' + s.repoBIT : '') + '. Every change is backed up by itself, and large files are sent in parts.'), store.status.missing?.length > 0 && h('p', { class: 'amber' }, 'GitHub cannot reach the repository for ' + store.status.missing.join(' and ') + ' yet. Make it, then a new key that includes all four.'), h('div', { class: 'row' }, btn('Change the key or repositories', () => { S.newKey = true; paint(); }), btn('Disconnect', safely(async () => { store.settings = await store.api('POST', 'disconnect', {}); S.check = null; paint(); }), 'bad'))]
      : h('ol', { class: 'steps' },
        h('li', null, h('div', null, h('b', null, 'Make four repositories'), h('span', { class: 'soft' }, 'Press each button, then “Create repository”. Leave everything else as it is. If you already have one from the old app, you can use it again.'), h('div', { class: 'row' }, [[s.repo, 'private', 'Private backup of my classes', '1. Private, for classes'], [s.repoBA, 'private', 'Private backup of BA', '2. Private, for BA'], [s.repoBIT, 'private', 'Private backup of BIT', '3. Private, for BIT'], [s.appRepo, 'public', 'Study app', '4. Public, for the phone app']].map(([n, see, about, label]) => out('https://github.com/new?name=' + encodeURIComponent(n) + '&visibility=' + see + '&description=' + encodeURIComponent(about), label))))),
        h('li', null, h('div', null, h('b', null, 'Make a key'), h('span', { class: 'soft' }, 'Under Repository access choose “Only select repositories” and pick all four. Then press Generate token and copy it.'), out('https://github.com/settings/personal-access-tokens/new?name=Study+app&description=Backup+and+phone+app&expires_in=365&contents=write&pages=write', 'Make the key on GitHub'))),
        h('li', null, h('div', { style: { alignItems: 'stretch' } }, h('b', null, 'Paste it here'), h('div', { class: 'row end' }, box('owner', 'GitHub name', 'text', { placeholder: 'your-name' }), box('repo', 'Classes repository'), box('repoBA', 'BA repository'), box('repoBIT', 'BIT repository'), box('appRepo', 'Phone app repository'), box('token', 'Key', 'password', { placeholder: 'github_pat_' })), h('div', null, btn('Connect', safely(async () => { if (!v.owner.trim() || !v.token.trim()) return toast('Write your GitHub name and paste the key'); await store.saveSettings(v); S.newKey = false; S.check = null; toast('Connected. The first backup is starting, it can take a while.'); paint(); }), 'go'), S.newKey && btn('Cancel', () => { S.newKey = false; paint(); })), h('span', { class: 'soft small' }, 'The key stays on this laptop, outside your OneDrive folder.'))))),
    h('section', { class: 'card col', id: 'set-calendar' }, h('h2', null, 'Google Calendar'), s.calUrl ? [h('p', null, 'Connected. Changes save both ways.', cal.error && h('span', { class: 'warn' }, ' ' + cal.error)), old && h('div', { class: 'col' }, h('p', { class: 'amber' }, 'This address still runs the old script. Your classes work as before, but deadlines and the phone sign-in need the new one.'), h('ol', { class: 'steps' },
        h('li', null, h('div', null, 'Copy the new script, open your script, replace everything in it and press Save.', h('div', { class: 'row' }, btn('Copy the new script', copyScript, 'go'), out('https://script.google.com/home', 'Open Google Apps Script')))),
        h('li', null, h('div', null, 'Press Deploy, then Manage deployments, the pencil, Version: New version, then Deploy. Saving alone does not change the address that is running.')),
        h('li', null, h('div', { style: { alignItems: 'stretch' } }, 'If you used “New deployment” or a new script, Google gave you a new address. Paste it here.', address('New address'))))),
      h('div', { class: 'row' }, btn('Check now', safely(async () => { await cal.pull(); await checkAll(); toast(cal.error || 'Checked'); })), btn('Disconnect', safely(async () => { await store.saveSettings({ calUrl: '' }); cal.old = false; S.check = null; paint(); }), 'bad'))]
      : h('ol', { class: 'steps' },
        h('li', null, h('div', null, h('b', null, 'Copy the script'), h('div', { class: 'row' }, btn('Copy the script', safely(async () => { const { code } = await store.api('GET', 'script'); await navigator.clipboard.writeText(code); toast('Copied'); }), 'go'), out('https://script.google.com/home/projects/create', 'Open Google Apps Script')), h('span', { class: 'soft' }, 'Use the Google account that has your calendar. Delete what is in the editor and paste.'))),
        h('li', null, h('div', null, h('b', null, 'Turn on the calendar'), h('span', { class: 'soft' }, 'On the left, press + next to Services, pick Google Calendar API, then Add.'))),
        h('li', null, h('div', null, h('b', null, 'Deploy'), h('span', { class: 'soft' }, 'Deploy, New deployment, type Web app. Execute as: Me. Who has access: Anyone. Then Deploy and allow it. Google warns that it does not know the app, because you just made it: press Advanced, then Go to the project.'), h('span', { class: 'soft' }, '“Anyone” is needed so the app can reach it. Without the key in the script, nobody gets an answer.'))),
        h('li', null, h('div', { style: { alignItems: 'stretch' } }, h('b', null, 'Paste the web app address'), address('Address'))))),
    h('section', { class: 'card col', id: 'set-phone' }, h('h2', null, 'Phone'), !store.status.ready ? h('p', { class: 'soft' }, 'Connect GitHub first.') : h('ol', { class: 'steps' },
      h('li', null, h('div', null, h('b', null, 'Put the phone app online'), h('span', { class: 'soft' }, 'Only the app goes in the public repository, never your notes or students.'), btn(s.phoneUrl ? 'Upload it again' : 'Upload the phone app', safely(async () => { toast('Uploading', 60000); const r = await store.api('POST', 'phone', {}); store.settings.phoneUrl = r.url; S.check = null; paint(); r.pages ? toast('Done. The page is ready in about two minutes.', 8000) : dialog('One more step on GitHub', h('div', { class: 'col' }, h('p', null, 'Under “Branch” choose main and /docs, then Save. The page is ready about two minutes later.'), h('div', null, out(r.pagesSettings, 'Open the page settings')))); }), 'go'))),
      h('li', null, h('div', null, h('b', null, 'Open it on your phone'), s.phoneUrl ? h('span', null, 'In Chrome on the phone, open ', h('b', { class: 'lit' }, s.phoneUrl), ' and choose Add to Home screen from the menu.') : h('span', { class: 'soft' }, 'The address shows here after the upload.'))),
      h('li', null, signUpBox()))),
    C.settings(),
    h('section', { class: 'card col' }, h('h2', null, 'This laptop'), h('p', null, 'Classes come from ', h('b', null, s.root), s.study ? [', BA and BIT from ', h('b', null, s.study)] : '. The Study folder for BA and BIT was not found', '.'), h('p', { class: 'soft' }, 'If you turn on the box below, the app opens quietly when the laptop starts. It keeps running near the clock after you close the window, so changes made in Obsidian and on your phone are always saved.'), s.windows && h('label', { class: 'row nowrap' }, h('input', { type: 'checkbox', checked: s.autostart, onchange: safely(async (e) => { store.settings = await store.api('POST', 'autostart', { on: e.target.checked }); toast(store.settings.autostart ? 'On. Changes in Obsidian are backed up even when this window is closed.' : 'Off'); paint(); }) }), 'Start with Windows and keep backing up'))];
}
// One list of everything the app is connected to, and whether it works.
async function checkAll() {
  if (S.checking) return S.checking; const box = () => document.getElementById('connections')?.replaceWith(connections());
  S.checking = store.api('POST', 'check', {}).then((r) => { S.check = r; cal.old = r.list.some((x) => x.id === 'script' && x.state === 'no'); }, (e) => { S.check = { list: [], error: e.message }; });
  box(); await S.checking; S.checking = null; const at = document.activeElement; if (page() === 'settings') { if (/^(INPUT|TEXTAREA)$/.test(at?.tagName || '') && at.value) box(); else paint(); }
}
function connections() {
  const only = (l) => S.mode === 'Classes' ? l.filter((x) => !['moodle', 'notebook', 'notes'].includes(x.id)) : l, c = S.check && { ...S.check, list: only(S.check.list) }, busy = !!S.checking, WORD = { ok: 'Working', no: 'To set up', bad: 'Problem' }, left = c?.list.filter((x) => x.state !== 'ok').length;
  return h('section', { class: 'card col', id: 'connections' }, h('div', { class: 'row sp' }, h('div', null, h('h2', null, 'Connections'), h('div', { class: 'soft small', role: 'status' }, busy ? 'Checking everything' : c?.error ? c.error : c ? (left ? left + ' of ' + c.list.length + ' still need something. ' : 'Everything is working. ') + 'Checked ' + when(c.at) : '')), btn(busy ? 'Checking' : 'Check everything', () => checkAll(), 'go', { disabled: busy })),
    c?.list.length > 0 && h('div', null, c.list.map((x) => h('div', { class: 'conn' }, h('span', { class: 'state ' + x.state }, WORD[x.state]), h('div', { class: 'grow' }, h('b', null, x.name), h('div', { class: 'soft small', style: { overflowWrap: 'anywhere' } }, x.text)), x.state !== 'ok' && ['github', 'calendar', 'script', 'phone', 'moodle', 'notebook', 'notes'].includes(x.id) && btn('Set up', () => { if (x.id === 'github' && store.status.ready) { S.newKey = true; paint(); } document.getElementById('set-' + (x.id === 'script' ? 'calendar' : x.id))?.scrollIntoView({ block: 'start' }); }, '', { 'aria-label': 'Set up: ' + x.name })))));
}
// The name and password for the phone. The laptop locks the connection with them and keeps it in her own Google script.
function signUpBox() {
  const s = store.settings, v = { n: s.signName, p: '' }, err = h('div', { class: 'warn small', role: 'alert' }), asText = btn('Copy the connection as text instead', safely(async () => { if (!await ask('Copy the connection?', 'This text opens your notes. Paste it only in the Study app on your own phone.', 'Copy')) return; await navigator.clipboard.writeText(JSON.stringify(await store.api('GET', 'pair'))); toast('Copied. Paste it in the phone app.'); }), 'bare small');
  if (!s.calUrl) return h('div', null, h('b', null, 'Choose a name and password'), h('span', { class: 'soft' }, 'Connect Google Calendar first. The sign-in uses the same script.'), asText);
  const inp = (k, label, more) => h('div', { style: { flex: '1 1 200px' } }, field(label, h('input', { value: v[k], oninput: (e) => { v[k] = e.target.value; }, ...more })));
  const save = btn(s.signName ? 'Save again' : 'Save', async () => {
    err.textContent = ''; if (!v.n.trim()) return (err.textContent = 'Write a name'); if (v.p.length < SHORT) return (err.textContent = 'Use ' + SHORT + ' letters or more. A short sentence is easy to remember.');
    save.disabled = true; try { const r = await store.calendar({ op: 'signup', ...(await lock(v.n, v.p, await store.api('GET', 'pair'))) }); if (r.error) throw new Error(/Unknown request/.test(r.error) ? 'Your Google script is an old one. Copy it again in the Google Calendar part and deploy it.' : r.error); store.settings = await store.api('POST', 'settings', { signName: v.n.trim() }); S.check = null; toast('Saved. Sign in on the phone with it.'); paint(); } catch (e) { err.textContent = e.message; } finally { save.disabled = false; }
  }, 'go');
  return h('div', { style: { alignItems: 'stretch' } }, h('b', null, 'Choose a name and password'), h('span', { class: 'soft' }, 'Sign in with these on the phone, once. Do this after the calendar is connected and before you upload the phone app.'), h('div', { class: 'row end' }, inp('n', 'Name', { type: 'text', autocomplete: 'off' }), inp('p', 'Password, ' + SHORT + ' letters or more', { type: 'password', autocomplete: 'new-password' }), save), err, h('span', { class: 'soft small' }, 'The password is not saved anywhere. If you forget it, choose a new one here.'), asText);
}
function phoneSettings() {
  const folders = [...store.folders(), ...L.DEGREES.flatMap((m) => D.added(m).map((x) => x.folder))];
  if (store.status.ready) return [h('section', { class: 'card col' }, h('h2', null, 'Connected'), h('p', null, 'Notes come from GitHub, ' + store.settings.o + '. ' + (store.calendarOn ? 'Google Calendar is connected.' : 'Google Calendar is not connected on the laptop yet. Connect it there, then sign in again.')), h('div', { class: 'row' }, btn('Sign in again', () => dialog('Sign in', signInBox())), btn('Disconnect this phone', async () => { if (await ask('Disconnect this phone?', store.status.waiting ? 'Some changes have not been sent yet. They will be lost.' : 'Your notes stay on the laptop and GitHub. The copy on this phone is removed.', 'Disconnect')) { await store.forget(); location.reload(); } }, 'bad'))),
    h('section', { class: 'card col' }, h('h2', null, 'Without internet'), h('p', { class: 'soft' }, 'All note text is already on this phone. Keep a class or module to save its pictures and book pages too.'), folders.map((f) => h('div', { class: 'file' }, h('div', { class: 'grow' }, nice(f)), btn('Keep on this phone', safely(async (e) => { const b = e.target; b.disabled = true; await store.keep(f, (n, all) => { b.textContent = n + ' of ' + all; }); b.textContent = 'Kept'; })))))];
  return h('section', { class: 'card col', style: { maxWidth: '460px' } }, h('h2', null, 'Sign in'), h('p', { class: 'soft' }, 'Use the name and password you chose on the laptop, in Settings, Phone.'), signInBox());
}
function signInBox() {
  const v = { n: '', p: '', t: '' }, err = h('div', { class: 'warn small', role: 'alert' });
  const use = async (p) => { if (p?.a !== 'my-classes' || !p.t) throw new Error('That is not the connection from the Study app'); await store.pair(p); document.querySelectorAll('dialog').forEach((d) => d.close()); S.notes = {}; toast('Connected'); cal.pull(); go('today'); paint(); };
  const ready = async () => { const r = await fetch('connect.json', { cache: 'no-store' }).catch(() => { throw new Error('No internet'); }), c = r.ok ? (await r.json()).c : ''; if (!c) throw new Error('The laptop has not set this up yet. On the laptop: connect Google Calendar, then upload the phone app again.'); return c; };
  const form = h('form', { class: 'col', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; const b = form.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Signing in';
    try { const url = await ready(); await use(await signIn(v.n, v.p, async (body) => { try { return await (await fetch(url, { method: 'POST', body: JSON.stringify(body) })).json(); } catch { throw new Error('Google did not answer. Check the internet and try again.'); } })); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; b.textContent = 'Sign in'; } } },
    field('Name', h('input', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', oninput: (e) => { v.n = e.target.value; } })), field('Password', h('input', { type: 'password', name: 'password', autocomplete: 'current-password', oninput: (e) => { v.p = e.target.value; } })), err, h('button', { type: 'submit', class: 'btn go' }, 'Sign in'));
  return h('div', { class: 'col' }, form, h('details', null, h('summary', { class: 'soft', style: { cursor: 'pointer', minHeight: '32px' } }, 'Use the copied text instead'), h('div', { class: 'col' }, h('textarea', { rows: 3, 'aria-label': 'Connection text', oninput: (e) => { v.t = e.target.value; } }), btn('Connect', async () => { err.textContent = ''; try { let p; try { p = JSON.parse(v.t); } catch { p = null; } await use(p); } catch (x) { err.textContent = x.message; } }))));
}

/* ================= start ================= */
let wasReady; store.addEventListener('status', () => { if (page() === 'settings' && wasReady === false && store.status.ready) paint(); wasReady = store.status.ready; paintBackup(); });
store.addEventListener('data', () => { if ((page() !== 'notes' && page() !== 'settings') || (page() === 'notes' && S.tab === 'Overview' && document.activeElement?.id !== 'plannote')) paint(); });
store.addEventListener('files', async (e) => {
  const folders = new Set((e.detail || []).map(L.folderOf));
  for (const f of folders) if (S.notes[f]) { const n = await store.notes(f).catch(() => null); if (n) S.notes[f] = n; }
  if (S.log && e.detail?.includes(S.log.path)) S.log = null;
  if (!S.edit && !document.querySelector('dialog') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) paint();
});
// a second look when she comes back to the window, in case a change in Obsidian was missed
addEventListener('focus', async () => { const f = page() === 'notes' && !S.edit && S.cls; if (!laptop || !S.notes[f]) return; const n = await store.notes(f).catch(() => null); if (n && !S.edit && JSON.stringify(n) !== JSON.stringify(S.notes[f])) { S.notes[f] = n; paint(); } });
addEventListener('hashchange', async () => { if (page() === 'settings' && laptop) S.check = null; S.newKey = false; if (S.edit) { await saveEdit(); S.edit = null; } paint(); scrollTo(0, 0); });
addEventListener('beforeunload', (e) => { if (S.edit?.state === 'Not saved yet') { saveEdit(); e.preventDefault(); } });
let wide = innerWidth > 760; addEventListener('resize', () => { if (wide !== innerWidth > 760) { wide = !wide; S.shut = wide ? localStorage.shut === '1' : true; paint(); } });
let shownDay = today(); setInterval(() => { if (shownDay !== today()) { shownDay = today(); paint(); } }, 60000);
if (!laptop && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
(async () => {
  try { await store.init(); await C.load(); } catch (e) { root.replaceChildren(h('main', null, h('h1', null, 'Study could not open'), h('p', null, e.message))); return; }
  if (!laptop && !store.status.ready && !location.hash) location.hash = 'settings';
  wasReady = store.status.ready; paint(); cal.load().catch((e) => toast(e.message));
})();
