// Moodle, read only. It signs in like the Moodle phone app: the password is used once and swapped for a token.
export const SITES = { BA: process.env.MOODLE_BA || 'https://online.uom.lk', BIT: process.env.MOODLE_BIT || 'https://online.codl.lk' };
// The only things this app may ask Moodle for. None of them can submit, post or change anything.
const READ = new Set(['core_webservice_get_site_info', 'core_enrol_get_users_courses', 'core_course_get_contents', 'core_calendar_get_action_events_by_timesort']);
const stop = (m, code = 502) => Object.assign(new Error(m), { code });

async function post(url, form) {
  let r; try { r = await fetch(url, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(45000), redirect: 'error' }); } catch { throw stop('Moodle did not answer. Check the internet, or try again later.', 503); }
  try { return await r.json(); } catch { throw stop('Moodle answered with something unexpected (' + r.status + ')'); }
}
export async function signIn(degree, username, password) {
  const j = await post(SITES[degree] + '/login/token.php', { username, password, service: 'moodle_mobile_app' });
  if (!j.token) throw stop(/invalidlogin/.test(j.errorcode || '') ? 'Moodle says the user name or password is not right' : 'Moodle did not allow it: ' + (j.error || 'no reason given'), 400);
  return j.token;
}
export async function call(degree, token, fn, args = {}) {
  if (!READ.has(fn)) throw stop('Not allowed');
  const j = await post(SITES[degree] + '/webservice/rest/server.php', { wstoken: token, wsfunction: fn, moodlewsrestformat: 'json', ...args });
  if (j?.exception) throw stop(/invalidtoken|accessexception/.test(j.errorcode || '') ? 'signin' : 'Moodle: ' + (j.message || j.errorcode), /invalidtoken|accessexception/.test(j.errorcode || '') ? 401 : 502);
  return j;
}
export const who = (d, t) => call(d, t, 'core_webservice_get_site_info');
export const courses = async (d, t, user) => (await call(d, t, 'core_enrol_get_users_courses', { userid: user })).map((c) => ({ id: c.id, name: text(c.fullname), code: c.shortname || '' }));
const text = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

// Everything in a course that can be saved: files, and links to other sites.
export async function contents(d, t, course) {
  const out = [];
  for (const s of await call(d, t, 'core_course_get_contents', { courseid: course })) for (const m of s.modules || []) for (const c of m.contents || []) {
    if (c.type === 'file' && c.fileurl && !/^index\.html$/i.test(c.filename || '')) out.push({ id: 'f' + m.id + ':' + (c.filepath || '/') + c.filename, kind: 'file', name: text(c.filename), about: text(m.name), section: text(s.name), part: m.modname, size: c.filesize || 0, t: c.timemodified || 0, url: c.fileurl });
    if (c.type === 'url' && /^https?:\/\//i.test(c.fileurl || '')) out.push({ id: 'u' + m.id, kind: 'link', name: text(m.name), about: '', section: text(s.name), part: m.modname, size: 0, t: 0, url: c.fileurl });
  }
  return out;
}
export async function dates(d, t) {
  const r = await call(d, t, 'core_calendar_get_action_events_by_timesort', { timesortfrom: Math.floor(Date.now() / 1000), limitnum: 50 });
  return (r.events || []).map((e) => ({ id: 'd' + e.id, kind: 'date', course: e.course?.id, name: text(e.activityname || e.name), t: e.timesort }));
}
// The token goes only to the Moodle site itself, never to an address on another site.
export async function download(degree, token, url) {
  const u = new URL(url), site = new URL(SITES[degree]); if (u.origin !== site.origin) throw stop('This file is on another site');
  u.searchParams.set('token', token); u.searchParams.set('forcedownload', '1');
  let r; try { r = await fetch(u, { signal: AbortSignal.timeout(600000) }); } catch { throw stop('The download stopped. Try again.', 503); }
  if (!r.ok || /application\/json/.test(r.headers.get('content-type') || '')) throw stop('Moodle did not give this file (' + r.status + ')');
  return Buffer.from(await r.arrayBuffer());
}
// Where a file belongs in the module folder.
export function placeOf(x) {
  const s = (x.name + ' ' + x.about + ' ' + x.section).toLowerCase();
  if (x.part === 'assign' || /assignment|coursework/.test(s)) return '6-assignments';
  if (/outline|syllabus|course guide|module descriptor/.test(s)) return '1-outline';
  if (/past ?paper|exam paper|model paper/.test(s)) return '5-past-papers';
  if (/tutorial|practice|exercise|worksheet|\blab\b/.test(s)) return '4-practice';
  return '2-lectures';
}
