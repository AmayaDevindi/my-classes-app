// NotebookLM (Google calls it Gemini Notebook). It makes one notebook for each module and adds files to it.
// Google does not let any app read the chats, answers or mind maps. https://developers.google.com/notebook/docs
import crypto from 'node:crypto'; import path from 'node:path';
const API = process.env.NOTEBOOK_API || 'https://notebook.googleapis.com', AUTH = process.env.GOOGLE_AUTH || 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = process.env.GOOGLE_TOKEN || 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/notebook';
export const MOST = 50, BIGGEST = 200 * 1024 * 1024;
export const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', epub: 'application/epub+zip', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', heic: 'image/heic', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' };
export const typeOf = (p) => TYPES[path.extname(p).slice(1).toLowerCase()] || '';
const stop = (m, code = 502) => Object.assign(new Error(m), { code }), b64 = (b) => b.toString('base64url');

// The file Google gives when you make a Desktop app client.
export function readClient(text) {
  let j; try { j = JSON.parse(text); } catch { throw stop('That is not the file from Google. It ends with .json.', 400); }
  if (j.web) throw stop('This is a Web application client. Make a new one and choose Desktop app.', 400);
  const c = j.installed; if (!c?.client_id || !c.client_secret) throw stop('That is not a Desktop app client file', 400);
  return { id: c.client_id, secret: c.client_secret, project: c.project_id || '' };
}
let waiting = null;
export function start(client, redirect) {
  const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(24)); waiting = { verifier, state, redirect, at: Date.now() };
  return AUTH + '?' + new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state, code_challenge_method: 'S256', code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()) });
}
async function token(form) {
  let r, j; try { r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(30000) }); j = await r.json(); } catch { throw stop('Google did not answer. Check the internet.', 503); }
  if (!r.ok) throw stop(j.error === 'invalid_grant' ? 'signin' : 'Google: ' + (j.error_description || j.error), j.error === 'invalid_grant' ? 401 : 502); return j;
}
export async function finish(client, q) {
  const w = waiting; waiting = null; if (!w || Date.now() - w.at > 9e5 || q.get('state') !== w.state) throw stop('This sign-in is old. Press “Sign in with Google” in the app again.', 400);
  if (q.get('error')) throw stop('Google said no: ' + q.get('error'), 400);
  const j = await token({ client_id: client.id, client_secret: client.secret, code: q.get('code') || '', code_verifier: w.verifier, redirect_uri: w.redirect, grant_type: 'authorization_code' });
  if (!j.refresh_token) throw stop('Google did not finish the sign-in. Try again.', 400); if (j.scope && !j.scope.includes(SCOPE)) throw stop('Tick the box for Gemini Notebook when Google asks, then try again.', 400);
  return j.refresh_token;
}
export function makeNotebook(client, refresh) {
  let now = null;
  const bearer = async () => { if (!now || now.until < Date.now()) { const j = await token({ client_id: client.id, client_secret: client.secret, refresh_token: refresh, grant_type: 'refresh_token' }); now = { t: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 }; } return now.t; };
  async function ask(method, url, body, headers = {}) {
    for (let i = 0; ; i++) {
      let r; try { r = await fetch(API + url, { method, headers: { authorization: 'Bearer ' + await bearer(), ...(client.project ? { 'x-goog-user-project': client.project } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) }); } catch (e) { if (e.code) throw e; throw stop('Google did not answer. Check the internet.', 503); }
      if (r.ok) return r; const e = (await r.json().catch(() => ({}))).error || {}, all = JSON.stringify(e);
      if (r.status === 429 && i < 3) { await new Promise((ok) => setTimeout(ok, (process.env.FAST ? 5 : 1000) * (parseFloat(/"retryDelay":"([\d.]+)s/.exec(all)?.[1]) || 5 * 2 ** i))); continue; }
      if (/WORKSPACE_ACCOUNT/.test(all)) throw stop('Google allows this only for a personal Gmail account, not a university one. Sign in with your personal account.', 400);
      if (/Account not found/.test(all)) throw stop('Open notebook.google.com once with this account and accept the terms, then try again.', 400);
      if (/SERVICE_DISABLED|has not been used/.test(all)) throw stop('Turn on the Gemini Notebook API in your Google project, wait a few minutes, then try again.', 400);
      if (r.status === 401) throw stop('signin', 401); throw stop('NotebookLM: ' + (e.message || r.status), r.status === 404 ? 404 : 502);
    }
  }
  return {
    check: async () => (await (await ask('GET', '/v1/notebooks?pageSize=100')).json()).notebooks || [],
    make: async (title) => (await (await ask('POST', '/v1/notebooks', { display_name: title.slice(0, 400) })).json()).name,
    sources: async (nb) => { const out = []; let page = ''; do { const j = await (await ask('GET', '/v1/' + nb + '/sources?pageSize=100' + (page ? '&pageToken=' + encodeURIComponent(page) : ''))).json(); out.push(...(j.sources || [])); page = j.nextPageToken; } while (page); return out; },
    async upload(nb, name, type, buf) {
      const r = await ask('POST', '/upload/v1/' + nb + '/sources:upload', { source: { displayName: name } }, { 'x-goog-upload-protocol': 'resumable', 'x-goog-upload-command': 'start', 'x-goog-upload-header-content-length': String(buf.length), 'x-goog-upload-header-content-type': type });
      const to = r.headers.get('x-goog-upload-url'); if (!to || new URL(to).origin !== new URL(API).origin && !/\.googleapis\.com$/.test(new URL(to).hostname)) throw stop('Google did not open the upload');
      let u; try { u = await fetch(to, { method: 'POST', headers: { 'x-goog-upload-command': 'upload, finalize', 'x-goog-upload-offset': '0' }, body: buf, signal: AbortSignal.timeout(900000) }); } catch { throw stop('The upload stopped. It will be tried again.', 503); }
      if (!u.ok) throw stop('Google did not take “' + name + '” (' + u.status + ')'); return (await u.json()).source;
    },
  };
}
