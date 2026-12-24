// The Windows app: opens Study in its own window. The work itself is done by server.js.
import { app, BrowserWindow, Menu, Tray, dialog, nativeTheme, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), PORT = 4323, HOME = 'http://localhost:' + PORT + '/';
const LOCAL = process.env.CLASSES_LOCAL || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'StudyApp');
const PLACE = path.join(LOCAL, 'folder.json'), ICON = path.join(HERE, 'docs', 'icon.ico');
let win, tray, quitting = false;

const isFolder = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const startsAlone = () => app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
const inApp = (url) => url === 'about:blank' || url.startsWith(HOME);
const outside = (url) => { if (/^(https:|obsidian:)/.test(url)) shell.openExternal(url).catch(() => {}); };

async function findNotes() {
  let saved; try { saved = JSON.parse(fs.readFileSync(PLACE, 'utf8')).root; } catch {}
  for (const p of [process.env.CLASSES_ROOT, saved, path.join(app.getPath('desktop'), 'OL-classes-notes', 'My Classes')]) if (p && isFolder(p)) return p;
  const r = await dialog.showOpenDialog({ title: 'Choose your “My Classes” folder', properties: ['openDirectory'] });
  if (r.canceled) return null;
  fs.mkdirSync(LOCAL, { recursive: true }); fs.writeFileSync(PLACE, JSON.stringify({ root: r.filePaths[0] })); return r.filePaths[0];
}
async function waitForServer() { for (let i = 0; i < 100; i++) { try { if ((await fetch(HOME + 'lib.js')).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); } throw new Error('The app could not start its local service.'); }

function open() {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1320, height: 860, minWidth: 420, minHeight: 560, show: false, title: 'Study', icon: ICON, backgroundColor: '#111213', webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, plugins: true } });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('close', (e) => { if (!quitting && startsAlone()) { e.preventDefault(); win.hide(); } });   // keeps backing up
  win.on('closed', () => { win = null; });
  win.loadURL(HOME);
}
app.on('web-contents-created', (_, c) => {
  c.setWindowOpenHandler(({ url }) => { if (inApp(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON, backgroundColor: '#111213' } }; outside(url); return { action: 'deny' }; });
  c.on('will-navigate', (e) => { if (!inApp(e.url) && !e.url.startsWith('blob:' + HOME)) { e.preventDefault(); outside(e.url); } });
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => open());
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!startsAlone()) app.quit(); });
  app.whenReady().then(async () => {
    try {
      app.setAppUserModelId('lk.study.app'); nativeTheme.themeSource = 'dark'; Menu.setApplicationMenu(null);
      const root = await findNotes(); if (!root) return app.quit();
      const showTray = () => { if (tray || !startsAlone()) return; tray = new Tray(ICON); tray.setToolTip('Study'); tray.on('click', open); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Study', click: open }, { label: 'Close completely', click: () => app.quit() }])); };
      globalThis.desktopApp = { ...(safeStorage.isEncryptionAvailable() ? { seal: (s) => safeStorage.encryptString(s).toString('base64'), unseal: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')) } : {}), open: outside, starts: startsAlone, setStart: (on) => { app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); if (on) showTray(); else { tray?.destroy(); tray = null; } } };
      process.env.CLASSES_ROOT = root; process.env.STUDY_ROOT ||= path.join(app.getPath('desktop'), 'Study'); process.env.PORT = String(PORT);
      await import('./server.js'); await waitForServer(); showTray();
      fetch('http://localhost:4322/lib.js').then((r) => r.ok && dialog.showMessageBox({ type: 'info', title: 'Study', message: 'The old My Classes app is still running', detail: 'Open it, turn off “Start with Windows” in its Settings, then close it. Only one app should save your classes.' })).catch(() => {});
      if (!process.argv.includes('--hidden')) open();
    } catch (e) { dialog.showErrorBox('Study could not open', e.stack || String(e)); app.exit(1); }
  });
}
