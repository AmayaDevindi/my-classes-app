// Shared logic. Used by the laptop server, the screens and the tests.

export const DATA_FILE = '_app/data.json';
export const EXTRA = /^(lessons?|parts in this lesson|contents|textbook|workbook.*|key terms.*|write in your book|answers|map.*|how to use.*)$/i;
const TAUGHT = /^- \[([ xX])\] Taught\s*$/;
const MARK = /^> \[!bookmark\]/i;

/* ---------- records: every record has t (time changed), newest wins ---------- */

export const emptyData = () => ({ v: 1, students: {}, classes: {}, payments: {}, tasks: {}, plans: {} });
const TABLES = ['students', 'classes', 'payments', 'tasks', 'plans'];

export function mergeData(a, b) {
  const out = emptyData();
  for (const table of TABLES) {
    const x = (a && a[table]) || {}, y = (b && b[table]) || {};
    for (const id of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const p = x[id], q = y[id];
      out[table][id] = !p ? q : !q ? p : (q.t || 0) > (p.t || 0) ? q : p;
    }
  }
  return out;
}
export const sameData = (a, b) => stable(a) === stable(b);
export function stable(v) {
  return JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x, 1);
}
export const live = (table) => Object.entries(table || {}).filter(([, r]) => !r.del).map(([id, r]) => ({ id, ...r }));
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- the three parts of the app ---------- */

// A folder is "Test-G8-Maths" for a class, or "BA/Year 2/Semester 3/DA2142 Database Management" for a module.
export const DEGREES = ['BA', 'BIT'];
export const MODES = [...DEGREES, 'Classes'];
export const SUBFOLDERS = ['1-outline', '2-lectures', '3-notes', '4-practice', '5-past-papers', '6-assignments', '7-resources'];
export const modeOf = (path) => DEGREES.find((d) => path === d || String(path).startsWith(d + '/')) || 'Classes';
export const folderOf = (path) => path.split('/').slice(0, modeOf(path) === 'Classes' ? 1 : 4).join('/');
const NOT_MODULES = /^([_.]|0-|Other$)/i;
export function modulesOf(files, degree) {
  const out = [];
  for (const f of files) {
    const m = f.dir && /^(BA|BIT)\/(Year \d+)\/(Semester \d+)\/([^/]+)$/.exec(f.path);
    if (!m || m[1] !== degree || NOT_MODULES.test(m[4])) continue;
    const c = /^([A-Z]{2,4}\d{4})\s+(.+)$/.exec(m[4]);
    out.push({ folder: f.path, year: m[2], semester: m[3], code: c ? c[1] : '', title: c ? c[2] : m[4] });
  }
  return out.sort((a, b) => byName(a.folder, b.folder));
}
// First-year modules wait until she adds them, even when the folder has files.
export const isAdded = (folder, plans) => plans?.[folder]?.added ?? !folder.includes('/Year 1/');

/* ---------- deadlines ---------- */

export const REMIND_DAYS = [14, 7, 2];
// Minutes before the start. An all-day deadline starts at midnight, so its reminders are moved to 9 in the morning.
export const reminders = (allDay) => REMIND_DAYS.map((d) => d * 1440 - (allDay ? 540 : 0));
// Deadlines of the two degrees that are two days apart or less. list = [{ title, date, mode }]
export function clashes(list) {
  const out = [], a = list.filter((x) => x.mode === 'BA'), b = list.filter((x) => x.mode === 'BIT');
  for (const x of a) for (const y of b) if (Math.abs(gap(x.date, y.date)) <= 2) out.push([x, y]);
  return out;
}
export const daysLeft = (date, today) => { const n = gap(today, date); return n < 0 ? 'Late by ' + -n + (n === -1 ? ' day' : ' days') : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n + ' days left'; };

