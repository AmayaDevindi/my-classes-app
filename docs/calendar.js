// The week from Google Calendar. Changes are saved to Google Calendar too.
import { iso, addDays, gap, monday, mins, hhmm, span, longDate, MONTHS, day, reminders } from './lib.js';
import { h, icon, btn, field, toast, dialog } from './ui.js';
const COLOURS = { 1: '#7986cb', 2: '#33b679', 3: '#8e24aa', 4: '#e67c73', 5: '#f6bf26', 6: '#f4511e', 7: '#039be5', 8: '#616161', 9: '#3f51b5', 10: '#0b8043', 11: '#d50000' };
const CLASS = '10', GREEN = '#227a53';
// The colour of each part, on the screen and in Google Calendar (9 is Blueberry, 3 is Grape).
export const PAINT = { BA: '#2b67a8', BIT: '#7a4bab', Classes: GREEN, Other: '#5a6066' };
const GOOGLE = { BA: '9', BIT: '3', Classes: CLASS, Other: '' };
const ink = (c) => { const n = parseInt(c.slice(1), 16), f = (x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; return .2126 * f(n >> 16) + .7152 * f((n >> 8) & 255) + .0722 * f(n & 255) > .2 ? '#101513' : '#fff'; };
export const today = () => iso(new Date());

export class Calendar {
  constructor(store, changed) { this.store = store; this.changed = changed; this.week = monday(today()); this.events = []; this.calendars = []; this.mode = 'Classes'; this.guess = () => ''; this.modules = () => []; this.queue = JSON.parse(localStorage.calQueue || '[]'); }
  async load() {
    const c = await this.store.calendarCache(); this.take(c); this.changed();
    this.pull();
    setInterval(() => { if (!document.hidden) this.pull(); }, 300000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (this.pulled || 0) > 60000) this.pull(); });
    addEventListener('online', () => this.pull());
  }
  take(c) { this.events = (c.events || []).map((e) => ({ ...e })); this.calendars = c.calendars || []; this.at = c.at || ''; for (const q of this.queue) this.apply(q); }
  async pull() {
    if (!this.store.calendarOn || this.pulling) return; this.pulling = true;
    try {
      while (this.queue.length) { const r = await this.store.calendar(this.queue[0]); if (r.error) toast('Google Calendar: ' + r.error); this.queue.shift(); this.save(); }
      const n = this.edits || 0, r = await this.store.calendar({ op: 'list', from: addDays(today(), -120) + 'T00:00:00Z', to: addDays(today(), 400) + 'T00:00:00Z' });
      if (r.error) throw new Error(r.error);
      if (n === (this.edits || 0)) this.take(r); this.old = r.events.length > 0 && r.events[0].mode === undefined;
      this.error = ''; this.pulled = Date.now();
    } catch (e) { this.old = false; this.error = e.code === 503 || e.message === 'offline' ? 'No internet. Showing the last copy.' : e.message; }
    this.pulling = false; this.changed();
  }
  save() { localStorage.calQueue = JSON.stringify(this.queue); }
  apply(q) {
    const hit = (e) => q.scope === 'later' && q.series ? e.series === q.series && e.start.slice(0, 10) >= q.day : e.id === q.id;
    if (q.op === 'delete') this.events = this.events.filter((e) => !hit(e));
    if (q.op === 'update') { const s = q.scope === 'later' ? gap(q.day, q.event.start.slice(0, 10)) : 0; this.events = this.events.map((e) => !hit(e) ? e : e.id === q.id ? { ...e, ...q.event } : { ...e, ...q.event, start: addDays(e.start, s) + q.event.start.slice(10), end: addDays(e.start, s) + q.event.end.slice(10) }); }
    if (q.op === 'create') for (let i = 0; i < (q.event.weekly ? 52 : 1); i++) this.events.push({ ...q.event, id: 'new' + q.key + '-' + i, cal: q.cal, series: q.event.weekly ? 'new' + q.key : '', start: addDays(q.event.start, i * 7) + q.event.start.slice(10), end: addDays(q.event.end, i * 7) + q.event.end.slice(10) });
  }
  async send(q, text) {
    if (!this.store.calendarOn) { toast('Connect Google Calendar in Settings first, then changes save there too.'); this.changed(); return; }
    this.edits = (this.edits || 0) + 1; q.key = Date.now(); this.apply(q); this.changed(); toast(text);
    try {
      if (this.queue.length) throw { code: 503 };
      const r = await this.store.calendar(q); if (r.error) { toast('Google Calendar did not save it: ' + r.error, 8000); }
      this.edits++; this.pull();
    } catch (e) { if (e.code === 503 || e.message === 'offline') { this.queue.push(q); this.save(); toast('No internet. It will be saved to Google Calendar when you are back online.'); } else { toast(e.message, 8000); this.pull(); } }
    this.changed();
  }
  // Which part an event belongs to. Events typed in Google Calendar have no mark, so the module name in the title decides.
  folderOf(e) { return e.folder || this.guess(e.title); }
  modeOf(e) { if (e.mode) return e.mode; if (this.isClass(e)) return 'Classes'; const f = this.guess(e.title); return f ? f.split('/')[0] : 'Other'; }
  // Classes shows the calendar as it always did, without the lectures of the two degrees.
  shown(e) { const m = this.modeOf(e); return this.mode === 'All' || (this.mode === 'Classes' ? m !== 'BA' && m !== 'BIT' : m === this.mode); }
  deadlines(folder) { const d = today(); return this.events.filter((e) => e.due && e.start.slice(0, 10) >= d && (folder ? this.folderOf(e) === folder : ['BA', 'BIT'].includes(this.modeOf(e)) && this.shown(e))).sort((a, b) => a.start.localeCompare(b.start)); }
  isClass(e) { return String(e.colour) === CLASS; }
  colour(e) { const m = this.modeOf(e); return m === 'BA' || m === 'BIT' ? PAINT[m] : this.isClass(e) ? GREEN : COLOURS[e.colour] || this.calendars.find((c) => c.id === e.cal)?.colour || '#0b76ad'; }
  on(d) { return this.events.filter((e) => this.shown(e) && (e.allDay ? e.start <= d && e.end > d : e.start.slice(0, 10) === d)); }
  nextUp(test) { const now = iso(new Date()) + 'T' + hhmm(new Date().getHours() * 60 + new Date().getMinutes()); return this.events.filter((e) => !e.allDay && !e.due && e.end > now && test(e)).sort((a, b) => a.start.localeCompare(b.start))[0]; }
  nextClass() { const now = iso(new Date()) + 'T' + hhmm(new Date().getHours() * 60 + new Date().getMinutes()); return this.events.filter((e) => this.isClass(e) && !e.allDay && e.end > now).sort((a, b) => a.start.localeCompare(b.start))[0]; }
  times(e) { return e.allDay ? 'All day' : span(mins(e.start.slice(11)), e.end.slice(0, 10) > e.start.slice(0, 10) ? 1439 : mins(e.end.slice(11))); }
  canWrite(e) { const c = this.calendars.find((x) => x.id === e.cal); return !c || c.write !== false; }

  view() {
    const small = innerWidth <= 760, sun = addDays(this.week, 6), m = (d) => MONTHS[day(d).getMonth()];
    const title = (m(this.week) === m(sun) ? day(this.week).getDate() : day(this.week).getDate() + ' ' + m(this.week)) + ' to ' + day(sun).getDate() + ' ' + m(sun) + ' ' + sun.slice(0, 4);
    const go = (w) => () => { this.week = w; this.scroll = null; this.changed(); };
    const note = this.error || (this.store.calendarOn ? (this.queue.length ? this.queue.length + ' change waiting to go to Google Calendar' : this.pulling ? 'Checking Google Calendar' : 'Saves to Google Calendar') : 'This is a copy from 24 December. Connect Google Calendar in Settings to make it live.');
    return h('section', { 'aria-label': 'Week calendar', class: 'col' },
      h('div', { class: 'row sp' },
        h('div', { class: 'row', style: { gap: '4px' } }, btn('Today', go(monday(today()))), h('button', { type: 'button', class: 'icon', 'aria-label': 'Previous week', onclick: go(addDays(this.week, -7)) }, icon('left')), h('button', { type: 'button', class: 'icon', 'aria-label': 'Next week', onclick: go(addDays(this.week, 7)) }, icon('right')), h('h2', null, title)),
        h('div', { class: 'row' }, h('a', { href: 'https://calendar.google.com', target: '_blank', rel: 'noopener', class: 'small' }, 'Open Google Calendar'), btn('Add to calendar', () => this.form(null, today() >= this.week && today() <= sun ? today() : this.week, 480), 'go'))),
      small ? this.list() : this.grid(), h('div', { class: 'small ' + (this.error ? 'warn' : 'soft'), role: 'status' }, note));
  }
  list() {
    const out = [];
    for (let i = 0; i < 7; i++) { const d = addDays(this.week, i), ev = this.on(d).sort((a, b) => (a.allDay ? 0 : 1) - (b.allDay ? 0 : 1) || a.start.localeCompare(b.start)); if (!ev.length && d !== today()) continue;
      out.push(h('div', { class: 'dayhead' + (d === today() ? ' lit' : '') }, longDate(d) + (d === today() ? ', today' : '')), ev.length ? ev.map((e) => h('button', { type: 'button', class: 'it', onclick: () => this.form(e) }, h('span', { class: 'bar', style: { background: this.colour(e) } }), h('span', { class: 'grow' }, h('b', null, e.title), h('br'), h('span', { class: 'soft small' }, this.times(e) + (e.place ? ', ' + e.place : ''))))) : h('div', { class: 'soft' }, 'Nothing today')); }
    return h('div', { class: 'list' }, out.length ? out : h('div', { class: 'soft', style: { padding: '10px 0' } }, 'Nothing this week'));
  }
  grid() {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(this.week, i)), slots = h('div', { class: 'slots' });
    slots.addEventListener('click', (ev) => { if (ev.target !== slots) return; const r = slots.getBoundingClientRect(); this.form(null, days[Math.min(6, Math.floor((ev.clientX - r.left) / r.width * 7))], Math.min(1410, Math.floor((ev.clientY - r.top) / 30) * 30)); });
    days.forEach((d, i) => {
      slots.append(h('i', { style: { left: i * 100 / 7 + '%' } }));
      const list = this.on(d).filter((e) => !e.allDay).map((e) => ({ e, a: mins(e.start.slice(11)), b: e.end.slice(0, 10) > d ? 1439 : Math.max(mins(e.end.slice(11)), mins(e.start.slice(11)) + 15) })).sort((x, y) => x.a - y.a || y.b - x.b);
      let group = [], lanes = [], end = 0; const close = () => { group.forEach((x) => { x.of = lanes.length; }); group = []; lanes = []; };
      for (const x of list) { if (x.a >= end) close(); let l = lanes.findIndex((t) => t <= x.a); if (l < 0) l = lanes.length; lanes[l] = x.b; x.lane = l; end = Math.max(end, x.b); group.push(x); } close();
      for (const x of list) slots.append(this.block(x, i, days, slots));
      if (d === today()) { const n = new Date(); slots.append(h('div', { class: 'nowline', style: { left: i * 100 / 7 + '%', width: 100 / 7 + '%', top: n.getHours() * 60 + n.getMinutes() + 'px' } })); }
    });
    const box = h('div', { class: 'cal', onscroll: () => { this.scroll = box.scrollTop; } }, h('div', { class: 'in' },
      h('div', { class: 'calhead' }, h('div', { class: 'gut' }), days.map((d) => h('div', { class: 'd' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day(d).getDay()], h('div', { class: 'n' + (d === today() ? ' on' : '') }, day(d).getDate()), this.on(d).filter((e) => e.allDay).map((e) => h('button', { type: 'button', class: 'all', style: { background: this.colour(e), color: ink(this.colour(e)) }, onclick: () => this.form(e) }, e.title))))),
      h('div', { class: 'grid' }, h('div', { class: 'gut hours' }, Array.from({ length: 24 }, (_, i) => h('span', { style: { top: (i ? i * 60 - 9 : 2) + 'px' } }, (i % 12 || 12) + (i < 12 ? ' am' : ' pm')))), slots)));
    const at = this.scroll ?? 420; requestAnimationFrame(() => { box.scrollTop = at; }); return box;
  }
  block({ e, a, b, lane, of }, i, days, slots) {
    const w = 100 / 7 / of, c = this.colour(e);
    const el = h('button', { type: 'button', class: 'ev', style: { top: a + 'px', height: Math.max(22, b - a - 2) + 'px', left: `calc(${i * 100 / 7 + lane * w}% + 2px)`, width: `calc(${w}% - 4px)`, background: c, color: ink(c) }, 'aria-label': e.title + ', ' + longDate(days[i]) + ', ' + this.times(e) }, h('b', null, e.title), b - a > 36 && h('span', null, this.times(e)), b - a > 50 && e.place && h('span', null, e.place), h('u'));
    let g = null;
    el.addEventListener('pointerdown', (ev) => { if (ev.pointerType === 'touch' || ev.button || !this.canWrite(e)) return; el.setPointerCapture(ev.pointerId); g = { x: ev.clientX, y: ev.clientY, size: ev.target.tagName === 'U', col: slots.getBoundingClientRect().width / 7 }; });
    el.addEventListener('pointermove', (ev) => {
      if (!g) return; const dx = ev.clientX - g.x, dy = ev.clientY - g.y; if (!g.on && Math.abs(dx) + Math.abs(dy) < 6) return; g.on = true; el.classList.add('drag');
      const step = Math.round(dy / 15) * 15; if (g.size) { g.a = a; g.b = Math.min(1439, Math.max(a + 15, b + step)); g.d = i; } else { g.a = Math.min(1439 - (b - a), Math.max(0, a + step)); g.b = g.a + b - a; g.d = Math.min(6, Math.max(0, i + Math.round(dx / g.col))); }
      Object.assign(el.style, { top: g.a + 'px', height: g.b - g.a - 2 + 'px', left: `calc(${g.d * 100 / 7}% + 2px)`, width: 'calc(' + 100 / 7 + '% - 4px)' }); el.children[1].textContent = span(g.a, g.b);
    });
    const drop = () => { const x = g; g = null; if (!x?.on) return; el.dataset.moved = 1; const event = { ...pick(e), start: days[x.d] + 'T' + hhmm(x.a), end: days[x.d] + 'T' + hhmm(x.b) }; if (event.start === e.start && event.end === e.end) return this.changed(); this.send({ op: 'update', id: e.id, cal: e.cal, event, scope: 'one', series: e.series, day: e.start.slice(0, 10) }, e.title + ' is now ' + longDate(days[x.d]) + ', ' + span(x.a, x.b) + (e.series ? '. Other weeks stay the same.' : '')); };
    el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', () => { g = null; this.changed(); });
    el.addEventListener('click', () => { if (el.dataset.moved) { delete el.dataset.moved; return; } this.form(e); }); return el;
  }
  form(e, d, start, more = {}) {
    if (this.mode !== 'Classes') return this.studyForm(e, d, start, more);
    const f = e ? { title: e.title, note: e.note || '', date: e.start.slice(0, 10), a: e.allDay ? '08:00' : e.start.slice(11), b: e.allDay ? '09:30' : e.end.slice(11, 16), allDay: e.allDay, cls: this.isClass(e), later: false } : { title: '', note: '', date: d, a: hhmm(start), b: hhmm(Math.min(1439, start + 90)), allDay: false, cls: true, later: false };
    const locked = e && !this.canWrite(e), put = (k, t = 'value') => (ev) => { f[k] = ev.target[t]; }, err = h('div', { class: 'warn small', role: 'alert' }), check = (k, label, on) => h('label', { class: 'row nowrap', style: { minHeight: '32px' } }, h('input', { type: 'checkbox', checked: f[k], disabled: locked, onchange: (ev) => { f[k] = ev.target.checked; on && on(); } }), label);
    const times = h('div', { class: 'row nowrap' }, h('div', { class: 'grow' }, field('Starts', h('input', { type: 'time', value: f.a, onchange: put('a') }))), h('div', { class: 'grow' }, field('Ends', h('input', { type: 'time', value: f.b, onchange: put('b') })))); times.hidden = f.allDay;
    const calendars = this.calendars.filter((c) => c.write), cal = h('select', { disabled: !!e }, calendars.map((c) => h('option', { value: c.id }, c.name.trim()))); cal.value = e ? e.cal : (calendars.find((c) => c.primary) || calendars[0] || {}).id;
    const save = () => {
      if (!f.title.trim()) return (err.textContent = 'Write a title first'); if (!f.date) return (err.textContent = 'Pick a date'); if (!f.allDay && !(f.b > f.a)) return (err.textContent = 'The end must be after the start');
      const days = e && e.allDay ? Math.max(1, gap(e.start, e.end)) : 1;
      const event = { title: f.title.trim(), note: f.note, allDay: f.allDay, start: f.allDay ? f.date : f.date + 'T' + f.a, end: f.allDay ? addDays(f.date, days) : f.date + 'T' + f.b, colour: f.cls ? CLASS : e && !this.isClass(e) ? e.colour : '' };
      if (f.later && !(e && e.series)) event.weekly = true;
      box.close(); this.week = monday(f.date);
      this.send(e ? { op: 'update', id: e.id, cal: e.cal, event, scope: f.later && e.series ? 'later' : 'one', series: e.series, day: e.start.slice(0, 10) } : { op: 'create', cal: cal.value, event }, event.title + ' saved, ' + longDate(f.date));
    };
    const box = dialog(locked ? 'Event' : e ? 'Edit' : 'Add to calendar', h('div', { class: 'col' },
      field('Title', h('input', { type: 'text', value: f.title, oninput: put('title'), placeholder: 'Student - subject', disabled: locked })), field('Date', h('input', { type: 'date', value: f.date, onchange: put('date'), disabled: locked })),
      check('allDay', 'All day', () => { times.hidden = f.allDay; }), times, field('Notes', h('textarea', { rows: 3, oninput: put('note'), value: f.note, disabled: locked })), calendars.length > 1 && field('Calendar', cal),
      !locked && check('cls', 'This is a class (green)'), !locked && check('later', e && e.series ? 'Change or delete later weeks too' : 'Repeat every week'), err,
      locked ? h('p', { class: 'soft' }, 'This calendar can only be read.') : h('div', { class: 'row' }, btn('Save', save, 'go'), e && btn('Delete', () => { box.close(); this.send({ op: 'delete', id: e.id, cal: e.cal, scope: f.later && e.series ? 'later' : 'one', series: e.series, day: e.start.slice(0, 10) }, e.title + ' deleted' + (e.series && !f.later ? ', this week only' : '')); }, 'bad'))));
  }
  // The form in All, BA and BIT: which part and module it is for, and whether it is a deadline.
  studyForm(e, d, start, more) {
    if (this.old) toast('Update the Google script in Settings first. The old one cannot keep the module or the deadline.', 9000);
    if (this.old && more.due) return;
    const f = e ? { title: e.title, note: e.note || '', date: e.start.slice(0, 10), a: e.allDay ? '08:00' : e.start.slice(11), b: e.allDay ? '10:00' : e.end.slice(11, 16), allDay: e.allDay, mode: this.modeOf(e), folder: this.folderOf(e), due: !!e.due, later: false }
      : { title: '', note: '', date: d, a: hhmm(start ?? 480), b: hhmm(Math.min(1439, (start ?? 480) + 120)), allDay: false, mode: this.mode === 'All' ? 'BA' : this.mode, folder: '', due: false, later: false, ...more };
    const locked = e && !this.canWrite(e), put = (k) => (ev) => { f[k] = ev.target.value; }, err = h('div', { class: 'warn small', role: 'alert' });
    const check = (k, label, on) => h('label', { class: 'row nowrap', style: { minHeight: '32px' } }, h('input', { type: 'checkbox', checked: f[k], disabled: locked, onchange: (ev) => { f[k] = ev.target.checked; on?.(); } }), label);
    const times = h('div', { class: 'row nowrap' }, h('div', { class: 'grow' }, field('Starts', h('input', { type: 'time', value: f.a, disabled: locked, onchange: put('a') }))), h('div', { class: 'grow' }, field('Ends', h('input', { type: 'time', value: f.b, disabled: locked, onchange: put('b') }))));
    const part = h('select', { disabled: locked, onchange: (ev) => { f.mode = ev.target.value; f.folder = ''; fill(); } }, ['BA', 'BIT', 'Classes', 'Other'].map((m) => h('option', { value: m }, m))), mod = h('select', { disabled: locked, onchange: put('folder') }), modBox = h('div', { class: 'grow' }, field('Module', mod)), dueBox = h('div', null, check('due', 'This is a deadline or test. Remind me 14, 7 and 2 days before.')), week = check('later', e?.series ? 'Change or delete later weeks too' : 'Repeat every week');
    const fill = () => { const study = f.mode === 'BA' || f.mode === 'BIT'; modBox.hidden = dueBox.hidden = !study; mod.replaceChildren(h('option', { value: '' }, 'No module'), ...this.modules(f.mode).map((m) => h('option', { value: m.folder }, m.title))); mod.value = f.folder; if (mod.selectedIndex < 0) mod.value = f.folder = ''; }; part.value = f.mode; fill(); times.hidden = f.allDay;
    const calendars = this.calendars.filter((c) => c.write), cal = h('select', { disabled: !!e }, calendars.map((c) => h('option', { value: c.id }, c.name.trim()))); cal.value = e ? e.cal : (calendars.find((c) => c.primary) || calendars[0] || {}).id;
    const save = () => {
      if (!f.title.trim()) return (err.textContent = 'Write a title first'); if (!f.date) return (err.textContent = 'Pick a date'); if (!f.allDay && !(f.b > f.a)) return (err.textContent = 'The end must be after the start');
      const days = e && e.allDay ? Math.max(1, gap(e.start, e.end)) : 1, study = f.mode === 'BA' || f.mode === 'BIT', due = study && f.due;
      const event = { title: f.title.trim(), note: f.note, allDay: f.allDay, start: f.allDay ? f.date : f.date + 'T' + f.a, end: f.allDay ? addDays(f.date, days) : f.date + 'T' + f.b, mode: f.mode, folder: study ? f.folder : '', due,
        colour: e && this.modeOf(e) === f.mode && e.colour ? e.colour : GOOGLE[f.mode] };
      if (due) event.remind = reminders(f.allDay); else if (e?.due) event.remind = [];
      if (f.later && !e?.series) event.weekly = true;
      box.close(); this.week = monday(f.date);
      this.send(e ? { op: 'update', id: e.id, cal: e.cal, event, scope: f.later && e.series ? 'later' : 'one', series: e.series, day: e.start.slice(0, 10) } : { op: 'create', cal: cal.value, event }, event.title + ' saved, ' + longDate(f.date));
    };
    const box = dialog(locked ? 'Event' : e ? 'Edit' : f.due ? 'Add a deadline' : 'Add to calendar', h('div', { class: 'col' },
      field('Title', h('input', { type: 'text', value: f.title, oninput: put('title'), placeholder: f.due ? 'Assignment 1' : 'Lecture', disabled: locked })), h('div', { class: 'row nowrap' }, h('div', { style: { flex: '0 0 120px' } }, field('This is for', part)), modBox),
      field('Date', h('input', { type: 'date', value: f.date, onchange: put('date'), disabled: locked })), check('allDay', 'All day', () => { times.hidden = f.allDay; }), times, field('Notes', h('textarea', { rows: 3, oninput: put('note'), value: f.note, disabled: locked })), calendars.length > 1 && field('Calendar', cal), dueBox, !locked && week, err,
      locked ? h('p', { class: 'soft' }, 'This calendar can only be read.') : h('div', { class: 'row' }, btn('Save', save, 'go'), e && btn('Delete', () => { box.close(); this.send({ op: 'delete', id: e.id, cal: e.cal, scope: f.later && e.series ? 'later' : 'one', series: e.series, day: e.start.slice(0, 10) }, e.title + ' deleted' + (e.series && !f.later ? ', this week only' : '')); }, 'bad'))));
  }
}
const pick = ({ title, note, allDay, colour, mode, folder, due }) => ({ title, note, allDay, colour, ...(mode ? { mode, folder, due } : {}) });
