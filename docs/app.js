import * as L from './lib.js';
import { h, icon, btn, field, toast, dialog, ask, when } from './ui.js';
import { Laptop, Phone } from './store.js';
import { Calendar, today } from './calendar.js';
import { render, bookPages, pictures } from './md.js';

const laptop = ['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('phone');
const store = laptop ? new Laptop() : new Phone();
const root = document.getElementById('app');
const cal = new Calendar(store, () => { if (page() === 'today') paint(); });
const S = { shut: localStorage.shut === '1' || innerWidth <= 760, cls: localStorage.cls || '', tab: 'Notes', open: {}, folds: {}, edit: null, notes: {}, form: null, path: '', sec: 0, side: '', pageNo: 0 };
const page = () => (location.hash.slice(1).split('/')[0] || 'today');
const go = (p) => { location.hash = p; };
const safely = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 7000); } };
const students = () => L.live(store.data.students).sort((a, b) => (a.order || 0) - (b.order || 0));
const active = () => students().filter((s) => !s.from || s.from <= L.addDays(today(), 14));
const nice = (f) => { const m = /^(?:(.+?)-)?G(\d+)-(.+)$/.exec(f); return m ? (m[1] ? m[1] + ', Grade ' + m[2] + ' ' : 'Grade ' + m[2] + ' ') + m[3].replace(/-/g, ' ') : f.replace(/-/g, ', '); };

/* ================= frame ================= */
function paint() {
  const p = page(), keep = document.activeElement?.id, side = root.querySelector('.side')?.scrollTop, y = scrollY;
  root.className = S.shut ? 'shut' : '';
  const screen = { today: todayPage, notes: notesPage, fees: feesPage, settings: settingsPage }[p] || todayPage;
  const nav = [['today', 'Today', 'today'], ['notes', 'Notes and lessons', 'notes'], ['fees', 'Attendance and fees', 'fees'], ['settings', 'Settings', 'cog']];
  const link = (short) => nav.map(([id, name, ic]) => h('a', { class: short ? '' : 'nav', href: '#' + id, 'aria-current': p === id && 'page', onclick: closeDrawer }, icon(ic), short ? name.split(' ')[0] : name));
  const main = h('main', null, screen());
  root.replaceChildren(
    h('nav', { class: 'side', 'aria-label': 'Main' }, h('div', { class: 'brand' }, 'My classes', h('button', { type: 'button', class: 'icon', 'aria-label': 'Hide the side panel', title: 'Hide', onclick: () => shut(true) }, icon('side'))),
      link(), backupBox(), p === 'notes' ? lessonList() : classList()),
    main, h('nav', { class: 'tabs', 'aria-label': 'Pages' }, link(true)));
  const opener = h('button', { id: 'opener', type: 'button', class: 'icon', 'aria-label': 'Show the side panel', title: 'Show', onclick: () => shut(false) }, icon('menu'));
  const head = main.querySelector('#top'); innerWidth <= 760 && head ? head.prepend(opener) : root.append(opener);
  if (side) root.querySelector('.side').scrollTop = side;
  scrollTo(0, y); if (keep) document.getElementById(keep)?.focus();
}
function shut(v) { S.shut = v; if (innerWidth > 760) localStorage.shut = v ? '1' : '0'; paint(); }
function closeDrawer() { if (innerWidth <= 760) S.shut = true; }
document.addEventListener('click', (e) => { if (innerWidth <= 760 && !S.shut && !e.target.closest('.side,#opener,dialog')) shut(true); }, true);
addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === '\\') { e.preventDefault(); shut(!S.shut); } });

