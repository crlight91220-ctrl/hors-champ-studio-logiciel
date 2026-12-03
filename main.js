// =====================================================================
//  Hors-Champ Studio — logiciel (processus principal Electron)
// =====================================================================
const { app, BrowserWindow, ipcMain, dialog, shell, screen, desktopCapturer, safeStorage, session, Menu, powerSaveBlocker, systemPreferences } = require('electron');
const IS_MAC = process.platform === 'darwin';
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const offloadLib = require('./src/offload');
const { Streamer, encoders, ffmpegBin } = require('./src/streamer');
const autoedit = require('./src/autoedit');
const { ChatHub } = require('./src/chat');
const CONFIG = require('./config');
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch {}

app.setAppUserModelId('fr.hors-champ-studio.app');
// couleurs fidèles (évite les captures délavées sur certains écrans)
app.commandLine.appendSwitch('force-color-profile', 'srgb');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null, prompter = null;
// deux sorties : h = 16:9 (YouTube…), v = 9:16 (Shorts, Instagram, TikTok)
const streamers = { h: new Streamer(), v: new Streamer() };
const anyLive = () => Object.values(streamers).some((x) => x.running);
const chat = new ChatHub(path.join(__dirname, 'renderer'));
let offloadAbort = null;
let blocker = null;

// ---------- réglages (fichier JSON dans le dossier de l'appli) ----------
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'reglages.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')); } catch { return {}; } }
function writeSettings(s) { fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true }); fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(s, null, 2)); }

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    backgroundColor: '#0D0D0D', title: 'Hors-Champ Studio', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  // Sur Mac il faut garder le menu (copier / coller, quitter) ; sur Windows on l'enlève
  Menu.setApplicationMenu(IS_MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('close', (e) => {
    if (anyLive()) {
      const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Annuler', 'Arrêter le live et quitter'], defaultId: 0, message: 'Un live ou un enregistrement est en cours.', detail: 'Si tu quittes, la diffusion s’arrête.' });
      if (r === 0) return e.preventDefault();
      Object.values(streamers).forEach((x) => x.stop());
    }
  });
  win.on('closed', () => { win = null; if (prompter) prompter.close(); });
  // liens externes -> navigateur
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  // caméras / micros / écran autorisés (appli locale de confiance)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler(() => true);
  // capture d'écran avec le son du PC (Windows)
  session.defaultSession.setDisplayMediaRequestHandler(async (req, cb) => {
    const id = pendingDisplaySource; pendingDisplaySource = null;
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
    const s = sources.find((x) => x.id === id) || sources[0];
    cb({ video: s, audio: pendingDisplayAudio && process.platform === 'win32' ? 'loopback' : undefined });
  }, { useSystemPicker: false });
  createWindow();
  setupUpdates();
});

// ---------- mises à jour automatiques (GitHub) ----------
let updateReady = null, updateManual = null;
function setupUpdates() {
  if (!app.isPackaged || !autoUpdater) return;
  // Sur Mac, une appli non signée par Apple ne peut pas se remplacer toute seule : on propose le téléchargement
  autoUpdater.autoDownload = !IS_MAC;
  autoUpdater.autoInstallOnAppQuit = !IS_MAC;
  const send = (s) => win?.webContents.send('update:status', s);
  const repo = require('./package.json').build.publish[0];
  autoUpdater.on('update-available', (i) => {
    if (IS_MAC) { updateManual = { state: 'manual', version: i.version, url: `https://github.com/${repo.owner}/${repo.repo}/releases/latest/download/Hors-Champ-Studio-mac-${process.arch}.dmg` }; send(updateManual); }
    else send({ state: 'downloading', version: i.version, percent: 0 });
  });
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => { updateReady = i.version; send({ state: 'ready', version: i.version }); });
  autoUpdater.on('error', (err) => console.warn('Mise à jour :', err?.message));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 2 * 3600 * 1000);
}
ipcMain.handle('update:status', () => (updateReady ? { state: 'ready', version: updateReady } : updateManual));
ipcMain.handle('update:install', () => {
  if (anyLive()) return false;              // jamais pendant un live
  if (updateReady) setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return !!updateReady;
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

let pendingDisplaySource = null, pendingDisplayAudio = false;

// ======================= IPC =======================
ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, config: CONFIG, userData: app.getPath('userData'), videos: app.getPath('videos') }));
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (e, patch) => { const s = { ...readSettings(), ...patch }; writeSettings(s); return s; });

