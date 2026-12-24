// Phone sign-in with a name and password, without a QR code.
// The password never leaves the device. It is turned into two keys: one proves who is asking, the other opens the locked box.
// Google only keeps the locked box, so nobody can read the GitHub key there.
const enc = new TextEncoder(), hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const cleanName = (n) => String(n || '').trim().toLowerCase();
export const SHORT = 10;

async function keys(name, password) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: enc.encode('study-app|' + cleanName(name)) }, base, 512);
  return { auth: hex(bits.slice(0, 32)), box: await crypto.subtle.importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
// What the laptop sends to her own script.
export async function lock(name, password, payload) {
  const k = await keys(name, password), iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.box, enc.encode(JSON.stringify(payload)));
  return { name: cleanName(name), auth: k.auth, box: b64(iv) + '.' + b64(box) };
}
// What the phone does: ask the script for the box, then open it here.
export async function signIn(name, password, ask) {
  const k = await keys(name, password), r = await ask({ op: 'signin', name: cleanName(name), auth: k.auth });
  if (r.error) throw new Error(r.error);
  const [iv, box] = r.box.split('.').map(un64);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k.box, box)));
}