/* ---------- dates and money ---------- */

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const p2 = (n) => String(n).padStart(2, '0');
export const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
export const day = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
export const gap = (a, b) => Math.round((day(b) - day(a)) / 86400000);
export const monday = (s) => addDays(s, -((day(s).getDay() + 6) % 7));
export const shortDate = (s) => day(s).getDate() + ' ' + MONTHS[day(s).getMonth()].slice(0, 3);
export const longDate = (s) => DAYS[day(s).getDay()] + ' ' + day(s).getDate() + ' ' + MONTHS[day(s).getMonth()];
export const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const hhmm = (m) => p2(Math.floor(m / 60)) + ':' + p2(m % 60);
const clock = (m) => (Math.floor(m / 60) % 12 || 12) + ':' + p2(m % 60);
const half = (m) => (m < 720 || m >= 1440 ? ' am' : ' pm');
export const span = (a, b) => clock(a) + (half(a) === half(b) ? '' : half(a)) + ' to ' + clock(b) + half(b);
export const rs = (n) => 'Rs ' + Math.round(n).toLocaleString('en-US');

/* ---------- fees ---------- */

export const studentName = (s) => s.name + ', ' + (s.grade ? 'Grade ' + s.grade + ' ' : '') + s.subject;
export const eachClass = (s) => s.fee / (s.per || 1);
export const payKey = (classId, studentId) => classId + '|' + studentId;