// Clé de stream chiffrée par Windows (jamais en clair sur le disque)
ipcMain.handle('secret:set', (e, name, value) => {
  const s = readSettings(); s.secrets ||= {};
  s.secrets[name] = value ? (safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(value).toString('base64') : 'raw:' + value) : undefined;
  writeSettings(s); return true;
});
ipcMain.handle('secret:has', (e, name) => !!readSettings().secrets?.[name]);
function getSecret(name) {
  const v = readSettings().secrets?.[name];
  if (!v) return '';
  if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
  return v.replace(/^raw:/, '');
}

ipcMain.handle('dialog:folder', async (e, title) => {
  const r = await dialog.showOpenDialog(win, { title: title || 'Choisir un dossier', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('dialog:file', async (e, filters) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filters || [] });
  if (r.canceled) return null;
  const p = r.filePaths[0];
  return { path: p, name: path.basename(p), text: /\.(txt|fountain|md)$/i.test(p) ? fs.readFileSync(p, 'utf8') : null };
});
ipcMain.handle('shell:open', (e, p) => shell.openPath(p));
ipcMain.handle('file:dataurl', (e, p) => {
  try {
    const b = fs.readFileSync(p);
    if (b.length > 4 * 1024 * 1024) return null;          // 4 Mo max par image dans un preset
    const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
    return `data:image/${ext};base64,` + b.toString('base64');
  } catch { return null; }
});
ipcMain.handle('preset:save', async (e, name, json) => {
  const r = await dialog.showSaveDialog(win, { title: 'Exporter le preset', defaultPath: path.join(app.getPath('documents'), name.replace(/[<>:"/\\|?*]+/g, '-') + '.hcpreset'), filters: [{ name: 'Preset Hors-Champ', extensions: ['hcpreset'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, json, 'utf8'); return r.filePath;
});
ipcMain.handle('preset:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Preset Hors-Champ', extensions: ['hcpreset', 'json'] }] });
  if (r.canceled) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});
ipcMain.handle('shell:external', (e, u) => /^https?:/.test(u) && shell.openExternal(u));

// ---------- cartes / disques ----------
ipcMain.handle('drives:list', () => new Promise((resolve) => {
  if (process.platform === 'win32') {
    const ps = 'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace | ConvertTo-Json -Compress';
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
      let list = [];
      try { list = [].concat(JSON.parse(out || '[]')); } catch {}
      resolve(list.filter((d) => d && d.Size).map((d) => {
        const root = d.DeviceID + '\\';
        const looksCard = ['DCIM', 'PRIVATE', 'CLIP', 'XDROOT', 'AVCHD', 'M4ROOT', 'CONTENTS'].some((f) => fs.existsSync(path.join(root, f)));
        return { path: root, name: d.VolumeName || '', letter: d.DeviceID, removable: d.DriveType === 2, card: looksCard || d.DriveType === 2, size: +d.Size, free: +d.FreeSpace };
      }));
    });
  } else {
    const bases = process.platform === 'darwin' ? ['/Volumes'] : ['/media', '/mnt', `/media/${require('os').userInfo().username}`, `/run/media/${require('os').userInfo().username}`];
    const out = [];
    for (const b of bases) {
      let ents = []; try { ents = fs.readdirSync(b, { withFileTypes: true }); } catch {}
      for (const e2 of ents) if (e2.isDirectory()) {
        const root = path.join(b, e2.name);
        let free = null, size = null; try { const st = fs.statfsSync(root); free = st.bavail * st.bsize; size = st.blocks * st.bsize; } catch {}
        if (IS_MAC && (e2.name === 'Macintosh HD' || e2.name.startsWith('com.apple'))) continue;
        out.push({ path: root, name: e2.name, letter: '', removable: true, card: fs.existsSync(path.join(root, 'DCIM')) || fs.existsSync(path.join(root, 'PRIVATE')), size, free });
      }
    }
    resolve(out);
  }
}));
ipcMain.handle('offload:scan', (e, src) => offloadLib.scan(src));
ipcMain.handle('offload:start', async (e, opts) => {
  offloadAbort = new AbortController();
  blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    return await offloadLib.offload(opts, (p) => win?.webContents.send('offload:progress', p), offloadAbort.signal);
  } finally {
    if (blocker != null) powerSaveBlocker.stop(blocker); blocker = null; offloadAbort = null;
  }
});
ipcMain.handle('offload:cancel', () => { offloadAbort?.abort(); return true; });
ipcMain.handle('offload:eject', (e, root) => new Promise((resolve) => {
  if (IS_MAC) return execFile('diskutil', ['eject', root], { timeout: 20000 }, (err) => resolve(!err));
  if (process.platform !== 'win32') return resolve(false);
  const letter = root.slice(0, 2);
  const ps = `$s=(New-Object -comObject Shell.Application).Namespace(17).ParseName('${letter.replace(/'/g, '')}'); $s.InvokeVerb('Eject')`;
  execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err) => resolve(!err));
}));