function backupBox() {
  const s = store.status, w = s.waiting;
  const line = s.busy ? s.message || (laptop ? 'Backing up' : 'Updating') : s.error ? s.error : !s.ready ? (laptop ? 'GitHub is not connected yet' : 'Not connected yet') : w ? w + (w === 1 ? ' change' : ' changes') + ' waiting' : laptop ? 'Everything is backed up' : 'Everything is up to date';
  return h('div', { class: 'back', id: 'backup' }, h('div', { class: 'soft' }, laptop ? 'Last backup' : 'Last updated'), h('div', { class: 'b' }, when(s.last)), h('div', { role: 'status', class: s.error || (!s.ready) ? 'warn' : w && !s.busy ? 'amber' : 'soft' }, line),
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
  const lines = folders.map((f) => { const n = S.notes[f]; if (!n) { load(f); return null; } const w = L.lessons(n); return w.list.length ? nice(f) + ': ' + w.where : null; }).filter(Boolean);
  const owe = L.feeRows(store.data, today()).filter((r) => r.due > 0 && who.includes(r.student.id)).map((r) => 'Ask ' + r.student.name + ' for ' + L.rs(r.due));
  return [h('div', { class: 'row sp' }, h('div', { id: 'top' }, h('h1', null, L.longDate(today()))), searchBox()),
    h('section', { class: 'next' }, h('div', { class: 'grow', style: { flexBasis: '300px' } }, h('div', { style: { color: '#cfe8db' } }, next ? 'Next class, ' + L.longDate(next.start.slice(0, 10)) + ', ' + cal.times(next) : 'Next class'), h('h2', null, next ? next.title : 'No classes coming up in your calendar'), [...lines, ...owe].map((x) => h('div', null, x))),
      next && h('div', { class: 'row' }, folders[0] && btn('Open class', () => { pickClass(folders[0]); go('notes'); }, 'go'), btn('Class done', () => classDone(next)))),
    cal.view(), tasks()];
}
function classDone(e) { const who = L.studentsIn(e.title, students()); S.form = { who, date: e.start.slice(0, 10), start: e.allDay ? '' : e.start.slice(11, 16), end: e.allDay ? '' : e.end.slice(11, 16) }; go('fees'); }
function tasks() {
  const list = L.live(store.data.tasks).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.made || 0) - (b.made || 0)), has = (t) => list.some((x) => x.text.toLowerCase() === t.toLowerCase());
  const add = (text) => store.change({ tasks: { [L.newId()]: { text, done: false, made: Date.now() } } });
  const input = h('input', { type: 'text', id: 'newtask', placeholder: 'Write a task', 'aria-label': 'New task', onkeydown: (e) => { if (e.key === 'Enter') enter(); } });
  const enter = () => { const t = input.value.trim(); if (!t) return input.focus(); if (has(t)) return toast('That task is already here'); input.value = ''; add(t); document.getElementById('newtask')?.focus(); };
  const ideas = [];
  for (const r of L.feeRows(store.data, today())) if (r.due > 0) ideas.push({ text: 'Ask ' + r.student.name + ' for ' + L.rs(r.due) + ' (' + r.student.subject + ')' });
  for (const s of active()) if (!s.folder) ideas.push({ text: 'Make a notes folder for ' + s.name + ' (' + s.subject + ')' });
  const missed = cal.events.filter((e) => cal.isClass(e) && !e.allDay && e.start.slice(0, 10) >= L.addDays(today(), -14) && e.end < L.iso(new Date()) + 'T' + L.hhmm(new Date().getHours() * 60 + new Date().getMinutes()))
    .map((e) => ({ e, who: L.studentsIn(e.title, active()) })).filter((x) => x.who.length && !L.live(store.data.classes).some((c) => c.date === x.e.start.slice(0, 10) && x.who.some((w) => c.who.includes(w))));
  return h('section', { class: 'col' }, h('h2', null, 'To sort out'), h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px 28px' } },
    h('div', { class: 'col', style: { flex: '3 1 300px', minWidth: 0, gap: '8px' } }, list.map((t) => h('div', { class: 'task' + (t.done ? ' done' : '') }, h('label', null, h('input', { type: 'checkbox', checked: t.done, onchange: () => store.change({ tasks: { [t.id]: { done: !t.done } } }) }), h('span', null, t.text)), h('button', { type: 'button', class: 'icon', 'aria-label': 'Remove task: ' + t.text, onclick: () => store.change({ tasks: { [t.id]: { del: true } } }) }, icon('x', 18)))),
      h('div', { class: 'row nowrap' }, input, btn('Add task', enter))),
    h('div', { style: { flex: '2 1 280px', minWidth: 0 } }, missed.length > 0 && [h('h3', null, 'In your calendar, not added yet'), missed.slice(-5).map((x) => h('div', { class: 'file' }, h('div', { class: 'grow' }, x.e.title, h('div', { class: 'soft small' }, L.longDate(x.e.start.slice(0, 10)) + ', ' + cal.times(x.e))), btn('Add', () => classDone(x.e), 'bare', { 'aria-label': 'Add class: ' + x.e.title })))],
      ideas.filter((i) => !has(i.text)).length > 0 && [h('h3', { style: { marginTop: missed.length ? '16px' : 0 } }, 'Suggested for you'), ideas.filter((i) => !has(i.text)).slice(0, 5).map((i) => h('div', { class: 'file' }, h('div', { class: 'grow' }, i.text), btn('Add', () => add(i.text), 'bare', { 'aria-label': 'Add task: ' + i.text })))])));
}
function searchBox() {
  return h('form', { role: 'search', style: { flex: '0 1 340px' }, onsubmit: (e) => { e.preventDefault(); search(e.target.q.value.trim()); } }, h('input', { type: 'search', name: 'q', 'aria-label': 'Search notes, books and papers', placeholder: 'Search notes, books, papers' }));
}
async function search(q) {
  if (q.length < 2) return; const box = h('div', { class: 'col' }, 'Searching'); const d = dialog('Results for “' + q + '”', box, 'wide'), low = q.toLowerCase();
  for (const f of store.folders()) await load(f, true);
  const hits = [];
  for (const [folder, files] of Object.entries(S.notes)) for (const [path, text] of Object.entries(files)) { const n = L.parseNote(text, path.split('/').pop()); for (const s of n.sections) { const body = n.lines.slice(Math.max(0, s.start), s.end), k = body.findIndex((l) => l.toLowerCase().includes(low) && !/^>? ?!\[/.test(l)); if (k >= 0) hits.push({ folder, path, i: s.i, title: s.title, line: body[k].replace(/^[#>\-*\s]+/, '').slice(0, 140) }); } }
  const files = store.files.filter((f) => !f.dir && !/\/images\/|^_app\//.test(f.path) && !/\.md$/i.test(f.path) && f.path.toLowerCase().includes(low));
  box.replaceChildren(...(hits.length || files.length ? [files.length > 0 && h('div', null, h('h3', null, 'Books and papers'), files.slice(0, 20).map(fileRow)), hits.length > 0 && h('div', null, h('h3', null, 'Notes'), hits.slice(0, 60).map((x) => h('div', { class: 'file' }, h('button', { type: 'button', class: 'btn bare grow', style: { display: 'block', textAlign: 'left', padding: '4px 0' }, onclick: () => { d.close(); openNote(x.folder, x.path, x.i); } }, x.title, h('div', { class: 'soft small', style: { fontWeight: 400 } }, nice(x.folder) + ', ' + x.path.split('/').pop().replace('.md', '')), h('div', { class: 'small', style: { fontWeight: 400, color: 'var(--ink)' } }, x.line)))))].filter(Boolean) : [h('p', null, 'Nothing found.')]));
}

/* ================= notes ================= */
const loading = {};
async function load(folder, quiet) {
  if (S.notes[folder]) return S.notes[folder];
  loading[folder] ||= store.notes(folder).then((n) => { S.notes[folder] = n; }).catch((e) => { S.notes[folder] = {}; toast(e.message); }).finally(() => { delete loading[folder]; if (!quiet) paint(); });
  await loading[folder]; return S.notes[folder];
}
function pickClass(f) { if (S.cls !== f) { S.cls = f; localStorage.cls = f; S.path = ''; S.edit = null; S.tab = 'Notes'; } }
function current() { const fs = store.folders(); if (!fs.includes(S.cls)) S.cls = fs[0] || ''; return S.cls; }
function openNote(folder, path, i, tab = 'Notes') { pickClass(folder); S.path = path; S.sec = i; S.pageNo = 0; S.tab = tab; S.open[path] = true; if (page() !== 'notes') go('notes'); else { paint(); scrollTo(0, 0); } }
async function saveNote(path, make) {
  const folder = path.split('/')[0], was = S.notes[folder][path], text = make(was); if (text === was) return true;
  S.notes[folder][path] = text;
  try { await store.write(path, text, was); return true; }
  catch (e) { if (e.code === 409) { S.notes[folder][path] = e.text; toast('This note was just changed in Obsidian. It is loaded again, please repeat your change.', 7000); } else { S.notes[folder][path] = was; toast(e.message, 7000); } paint(); return false; }
}
async function mark(path, i, headName, on) {
  const folder = path.split('/')[0];
  for (const [p, t] of Object.entries(S.notes[folder])) if (p !== path && L.clearMark(t) !== t) await saveNote(p, L.clearMark);
  await saveNote(path, (t) => on ? L.setMark(t, i, headName, path.split('/').pop()) : L.clearMark(t)); paint();
}
const tick = async (path, list, on) => { const n = path.split('/').pop(); const wait = saveNote(path, (t) => list.reduce((x, i) => L.setTaught(x, i, on, n), t)); paint(); await wait; };

function lessonList() {
  const f = current(); if (!f) return null; if (!S.notes[f]) { load(f); return h('div', { class: 'grp' }, 'Opening notes'); }
  const all = L.lessons(S.notes[f]), out = [h('div', { style: { padding: '12px 0 4px' } }, field('Class', (() => { const s = h('select', { onchange: (e) => { pickClass(e.target.value); paint(); } }, store.folders().map((x) => h('option', { value: x }, nice(x)))); s.value = f; return s; })()))];
  let group = null; if (!S.path && all.current) { S.path = (all.stopped || all.current).path; S.sec = all.stopped ? all.stopped.marked.i : all.next.i; S.open[S.path] = true; }
  if (!all.list.length) out.push(h('div', { class: 'grp' }, 'No notes in 3-notes yet. Make them in the class chat, then press Refresh.'));
  for (const l of all.list) {
    if (l.group !== group) { group = l.group; if (group) out.push(h('div', { class: 'grp' }, group)); }
    const open = !!S.open[l.path], now = l === all.current, state = l.done ? 'Done' : l.partly ? 'Partly done' : now ? 'Next' : '';
    if (l.plan) { out.push(h('button', { type: 'button', class: 'les' + (S.path === l.path ? ' now' : ''), onclick: () => { openNote(f, l.path, 0); closeDrawer(); paint(); } }, h('span', { class: 'grow', style: { paddingLeft: '24px' } }, 'Lesson plan'))); continue; }
    const row = (s) => { const here = !!s.mark, shown = S.path === l.path && S.sec === s.i && S.tab === 'Notes', next = !here && now && s === all.next && !all.stopped;
      return h('div', { class: 'pt' + (here ? ' here' : shown ? ' shown' : '') + (shown ? ' shown' : '') }, s.extra ? h('span', { style: { width: '38px' } }) : h('label', null, h('input', { type: 'checkbox', checked: s.taught, 'aria-label': 'Taught: ' + s.title, onchange: () => tick(l.path, [s.i], !s.taught) })),
        h('button', { type: 'button', class: 't', onclick: () => { closeDrawer(); openNote(f, l.path, s.i); } }, h('span', { class: s.extra && 'soft' }, s.title), here ? h('small', { class: 'amber' }, 'Stopped here' + (s.mark.head ? ': ' + s.mark.head : '')) : next && h('small', { class: 'lit' }, 'Next')),
        h('button', { type: 'button', class: 'icon', style: { width: '38px', color: here ? 'var(--amber)' : '' }, 'aria-pressed': String(here), 'aria-label': 'Bookmark: stopped at ' + s.title, onclick: () => mark(l.path, s.i, '', !here) }, icon('mark', 17, here))); };
    out.push(h('div', null, h('button', { type: 'button', class: 'les' + (now ? ' now' : '') + (open ? ' open' : ''), 'aria-expanded': String(open), onclick: () => { S.open[l.path] = !open; paint(); } }, icon('chev', 16), h('span', { class: 'grow' }, l.name, state && h('small', { class: l.partly ? 'amber' : '' }, state))),
      open && h('div', { style: { padding: '2px 0 8px 6px' } }, l.note.sections.map(row), btn(l.done ? 'Mark lesson not done' : 'Mark whole lesson done', () => tick(l.path, l.parts.map((s) => s.i), !l.done), 'bare small'))));
  }
  return out;
}
function notesPage() {
  const f = current(); if (!f) return [head('Notes and lessons'), h('p', null, laptop ? 'No class folders found in ' + store.settings.root : 'No classes here yet. Connect in Settings, or press Update now.')];
  if (!S.notes[f]) { load(f); return head(nice(f)); }
  const all = L.lessons(S.notes[f]), who = students().filter((s) => s.folder === f).map((s) => s.name);
  const tabs = ['Notes', 'Books', 'Revision papers', 'Class log'];
  return [h('div', { class: 'row sp end' }, h('div', null, h('div', { id: 'top' }, h('h1', null, nice(f))), h('div', { class: 'soft' }, [who.join(' and '), all.where].filter(Boolean).join('. '))),
    h('div', { class: 'seg' }, tabs.map((t) => h('button', { type: 'button', 'aria-pressed': String(S.tab === t), onclick: () => { S.tab = t; paint(); } }, t)))),
  S.tab === 'Notes' ? noteView(f) : S.tab === 'Books' ? filesView(f, (p) => !/\/(images|4-revision)\//.test(p) && p.split('/').length > 2 && !/\.md$/i.test(p), '2-resources', 'No books or files yet.') : S.tab === 'Revision papers' ? filesView(f, (p) => p.startsWith(f + '/4-revision/'), '4-revision', 'No revision papers yet. Papers saved in the 4-revision folder show here with their answer sheets.') : logView(f)];
}
const zoom = (src, alt) => { const z = h('div', { class: 'zoom', role: 'dialog', 'aria-label': alt || 'Picture', onclick: () => z.remove() }, h('img', { src, alt: alt || '' }), h('button', { type: 'button', class: 'icon', 'aria-label': 'Close' }, icon('x'))); document.body.append(z); z.querySelector('button').focus(); z.onkeydown = (e) => { if (e.key === 'Escape') z.remove(); }; };

function noteView(f) {
  const all = L.lessons(S.notes[f]); if (!S.path || !S.notes[f][S.path]) { if (!all.list.length) return h('div', { class: 'card' }, 'No notes yet for this class.'); if (!S.path) lessonList(); if (!S.notes[f][S.path]) { S.path = all.list[0].path; S.sec = 0; } }
  const path = S.path, name = path.split('/').pop(), text = S.notes[f][path], note = L.parseNote(text, name), sec = note.sections[S.sec] || note.sections[S.sec = 0];
  const body = L.sectionText(text, sec.i, name), { pages, rest } = bookPages(sec.start >= 0 ? body.split('\n').slice(1).join('\n') : body), here = !!sec.mark, files = new Set(store.files.map((x) => x.path));
  const wiki = (t) => { let [file, sub] = t.split('#'); const to = file ? Object.keys(S.notes[f]).find((p) => p.split('/').pop().replace(/\.md$/, '').toLowerCase() === file.split('/').pop().toLowerCase()) : path; if (!to) return toast('That note was not found'); const n = L.parseNote(S.notes[f][to], to.split('/').pop()), s = sub && n.sections.find((x) => x.title.toLowerCase() === sub.toLowerCase()); openNote(f, to, s ? s.i : 0); };
  const k = note.sections.indexOf(sec), step = (d) => { const s = note.sections[k + d]; return s && btn([d < 0 && icon('left', 16), h('span', null, s.title), d > 0 && icon('right', 16)], () => openNote(f, path, s.i), 'small'); };
  const art = h('article', { class: 'card' }, h('div', { class: 'row sp' }, h('h2', { style: { fontSize: '23px' } }, sec.title), h('div', { class: 'row', style: { gap: '8px' } },
      S.edit ? null : btn(here ? 'Remove bookmark' : 'Bookmark here', () => mark(path, sec.i, '', !here), here ? 'on' : ''), S.edit ? btn('Done', closeEdit, 'go') : btn('Edit', () => { S.edit = { path, i: sec.i, whole: false, text: body, state: '' }; paint(); }),
      laptop && !S.edit && h('a', { class: 'btn', href: 'obsidian://open?path=' + encodeURIComponent(store.settings.root + '\\' + path.replace(/\//g, '\\')) }, 'Open in Obsidian'))),
    h('div', { class: 'soft small', id: 'savestate', role: 'status' }, S.edit ? S.edit.state || 'This is the same file Obsidian uses. It saves as you type.' : name),
    S.edit ? editor() : [!sec.extra && !L.parseNote(text, name).sections.every((s) => s.start < 0) && h('label', { class: 'row', style: { minHeight: '44px', fontWeight: 700, cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: sec.taught, onchange: () => tick(path, [sec.i], !sec.taught) }), 'Taught'),
      render(rest, { path, files, store, zoom, mark: sec.mark, onWiki: wiki, onMark: (hd) => mark(path, sec.i, hd, !(sec.mark && sec.mark.head === hd)), onTick: (line) => saveNote(path, (t) => L.toggleBox(t, sec.i, line + (sec.start >= 0 ? 1 : 0), name)) }),
      h('div', { class: 'row sp', style: { marginTop: '24px' } }, step(-1) || h('span'), step(1))]);
  if (!pages.length) return h('div', { class: 'pair' }, art);
  S.pageNo = Math.min(S.pageNo, pages.length - 1); const src = pages[S.pageNo], num = Number((/p0*(\d+)\.\w+$/.exec(src) || [])[1]);
  const aside = h('aside', { class: 'card book' }, h('header', null, h('b', null, 'Book page ' + (num || S.pageNo + 1), h('span', { class: 'soft', style: { fontWeight: 400 } }, '  ' + (S.pageNo + 1) + ' of ' + pages.length)), h('div', { class: 'row nowrap', style: { gap: 0 } }, h('button', { type: 'button', class: 'icon', 'aria-label': 'Previous page', disabled: !S.pageNo, onclick: () => { S.pageNo--; paint(); } }, icon('left')), h('button', { type: 'button', class: 'icon', 'aria-label': 'Next page', disabled: S.pageNo >= pages.length - 1, onclick: () => { S.pageNo++; paint(); } }, icon('right')))),
    h('div', { class: 'pg' }, h('img', { 'data-src': decodeURI(src), alt: 'Book page ' + (num || S.pageNo + 1) })));
  pictures(aside, path, files, store, zoom); return h('div', { class: 'pair' }, art, aside);
}
function editor() {
  const E = S.edit, box = h('textarea', { class: 'edit', id: 'editbox', value: E.text, spellcheck: 'false', 'aria-label': 'Note text' });
  const put = (a, z, line) => { const t = box.value, one = line ? t.lastIndexOf('\n', box.selectionStart - 1) + 1 : box.selectionStart, end = box.selectionEnd, sel = t.slice(one, end); box.focus(); box.setSelectionRange(one, end); const add = a + (sel || (z ? 'text' : '')) + z; if (!document.execCommand('insertText', false, add)) { box.setRangeText(add, one, end); } box.setSelectionRange(one + a.length, one + add.length - z.length); typed(); };
  const typed = () => { E.text = box.value; say('Not saved yet'); clearTimeout(E.timer); E.timer = setTimeout(saveEdit, 900); };
  box.addEventListener('input', typed);
  box.addEventListener('paste', async (e) => { const file = [...e.clipboardData.files].find((x) => /^image\//.test(x.type)); if (!file) return; e.preventDefault(); try { const dir = E.path.split('/3-notes/')[0] + '/3-notes/', up = E.path.slice(dir.length).split('/').length - 1, r = await store.upload(dir + 'images/pasted-' + L.iso(new Date()) + '.' + (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg'), file); put('![](' + '../'.repeat(up) + r.path.slice(dir.length) + ')', '', false); } catch (x) { toast(x.message); } });
  const tools = [['Bold', '**', '**'], ['Heading', '### ', '', 1], ['List', '- ', '', 1], ['Tick box', '- [ ] ', '', 1], ['Mistakes box', '> [!warning] Common mistakes\n> - ', '', 1], ['Hidden answers', '> [!success]- Answers\n> 1. ', '', 1]];
  return h('div', { class: 'col', style: { marginTop: '10px' } }, h('div', { class: 'row', style: { gap: '6px' }, role: 'toolbar', 'aria-label': 'Formatting' }, tools.map(([n, a, z, l]) => h('button', { type: 'button', class: 'btn small', onmousedown: (e) => e.preventDefault(), onclick: () => put(a, z, l) }, n)),
    h('label', { class: 'row small', style: { minHeight: '44px' } }, h('input', { type: 'checkbox', checked: E.whole, onchange: async () => { await saveEdit(); const t = S.notes[E.path.split('/')[0]][E.path]; E.whole = !E.whole; E.text = E.whole ? t : L.sectionText(t, E.i, E.path.split('/').pop()); paint(); } }), 'Whole file')), box);
}
const say = (t) => { S.edit && (S.edit.state = t); const el = document.getElementById('savestate'); if (el) el.textContent = t; };
async function saveEdit() {
  const E = S.edit; if (!E) return; clearTimeout(E.timer); const text = E.text, name = E.path.split('/').pop(), folder = E.path.split('/')[0];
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

function fileRow(f) {
  const name = f.path.split('/').pop(), size = f.size > 1e6 ? Math.round(f.size / 1e6) + ' MB' : Math.max(1, Math.round((f.size || 0) / 1e3)) + ' KB', web = /\.(pdf|png|jpe?g|webp|gif|mp4|mp3)$/i.test(name);
  const open = safely(async () => {
    if (laptop && !web) { await store.api('POST', 'open', { path: f.path }); return toast('Opening ' + name); }
    const w = web && laptop ? window.open('about:blank') : null; if (!laptop) toast('Opening ' + name, 60000); const u = await store.url(f.path); if (w) return void (w.location = u);
    document.querySelector('.toast')?.remove(); const a = h('a', { href: u, target: '_blank', ...(web ? {} : { download: name }) }); document.body.append(a); a.click(); a.remove();
  });
  return h('div', { class: 'file' }, h('div', { class: 'grow' }, h('div', { class: 'b', style: { overflowWrap: 'anywhere' } }, name), h('div', { class: 'soft small' }, f.path.split('/').slice(1, -1).join(' / ') + (f.size ? ', ' + size : ''))), btn('Open', open));
}
function filesView(f, keep, to, empty) {
  const list = store.under(f).filter((x) => keep(x.path)).sort((a, b) => L.byName(a.path, b.path)), folder = h('select', { 'aria-label': 'Save in' }, ['1-textbook', '1-workbook', '2-resources', '3-notes', '4-revision'].map((x) => h('option', { value: x }, x))); folder.value = to;
  const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: safely(async () => { for (const x of input.files) { toast('Adding ' + x.name, 60000); await store.upload(f + '/' + folder.value + '/' + x.name.replace(/[\\/:*?"<>|]/g, '-'), x); } toast('Added'); await (laptop && store.refresh()); paint(); }) });
  return h('section', { class: 'card' }, list.length ? list.map(fileRow) : h('p', { class: 'soft' }, empty), h('div', { class: 'row', style: { marginTop: '14px' } }, btn('Add files', () => input.click(), 'go'), h('span', { class: 'soft' }, 'to'), h('div', { style: { width: '170px' } }, folder), input, laptop && btn('Open the folder', safely(() => store.api('POST', 'open', { path: f })))));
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
  const path = f + '/progress.md', files = new Set(store.files.map((x) => x.path)); if (S.log?.path !== path) { S.log = { path, text: null }; store.read(path).then((t) => { S.log = { path, text: t }; paint(); }).catch(() => { S.log = { path, text: '' }; paint(); }); }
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
  const s = store.settings, v = { owner: s.owner, repo: s.repo, appRepo: s.appRepo, token: '' }, box = (k, label, type = 'text', more = {}) => h('div', { style: { flex: '1 1 200px' } }, field(label, h('input', { type, id: 's-' + k, value: v[k], autocomplete: 'off', spellcheck: 'false', oninput: (e) => { v[k] = e.target.value; }, ...more })));
  const url = { v: s.calUrl };
  return [
    h('section', { class: 'card col' }, h('h2', null, 'GitHub backup'), store.status.ready ? [h('p', null, 'Connected to ' + s.owner + '/' + s.repo + '. Every change is backed up by itself.'), store.status.big?.length > 0 && h('p', { class: 'amber' }, 'Too big for GitHub, so not backed up: ' + store.status.big.map((x) => x.split('/').pop()).join(', ') + '. It stays in your folder.'), h('div', null, btn('Disconnect', safely(async () => { store.settings = await store.api('POST', 'disconnect', {}); paint(); }), 'bad'))]
      : h('ol', { class: 'steps' },
        h('li', null, h('div', null, h('b', null, 'Make two repositories'), h('span', { class: 'soft' }, 'Press each button, then “Create repository”. Leave everything else as it is.'), h('div', { class: 'row' }, out('https://github.com/new?name=my-classes-notes&visibility=private&description=Private+backup+of+my+classes', '1. Private, for your notes'), out('https://github.com/new?name=my-classes-app&visibility=public&description=My+Classes+app', '2. Public, for the phone app')))),
        h('li', null, h('div', null, h('b', null, 'Make a key'), h('span', { class: 'soft' }, 'Under Repository access choose “Only select repositories” and pick both. Then press Generate token and copy it.'), out('https://github.com/settings/personal-access-tokens/new?name=My+Classes+app&description=Backup+and+phone+app&expires_in=365&contents=write&pages=write', 'Make the key on GitHub'))),
        h('li', null, h('div', { style: { alignItems: 'stretch' } }, h('b', null, 'Paste it here'), h('div', { class: 'row end' }, box('owner', 'GitHub name', 'text', { placeholder: 'your-name' }), box('repo', 'Private repository'), box('token', 'Key', 'password', { placeholder: 'github_pat_' })), h('div', null, btn('Connect', safely(async () => { if (!v.owner.trim() || !v.token.trim()) return toast('Write your GitHub name and paste the key'); await store.saveSettings(v); toast('Connected. The first backup is starting, it can take a while.'); paint(); }), 'go')), h('span', { class: 'soft small' }, 'The key stays on this laptop, outside your OneDrive folder.'))))),
    h('section', { class: 'card col' }, h('h2', null, 'Google Calendar'), s.calUrl ? [h('p', null, 'Connected. Changes save both ways.', cal.error && h('span', { class: 'warn' }, ' ' + cal.error)), h('div', { class: 'row' }, btn('Check now', safely(async () => { await cal.pull(); toast(cal.error || 'Working. ' + cal.events.length + ' events read.', 7000); paint(); })), btn('Disconnect', safely(async () => { await store.saveSettings({ calUrl: '' }); paint(); }), 'bad'))]
      : h('ol', { class: 'steps' },
        h('li', null, h('div', null, h('b', null, 'Copy the script'), h('div', { class: 'row' }, btn('Copy the script', safely(async () => { const { code } = await store.api('GET', 'script'); await navigator.clipboard.writeText(code); toast('Copied'); }), 'go'), out('https://script.google.com/home/projects/create', 'Open Google Apps Script')), h('span', { class: 'soft' }, 'Use the Google account that has your calendar. Delete what is in the editor and paste.'))),
        h('li', null, h('div', null, h('b', null, 'Turn on the calendar'), h('span', { class: 'soft' }, 'On the left, press + next to Services, pick Google Calendar API, then Add.'))),
        h('li', null, h('div', null, h('b', null, 'Deploy'), h('span', { class: 'soft' }, 'Deploy, New deployment, type Web app. Execute as: Me. Who has access: Anyone. Then Deploy and allow it. Google warns that it does not know the app, because you just made it: press Advanced, then Go to the project.'), h('span', { class: 'soft' }, '“Anyone” is needed so the app can reach it. Without the key in the script, nobody gets an answer.'))),
        h('li', null, h('div', { style: { alignItems: 'stretch' } }, h('b', null, 'Paste the web app address'), h('div', { class: 'row end' }, h('div', { class: 'grow' }, field('Address', h('input', { type: 'url', id: 's-cal', placeholder: 'https://script.google.com/macros/s/.../exec', oninput: (e) => { url.v = e.target.value; } }))), btn('Connect', safely(async () => { await store.saveSettings({ calUrl: url.v }); await cal.pull(); if (cal.error) { toast(cal.error, 9000); } else toast('Connected. ' + cal.events.length + ' events read.'); paint(); }), 'go')))))),
    h('section', { class: 'card col' }, h('h2', null, 'Phone'), !store.status.ready ? h('p', { class: 'soft' }, 'Connect GitHub first.') : h('ol', { class: 'steps' },
      h('li', null, h('div', null, h('b', null, 'Put the phone app online'), h('span', { class: 'soft' }, 'Only the app goes in the public repository, never your notes or students.'), btn(s.phoneUrl ? 'Upload it again' : 'Upload the phone app', safely(async () => { toast('Uploading', 60000); const r = await store.api('POST', 'phone', {}); store.settings.phoneUrl = r.url; paint(); r.pages ? toast('Done. The page is ready in about two minutes.', 8000) : dialog('One more step on GitHub', h('div', { class: 'col' }, h('p', null, 'Under “Branch” choose main and /docs, then Save. The page is ready about two minutes later.'), h('div', null, out(r.pagesSettings, 'Open the page settings')))); }), 'go'))),
      h('li', null, h('div', null, h('b', null, 'Open it on your phone'), s.phoneUrl ? h('span', null, 'In Chrome on the phone, open ', h('b', { class: 'lit' }, s.phoneUrl), ' and choose Add to Home screen from the menu.') : h('span', { class: 'soft' }, 'The address shows here after the upload.'))),
      h('li', null, h('div', null, h('b', null, 'Scan to connect'), h('span', { class: 'soft' }, 'In the phone app press “Scan the code” and point it here. Don’t share this code: it opens your notes.'), btn('Show the code', safely(async () => { const p = await store.api('GET', 'pair'); if (!window.qrcode) await new Promise((r) => { const x = h('script', { src: 'vendor/qrcode.js' }); x.onload = r; document.head.append(x); }); const q = window.qrcode(0, 'M'); q.addData(JSON.stringify(p)); q.make(); const box = h('div', { id: 'qr' }); box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); dialog('Scan with the phone app', h('div', { class: 'col' }, box, btn('Copy as text instead', async () => { await navigator.clipboard.writeText(JSON.stringify(p)); toast('Copied. Paste it in the phone app.'); }))); })))))),
    h('section', { class: 'card col' }, h('h2', null, 'This laptop'), h('p', { class: 'soft' }, 'Notes folder: ' + s.root), s.windows && h('label', { class: 'row nowrap' }, h('input', { type: 'checkbox', checked: s.autostart, onchange: safely(async (e) => { store.settings = await store.api('POST', 'autostart', { on: e.target.checked }); toast(store.settings.autostart ? 'On. Changes in Obsidian are backed up even when this window is closed.' : 'Off'); paint(); }) }), 'Start with Windows, so changes in Obsidian are always backed up'))];
}
function phoneSettings() {
  if (store.status.ready) return [h('section', { class: 'card col' }, h('h2', null, 'Connected'), h('p', null, 'Notes come from ' + store.settings.o + '/' + store.settings.r + '. ' + (store.calendarOn ? 'Google Calendar is connected.' : 'Google Calendar is not connected on the laptop yet. Connect it there, then scan the code again.')), h('div', { class: 'row' }, btn('Scan the code again', connect), btn('Disconnect this phone', async () => { if (await ask('Disconnect this phone?', store.status.waiting ? 'Some changes have not been sent yet. They will be lost.' : 'Your notes stay on the laptop and GitHub. The copy on this phone is removed.', 'Disconnect')) { await store.forget(); location.reload(); } }, 'bad'))),
    h('section', { class: 'card col' }, h('h2', null, 'Without internet'), h('p', { class: 'soft' }, 'All note text is already on this phone. Keep a class to save its pictures and book pages too.'), store.folders().map((f) => h('div', { class: 'file' }, h('div', { class: 'grow' }, nice(f)), btn('Keep on this phone', safely(async (e) => { const b = e.target; b.disabled = true; await store.keep(f, (n, all) => { b.textContent = n + ' of ' + all; }); b.textContent = 'Kept'; })))))];
  return h('section', { class: 'card col' }, h('h2', null, 'Connect to your laptop'), h('ol', { class: 'steps' }, h('li', null, h('div', null, 'On the laptop, open My Classes, then Settings, then Phone, and press “Show the code”.')), h('li', null, h('div', null, btn('Scan the code', connect, 'go')))));
}
async function connect() {
  const text = h('textarea', { rows: 3, placeholder: 'Or paste the text here' }), video = h('video', { playsinline: true, muted: true, style: { width: '100%', borderRadius: '10px', background: '#000' } }), msg = h('div', { class: 'warn small', role: 'alert' }); let stream, stop = false;
  const use = async (raw) => { let p; try { p = JSON.parse(raw); if (p.a !== 'my-classes' || !p.t) throw 0; } catch { msg.textContent = 'That is not the code from My Classes'; return false; } msg.textContent = 'Connecting'; try { await store.pair(p); } catch (e) { msg.textContent = e.message; return false; } d.close(); S.notes = {}; toast('Connected'); cal.pull(); go('today'); paint(); return true; };
  const d = dialog('Scan the code', h('div', { class: 'col' }, video, msg, text, btn('Connect with the text', () => use(text.value.trim()))));
  d.addEventListener('close', () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); });
  if (!('BarcodeDetector' in window)) { video.remove(); msg.textContent = 'This browser cannot scan. Use Chrome, or paste the text.'; return; }
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); video.srcObject = stream; await video.play(); } catch { video.remove(); msg.textContent = 'The camera is off for this page. Allow it, or paste the text.'; return; }
  const eye = new BarcodeDetector({ formats: ['qr_code'] });
  while (!stop) { try { const [c] = await eye.detect(video); if (c && await use(c.rawValue)) return; } catch {} await new Promise((r) => setTimeout(r, 300)); }
}

/* ================= start ================= */
store.addEventListener('status', paintBackup);
store.addEventListener('data', () => { if (page() !== 'notes' && page() !== 'settings') paint(); });
store.addEventListener('files', async (e) => {
  const folders = new Set((e.detail || []).map((p) => p.split('/')[0]));
  for (const f of folders) if (S.notes[f]) { const n = await store.notes(f).catch(() => null); if (n) S.notes[f] = n; }
  if (S.log && e.detail?.includes(S.log.path)) S.log = null;
  if (!S.edit && !document.querySelector('dialog') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) paint();
});
// a second look when she comes back to the window, in case a change in Obsidian was missed
addEventListener('focus', async () => { const f = page() === 'notes' && !S.edit && S.cls; if (!laptop || !S.notes[f]) return; const n = await store.notes(f).catch(() => null); if (n && !S.edit && JSON.stringify(n) !== JSON.stringify(S.notes[f])) { S.notes[f] = n; paint(); } });
addEventListener('hashchange', async () => { if (S.edit) { await saveEdit(); S.edit = null; } paint(); scrollTo(0, 0); });
addEventListener('beforeunload', (e) => { if (S.edit?.state === 'Not saved yet') { saveEdit(); e.preventDefault(); } });
let wide = innerWidth > 760; addEventListener('resize', () => { if (wide !== innerWidth > 760) { wide = !wide; S.shut = wide ? localStorage.shut === '1' : true; paint(); } });
let shownDay = today(); setInterval(() => { if (shownDay !== today()) { shownDay = today(); paint(); } }, 60000);
if (!laptop && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
(async () => {
  try { await store.init(); } catch (e) { root.replaceChildren(h('main', null, h('h1', null, 'My Classes could not open'), h('p', null, e.message))); return; }
  if (!laptop && !store.status.ready && !location.hash) location.hash = 'settings';
  paint(); cal.load().catch((e) => toast(e.message));
})();