export function feeRows(data, today) {
  const classes = live(data.classes), pays = data.payments || {};
  const students = live(data.students).sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
  return students.map((s) => {
    const mine = classes.filter((c) => c.who.includes(s.id)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
      .map((c) => { const p = pays[payKey(c.id, s.id)]; return { ...c, paid: p && !p.del ? p : null }; });
    const open = mine.filter((c) => !c.paid && c.date <= today);
    return { student: s, classes: mine, open, due: open.length * eachClass(s), coming: !!(s.from && s.from > today) && !mine.length };
  });
}

// One line per student per payment day.
export function payments(data) {
  const by = {};
  for (const [key, p] of Object.entries(data.payments || {})) {
    if (p.del) continue;
    const [cid, sid] = key.split('|'), c = data.classes[cid], s = data.students[sid];
    if (!s) continue;
    const id = p.on + '|' + sid;
    by[id] = by[id] || { on: p.on, sid, student: s, amount: 0, keys: [], dates: [], t: 0 };
    by[id].amount += p.amount; by[id].keys.push(key); by[id].t = Math.max(by[id].t, p.t || 0);
    if (c) by[id].dates.push(c.date);
  }
  return Object.values(by).map((x) => ({ ...x, dates: x.dates.sort() })).sort((a, b) => b.on.localeCompare(a.on) || b.t - a.t);
}

// Which students a calendar event is about, e.g. "Ann & Ben - G7 ICT | Cat - G4 Maths".
export function studentsIn(title, students) {
  const found = new Set(), names = [];
  for (const s of students) for (const n of [s.name, ...(s.also || [])]) names.push([n.toLowerCase(), s]);
  names.sort((a, b) => b[0].length - a[0].length);
  for (let part of title.toLowerCase().split('|')) {
    for (const n of new Set(names.map((x) => x[0]))) {
      if (!new RegExp('(^|[^a-z])' + n.replace(/[^a-z0-9 ]/g, '\\$&') + '($|[^a-z])').test(part)) continue;
      const same = names.filter((x) => x[0] === n).map((x) => x[1]);
      const hit = same.filter((s) => part.includes(s.subject.toLowerCase()) || (/maths?/i.test(s.subject) && /math/.test(part)));
      hit.forEach((s) => found.add(s.id));
      part = part.split(n).join(' ');
    }
  }
  return [...found];
}

/* ---------- notes: ticks and the bookmark are lines inside the Obsidian file ---------- */

const eol = (t) => (t.includes('\r\n') ? '\r\n' : '\n');
const split = (t) => t.split(/\r?\n/);
const plain = (s) => s.replace(/[*`]/g, '').trim();

export function parseNote(text, name) {
  const lines = split(text), sections = [];
  let code = false, front = false;
  lines.forEach((l, i) => {
    if (i === 0 && l === '---') { front = true; return; }
    if (front) { if (l === '---') front = false; return; }
    if (/^```/.test(l)) code = !code;
    const m = !code && l.match(/^## (.+)$/);
    if (m) sections.push({ title: plain(m[1]), start: i });
  });
  if (!sections.length) sections.push({ title: (name || 'Note').replace(/\.md$/, ''), start: -1 });
  sections.forEach((s, k) => {
    s.i = k;
    s.end = k + 1 < sections.length ? sections[k + 1].start : lines.length;
    s.taught = false; s.mark = null;
    let head = '';
    for (let j = s.start + 1; j < s.end; j++) {
      const l = lines[j], t = l.match(TAUGHT);
      if (t) s.taught = t[1] !== ' ';
      if (/^### /.test(l)) head = plain(l.slice(4));
      if (MARK.test(l)) s.mark = { head };
    }
    s.extra = EXTRA.test(s.title);
  });
  if (sections.every((s) => s.extra)) sections[0].extra = false;
  const top = lines.find((l) => /^# /.test(l));
  return { title: top ? plain(top.slice(2)) : '', sections, lines };
}
export const parts = (note) => note.sections.filter((s) => !s.extra);
export const sectionText = (text, i, name) => { const n = parseNote(text, name), s = n.sections[i]; return n.lines.slice(Math.max(0, s.start), s.end).join('\n').replace(/\s+$/, ''); };

export function replaceSection(text, i, body, name) {
  const n = parseNote(text, name), s = n.sections[i], nl = eol(text);
  const tail = s.end < n.lines.length ? [''] : /\n$/.test(text) ? [''] : [];
  return [...n.lines.slice(0, Math.max(0, s.start)), ...split(body.replace(/\s+$/, '')), ...tail, ...n.lines.slice(s.end)].join(nl);
}
export function setTaught(text, i, on, name) {
  const n = parseNote(text, name), s = n.sections[i], line = '- [' + (on ? 'x' : ' ') + '] Taught';
  const at = n.lines.findIndex((l, j) => j > s.start && j < s.end && TAUGHT.test(l));
  if (at >= 0) n.lines[at] = line; else n.lines.splice(s.start + 1, 0, line);
  return n.lines.join(eol(text));
}
export function clearMark(text) {
  const lines = split(text), out = [];
  for (let j = 0; j < lines.length; j++) {
    if (MARK.test(lines[j])) { if (lines[j + 1] === '' && (j === 0 || lines[j - 1] !== '')) j++; continue; }
    out.push(lines[j]);
  }
  return out.join(eol(text));
}
export function setMark(text, i, head, name) {
  text = clearMark(text);
  const n = parseNote(text, name), s = n.sections[i];
  let at = s.start;
  for (let j = s.start + 1; j < s.end; j++) {
    if (!head && TAUGHT.test(n.lines[j])) at = j;
    if (head && /^### /.test(n.lines[j]) && plain(n.lines[j].slice(4)) === head) { at = j; break; }
  }
  n.lines.splice(at + 1, 0, '> [!bookmark] Stopped here', '');
  return n.lines.join(eol(text));
}
// Tick any other tick box in the note. line counts from the top of the section.
export function toggleBox(text, i, line, name) {
  const n = parseNote(text, name), j = Math.max(0, n.sections[i].start) + line;
  n.lines[j] = n.lines[j].replace(/\[([ xX])\]/, (m, c) => (c === ' ' ? '[x]' : '[ ]'));
  return n.lines.join(eol(text));
}
export const isHidden = (l) => TAUGHT.test(l) || MARK.test(l);

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const byName = (a, b) => natural.compare(a, b);

// The lesson list for one class. files: { path: text } for its 3-notes folder.
// Some classes follow the school's order, not the book's: plan.terms = [{ name, files: [paths in order] }, ...]. Notes in no list go in the last term.
// plan.covered = { 'path#heading': 'term name' } : parts already taught in another term's lesson, so they do not count twice.
export function lessons(files, plan) {
  const terms = plan?.terms?.length ? plan.terms : null, covered = (terms && plan.covered) || {};
  const place = (p) => { const i = terms.findIndex((t) => t.files.includes(p)), n = i < 0 ? terms.length - 1 : i, k = terms[n].files.indexOf(p); return [n, k < 0 ? 1e6 : k]; };
  const list = Object.keys(files).filter((p) => /\.md$/i.test(p)).sort((a, b) => { if (terms) { const x = place(a), y = place(b); if (x[0] !== y[0] || x[1] !== y[1]) return x[0] - y[0] || x[1] - y[1]; } return byName(a, b); }).map((path) => {
    const file = path.split('/').pop(), note = parseNote(files[path], file); if (terms) for (const s of note.sections) if (covered[path + '#' + s.title]) { s.extra = true; s.covered = covered[path + '#' + s.title]; }
    const ps = parts(note);
    const plan = /^00\b/.test(file), done = !plan && ps.every((s) => s.taught), marked = note.sections.find((s) => s.mark);
    const group = terms ? terms[place(path)[0]].name : path.split('/3-notes/')[1].split('/').slice(0, -1).join('/');
    return { path, group, term: terms ? place(path)[0] : -1, name: file.replace(/\.md$/i, ''), note, parts: ps, plan, done, marked, partly: !plan && !done && (ps.some((s) => s.taught) || !!marked) };
  });
  const real = list.filter((l) => !l.plan);
  const current = real.find((l) => l.marked && !l.done) || real.find((l) => l.partly) || real.find((l) => !l.done) || null;
  const stopped = real.find((l) => l.marked);
  const next = current && (current.parts.find((s) => !s.taught) || current.parts[0]);
  return { list, current, next, stopped, where: stopped
    ? 'Stopped at ' + stopped.marked.title + (stopped.marked.mark.head ? ', ' + stopped.marked.mark.head : '')
    : next ? 'Next: ' + (/\d/.test(next.title) ? '' : current.name + ', ') + next.title : real.length ? 'All lessons done' : 'No notes yet' };
}

/* ---------- class log in progress.md ---------- */

export function addToLog(text, row) {
  const nl = eol(text || '\n'), lines = split(text || '# Progress\n');
  let h = lines.findIndex((l) => /^## Class log/i.test(l));
  if (h < 0) { lines.push('', '## Class log', '| Date | Pages | What we did | Homework |', '|---|---|---|---|'); h = lines.length - 4; }
  let t = lines.findIndex((l, i) => i > h && /^\|/.test(l));
  if (t < 0) { lines.splice(h + 1, 0, '| Date | Pages | What we did | Homework |', '|---|---|---|---|'); t = h + 1; }
  let end = t; while (/^\|/.test(lines[end + 1] || '')) end++;
  const clean = (x) => String(x || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, '; ').trim();
  const cells = lines[t].split('|').slice(1, -1).map((c) => {
    c = c.trim().toLowerCase();
    return clean(/date/.test(c) ? row.date : /page/.test(c) ? row.pages : /home/.test(c) ? row.homework : /did/.test(c) ? row.did : /workbook/.test(c) ? row.book : '');
  });
  lines.splice(end + 1, 0, '| ' + cells.join(' | ') + ' |');
  return lines.join(nl);
}

// The last filled row of the class log, as { date, pages, did, homework }.
export function lastLog(text) {
  const lines = split(text || ''), h = lines.findIndex((l) => /^## Class log/i.test(l)); if (h < 0) return null;
  const rows = []; for (let i = h + 1; i < lines.length && !/^## /.test(lines[i]); i++) if (/^\|/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
  if (rows.length < 3) return null; const head = rows[0].map((c) => c.toLowerCase()), row = rows.at(-1); if (!row.some(Boolean)) return null;
  const get = (re) => row[head.findIndex((c) => re.test(c))] || ''; return { date: get(/date/), pages: get(/pages?$/), did: get(/did/), homework: get(/homework/) };
}

// Drawings and highlights: keep every mark from both sides, the newer one when both changed it.
export function mergeMarks(a, b) {
  const m = new Map(); for (const x of [...(a.marks || []), ...(b.marks || [])]) { const o = m.get(x.id); if (!o || String(x.modified || '') > String(o.modified || '')) m.set(x.id, x); }
  return { v: 1, marks: [...m.values()] };
}