// ---------- live ----------
ipcMain.handle('capture:sources', async () => {
  const s = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
  return s.map((x) => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL(), screen: x.id.startsWith('screen') }));
});
ipcMain.handle('capture:prepare', (e, id, withAudio) => { pendingDisplaySource = id; pendingDisplayAudio = !!withAudio; return true; });
ipcMain.handle('stream:encoders', () => encoders());
ipcMain.handle('media:ask', async () => {
  if (!IS_MAC) return { camera: true, microphone: true, screen: true };
  const camera = await systemPreferences.askForMediaAccess('camera').catch(() => false);
  const microphone = await systemPreferences.askForMediaAccess('microphone').catch(() => false);
  return { camera, microphone, screen: systemPreferences.getMediaAccessStatus('screen') === 'granted' };
});
ipcMain.handle('mac:privacy', (e, what) => shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${what === 'screen' ? 'ScreenCapture' : what === 'camera' ? 'Camera' : 'Microphone'}`));
// o = { outputs: [{ name, server, keyName } | { file }], fps, vbitrate, abitrate, encoder }
ipcMain.handle('stream:start', (e, id, o) => {
  const outputs = [];
  for (const out of o.outputs || []) {
    if (out.file) { fs.mkdirSync(path.dirname(out.file), { recursive: true }); outputs.push({ format: 'matroska', url: out.file }); continue; }
    const key = getSecret(out.keyName);
    if (!key) throw new Error(`Il manque la clé de stream de « ${out.name} » (Live → Destinations).`);
    outputs.push({ format: 'flv', url: `${String(out.server).trim().replace(/\/+$/, '')}/${key.trim()}` });
  }
  if (!outputs.length) throw new Error('Aucune destination.');
  streamers[id].start({ ...o, outputs });
  if (blocker == null) blocker = powerSaveBlocker.start('prevent-display-sleep');
  return true;
});
ipcMain.on('stream:chunk', (e, id, buf) => streamers[id]?.write(buf));
ipcMain.handle('stream:stop', async (e, id) => {
  await streamers[id]?.stop();
  if (!anyLive() && blocker != null) { powerSaveBlocker.stop(blocker); blocker = null; }
  return true;
});
for (const [id, st] of Object.entries(streamers)) {
  st.on('stats', (s) => win?.webContents.send('stream:stats', { id, ...s }));
  st.on('exit', (x) => { win?.webContents.send('stream:exit', { id, ...x }); if (!anyLive() && blocker != null) { powerSaveBlocker.stop(blocker); blocker = null; } });
}

// ---------- chat des lives + tablette Wi-Fi ----------
chat.on('message', (m) => win?.webContents.send('chat:message', m));
chat.on('state', (st) => win?.webContents.send('chat:state', st));
ipcMain.handle('chat:start', (e, platform, target) => chat.start(platform, target));
ipcMain.handle('chat:stop', (e, platform) => (platform ? chat.stop(platform) : chat.stopAll()));
ipcMain.handle('chat:show', (e, platform) => chat.show(platform));
ipcMain.handle('chat:live', (e, on) => chat.setLive(!!on));
ipcMain.handle('chat:state', () => ({ ...chat.states(), messages: chat.messages.slice(-100) }));
ipcMain.handle('chat:serve', async (e, on) => { if (on) return chat.serve(); chat.unserve(); return chat.info(); });
ipcMain.handle('chat:info', () => chat.info());
ipcMain.handle('chat:newcode', () => chat.newCode());
app.on('before-quit', () => { chat.stopAll(); chat.unserve(); });

// ---------- prompteur (2e fenêtre) ----------
ipcMain.handle('screens:list', () => screen.getAllDisplays().map((d, i) => ({ id: d.id, index: i, label: `Écran ${i + 1} — ${d.size.width}×${d.size.height}${d.id === screen.getPrimaryDisplay().id ? ' (principal)' : ''}` })));
ipcMain.handle('prompter:open', (e, displayId) => {
  const d = screen.getAllDisplays().find((x) => x.id === displayId) || screen.getAllDisplays().at(-1);
  if (prompter) prompter.close();
  prompter = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, fullscreen: true, frame: false, backgroundColor: '#000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false },
  });
  prompter.loadFile(path.join(__dirname, 'renderer', 'prompter.html'));
  prompter.on('closed', () => { prompter = null; win?.webContents.send('prompter:closed'); });
  return true;
});
ipcMain.handle('prompter:close', () => { prompter?.close(); return true; });
ipcMain.on('prompter:state', (e, state) => prompter?.webContents.send('prompter:state', state));
ipcMain.on('prompter:cmd', (e, cmd) => prompter?.webContents.send('prompter:cmd', cmd));
ipcMain.on('prompter:pos', (e, pos) => win?.webContents.send('prompter:pos', pos));
ipcMain.on('prompter:ready', () => win?.webContents.send('prompter:ready'));

// ---------- montage automatique ----------
let editAbort = null;
const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
ipcMain.handle('edit:probe', (e, file) => autoedit.probe(ffmpegBin(), file));
ipcMain.handle('edit:analyze', async (e, o) => {
  const key = getSecret('groq_key');
  if (!key) throw new Error('NO_KEY');
  editAbort = new AbortController();
  blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    const a = await autoedit.analyze({ ...o, key, ffmpeg: ffmpegBin() }, (s) => win?.webContents.send('edit:progress', s), editAbort.signal);
    const dir = o.outDir; fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.analyse.json'), JSON.stringify(a));
    return a;
  } finally { if (blocker != null) powerSaveBlocker.stop(blocker); blocker = null; editAbort = null; }
});
ipcMain.handle('edit:cached', (e, dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, '.analyse.json'), 'utf8')); } catch { return null; } });
ipcMain.handle('edit:render', async (e, o) => {
  editAbort = new AbortController();
  blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    return await autoedit.render({ ...o, ffmpeg: ffmpegBin(), fontsDir: unpacked(path.join(__dirname, 'renderer', 'fonts')) }, (s) => win?.webContents.send('edit:progress', s), editAbort.signal);
  } finally { if (blocker != null) powerSaveBlocker.stop(blocker); blocker = null; editAbort = null; }
});
ipcMain.handle('edit:cancel', () => { editAbort?.abort(); return true; });
ipcMain.handle('edit:pickVideo', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choisir la vidéo du live', defaultPath: path.join(app.getPath('videos'), 'Hors-Champ Studio'), properties: ['openFile'], filters: [{ name: 'Vidéos', extensions: ['mkv', 'mp4', 'mov', 'webm', 'm4v', 'avi', 'mts'] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('edit:recent', (e, dir) => {
  const d = dir || path.join(app.getPath('videos'), 'Hors-Champ Studio');
  try {
    return fs.readdirSync(d).filter((f) => /\.(mkv|mp4|mov)$/i.test(f) && !/_(BEST-OF|SHORT|REDIFF)/.test(f))
      .map((f) => { const p = path.join(d, f), st = fs.statSync(p); return { path: p, name: f, size: st.size, mtime: st.mtimeMs }; })
      .sort((a, b) => b.mtime - a.mtime).slice(0, 8);
  } catch { return []; }
});
