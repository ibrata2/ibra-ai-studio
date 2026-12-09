// IBRA AI STUDIO — العملية الرئيسية
// برمجة وتطوير ابراهيم الخزرجي
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { PACKS, rateFor } = require('../catalog');
const { detect } = require('./hardware');
const { Engine } = require('./engine');
const { Downloader } = require('./downloader');

app.setAppUserModelId('com.ibraprogram.aistudio');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const dataRoot = process.env.IBRA_DATA_ROOT || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'IBRA AI STUDIO');
fs.mkdirSync(dataRoot, { recursive: true });
const resourcesEngine = app.isPackaged ? path.join(process.resourcesPath, 'engine') : path.join(__dirname, '..', '..', 'build', 'engine');

// ------------------------------------------------------------------ تخزين
function readJSON(p, def) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return def; } }
function writeJSON(p, v) { const t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, p); }

const settingsPath = path.join(dataRoot, 'settings.json');
const galleryPath = path.join(dataRoot, 'gallery.json');
const defaults = {
  modelsDir: path.join(dataRoot, 'models'),
  outputDir: path.join(app.getPath('pictures'), 'IBRA AI STUDIO'),
  theme: 'dark',
  vramMode: 'lowvram',
  firstRunDone: false,
  confirmSlow: true,
  customModels: [],
  autoTranslate: true
};
let settings = { ...defaults, ...readJSON(settingsPath, {}) };
const saveSettings = () => writeJSON(settingsPath, settings);
let gallery = readJSON(galleryPath, []);
const saveGallery = () => writeJSON(galleryPath, gallery);

let win = null;
let hw = null;
let engine = null;
const downloader = new Downloader();
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ------------------------------------------------------------------ النماذج
function packFilePath(f) { return path.join(settings.modelsDir, f.folder, f.name); }
function packStatus(p) {
  const req = p.files.filter(f => !f.optional);
  const have = req.filter(f => fs.existsSync(packFilePath(f)));
  const partial = req.some(f => fs.existsSync(packFilePath(f) + '.part'));
  return {
    installed: have.length === req.length,
    partial: partial || (have.length > 0 && have.length < req.length),
    downloading: downloader.isActive(p.id),
    size: p.files.reduce((a, f) => a + (fs.existsSync(packFilePath(f)) ? 0 : f.size), 0),
    totalSize: p.files.reduce((a, f) => a + f.size, 0)
  };
}
function scan(folder, exts) {
  const d = path.join(settings.modelsDir, folder);
  const out = [];
  const walk = (dir, rel) => {
    let items = [];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const it of items) {
      if (it.isDirectory()) walk(path.join(dir, it.name), rel ? rel + '/' + it.name : it.name);
      else if (exts.some(e => it.name.toLowerCase().endsWith(e))) out.push(rel ? rel + '/' + it.name : it.name);
    }
  };
  walk(d, '');
  return out;
}

function modelsInfo() {
  const packs = PACKS.map(p => ({ ...p, files: p.files.map(f => ({ ...f, urls: undefined })), status: packStatus(p), rating: rateFor(p, hw) }));
  const known = new Set(PACKS.flatMap(p => p.files.map(f => f.name)));
  const custom = settings.customModels.filter(c => fs.existsSync(path.join(settings.modelsDir, c.folder, c.file)));
  const loras = scan('loras', ['.safetensors', '.ckpt', '.pt']);
  const ckpts = scan('checkpoints', ['.safetensors', '.ckpt']).filter(n => !known.has(n));
  const ggufs = scan('diffusion_models', ['.gguf']).filter(n => !known.has(n));
  const upscaleCustom = scan('upscale_models', ['.pth', '.safetensors']).filter(n => !known.has(n)).map(n => ({ id: 'u:' + n, name: n + ' (خاص)', file: n }));
  return { packs, custom, loras, upscaleCustom, unregistered: { checkpoints: ckpts, gguf: ggufs }, modelsDir: settings.modelsDir };
}

// ------------------------------------------------------------------ النافذة
function createWindow() {
  const isWin = process.platform === 'win32';
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 1080, minHeight: 700,
    title: 'IBRA AI STUDIO',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    backgroundColor: isWin ? '#00000000' : '#0b0d1a',
    ...(isWin ? { backgroundMaterial: 'acrylic', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#e8e6ff', height: 40 } } : {}),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  if (process.env.IBRA_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
}

function applyTheme() {
  nativeTheme.themeSource = settings.theme === 'system' ? 'system' : settings.theme;
  if (win && process.platform === 'win32') {
    const dark = nativeTheme.shouldUseDarkColors;
    try { win.setTitleBarOverlay({ color: '#00000000', symbolColor: dark ? '#e8e6ff' : '#1d1b3a', height: 40 }); } catch (_) { }
  }
}
nativeTheme.on('updated', () => { applyTheme(); send('theme:changed', nativeTheme.shouldUseDarkColors); });

// ------------------------------------------------------------------ IPC
const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => fn(...a));

h('app:info', () => ({ version: app.getVersion(), dataRoot, platform: process.platform, isDark: nativeTheme.shouldUseDarkColors }));
h('hw:get', async () => hw || (hw = await detect()));
h('settings:get', () => settings);
h('settings:set', async patch => {
  const prev = { ...settings };
  settings = { ...settings, ...patch };
  saveSettings();
  if (patch.theme) applyTheme();
  if ((patch.modelsDir && patch.modelsDir !== prev.modelsDir) || (patch.outputDir && patch.outputDir !== prev.outputDir) ||
      (patch.vramMode && patch.vramMode !== prev.vramMode)) {
    if (engine && engine.state === 'ready') engine.restart();
  }
  return settings;
});

h('disks:list', async () => {
  const out = [];
  const letters = process.platform === 'win32' ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\') : ['/'];
  for (const d of letters) {
    try { const s = await fs.promises.statfs(d); out.push({ path: d, free: s.bavail * s.bsize, total: s.blocks * s.bsize }); } catch (_) { }
  }
  return out;
});

h('folder:choose', async (title, def) => {
  const r = await dialog.showOpenDialog(win, { title, defaultPath: def, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

h('models:move', async (newDir) => {
  const old = settings.modelsDir;
  if (!newDir || path.resolve(newDir) === path.resolve(old)) return { ok: true };
  await engine.stop();
  fs.mkdirSync(newDir, { recursive: true });
  if (fs.existsSync(old)) {
    send('busy', { text: 'نقل النماذج للمكان الجديد… لا تطفي البرنامج' });
    await fs.promises.cp(old, newDir, { recursive: true, force: false, errorOnExist: false });
    await fs.promises.rm(old, { recursive: true, force: true });
  }
  settings.modelsDir = newDir; saveSettings();
  send('busy', null);
  engine.start();
  return { ok: true };
});

// النماذج
h('models:list', () => modelsInfo());
h('models:download', id => {
  const p = PACKS.find(x => x.id === id);
  if (!p) return false;
  downloader.downloadAll(id, p.files.map(f => ({ dest: packFilePath(f), urls: f.urls, size: f.size, optional: f.optional })));
  return true;
});
h('models:cancel', id => { downloader.cancel(id); return true; });
h('models:delete', async id => {
  const p = PACKS.find(x => x.id === id);
  // لا نمسح ملف مشترك مع نموذج ثاني منزّل
  const shared = new Set(PACKS.filter(o => o.id !== id && packStatus(o).installed).flatMap(o => o.files.map(f => f.folder + '/' + f.name)));
  for (const f of p.files) {
    if (shared.has(f.folder + '/' + f.name)) continue;
    for (const fp of [packFilePath(f), packFilePath(f) + '.part']) { try { await fs.promises.rm(fp, { force: true }); } catch (_) { } }
  }
  return modelsInfo();
});
downloader.on('progress', d => send('dl:progress', d));
downloader.on('done', d => send('dl:done', d));
downloader.on('error', d => send('dl:error', d));
downloader.on('cancelled', d => send('dl:cancelled', d));

h('models:import', async kind => {
  const filters = kind === 'flux' ? [{ name: 'GGUF', extensions: ['gguf'] }] : [{ name: 'Models', extensions: ['safetensors', 'ckpt', 'pt', 'pth'] }];
  const r = await dialog.showOpenDialog(win, { title: 'اختار ملفات النموذج', properties: ['openFile', 'multiSelections'], filters });
  if (r.canceled) return null;
  const folder = { lora: 'loras', sd15: 'checkpoints', sdxl: 'checkpoints', flux: 'diffusion_models', upscale: 'upscale_models' }[kind];
  send('busy', { text: 'نسخ الملفات لمجلد النماذج…' });
  try {
    for (const src of r.filePaths) {
      const name = path.basename(src);
      const dest = path.join(settings.modelsDir, folder, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (!fs.existsSync(dest)) await fs.promises.copyFile(src, dest);
      if (kind !== 'lora' && kind !== 'upscale') {
        settings.customModels = settings.customModels.filter(c => c.file !== name);
        settings.customModels.push({ file: name, folder, family: kind, name: name.replace(/\.(safetensors|ckpt|gguf)$/i, '') });
      }
    }
    saveSettings();
  } finally { send('busy', null); }
  return modelsInfo();
});
h('models:removeCustom', async file => {
  const c = settings.customModels.find(x => x.file === file);
  settings.customModels = settings.customModels.filter(x => x.file !== file); saveSettings();
  if (c) await fs.promises.rm(path.join(settings.modelsDir, c.folder, c.file), { force: true });
  return modelsInfo();
});
h('models:removeLora', async name => {
  await fs.promises.rm(path.join(settings.modelsDir, 'loras', name), { force: true });
  return modelsInfo();
});

// المحرك
h('engine:status', () => ({ state: engine.state, port: engine.port, mode: engine.mode, needsSetup: engine.needsSetup() }));
h('engine:setup', async () => { await engine.setup(); await engine.start(); return true; });
h('engine:start', async mode => { await engine.start(mode); return engine.state; });
h('engine:restart', async mode => { await engine.restart(mode); return engine.state; });
h('engine:log', () => { shell.openPath(engine.logFile); return true; });

// المعرض
h('gallery:list', () => gallery.filter(g => fs.existsSync(g.file)));
h('gallery:add', items => { gallery.unshift(...items); saveGallery(); return gallery; });
h('gallery:update', (id, patch) => { const g = gallery.find(x => x.id === id); if (g) Object.assign(g, patch); saveGallery(); return g; });
h('gallery:remove', async ids => {
  for (const id of ids) {
    const g = gallery.find(x => x.id === id);
    if (g) { try { await shell.trashItem(g.file); } catch (_) { try { fs.rmSync(g.file, { force: true }); } catch (__) { } } }
  }
  gallery = gallery.filter(x => !ids.includes(x.id)); saveGallery(); return true;
});

// ملفات
h('file:openImage', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'اختار صورة', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }] });
  return r.canceled ? null : r.filePaths[0];
});
h('file:saveAs', async (defName, filters) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), defName), filters });
  return r.canceled ? null : r.filePath;
});
h('file:writeDataUrl', (dest, dataUrl) => { fs.writeFileSync(dest, Buffer.from(dataUrl.split(',')[1], 'base64')); return true; });
h('file:copy', (src, dest) => { fs.copyFileSync(src, dest); return true; });
h('shell:show', p => { shell.showItemInFolder(p); return true; });
h('shell:open', p => { shell.openPath(p); return true; });
h('shell:external', url => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });

// ------------------------------------------------------------------ التشغيل
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(async () => {
  hw = await detect();
  engine = new Engine({ resourcesDir: resourcesEngine, dataRoot, getSettings: () => settings, hw });
  engine.on('state', s => send('engine:state', s));
  engine.on('setup-progress', p => send('engine:setup-progress', p));
  applyTheme();
  createWindow();
  win.webContents.once('did-finish-load', () => { if (!engine.needsSetup()) engine.start(); else engine.setState('needs-setup'); });
});
app.on('window-all-closed', async () => { downloader.jobs.forEach((_, id) => downloader.cancel(id)); if (engine) await engine.stop(); app.quit(); });
app.on('before-quit', () => { if (engine) engine.stop(); });
