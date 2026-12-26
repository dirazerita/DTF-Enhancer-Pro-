// Tinta Tajam untuk desktop: menyajikan berkas aplikasi dari paket dan menjalankan mesin hitung di proses terpisah.
const { app, BrowserWindow, MessageChannelMain, Menu, net, protocol, session, shell, utilityProcess } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; worker-src 'self' blob:; connect-src 'self' blob: https://api.openai.com https://generativelanguage.googleapis.com; object-src 'none'; base-uri 'none'; form-action 'none'";

let engine = null;
function connect(win) {
  if (!engine) {
    const models = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', 'models') : path.join(ROOT, 'models');
    engine = utilityProcess.fork(path.join(__dirname, 'mesin.cjs'), [models], { serviceName: 'Tinta Tajam mesin' });
    engine.on('exit', () => { engine = null; });
  }
  const { port1, port2 } = new MessageChannelMain();
  engine.postMessage('halaman', [port1]);
  win.webContents.postMessage('mesin', null, [port2]);
}

function create() {
  const win = new BrowserWindow({
    width: 1320, height: 840, minWidth: 420, minHeight: 600, backgroundColor: '#eef0ed', title: 'Tinta Tajam', icon: path.join(ROOT, 'icon-512.png'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://tinta/')) e.preventDefault(); });
  win.webContents.on('did-finish-load', () => connect(win));
  void win.loadURL('app://tinta/index.html');
  return win;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    protocol.handle('app', async (req) => {
      const f = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url).pathname)));
      if (!f.startsWith(ROOT + path.sep)) return new Response('', { status: 403 });
      try {
        const r = await net.fetch(pathToFileURL(f).href);
        const h = new Headers({ 'Content-Type': TYPE[path.extname(f)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' });
        if (f.endsWith('.html')) h.set('Content-Security-Policy', CSP);
        return new Response(r.body, { status: 200, headers: h });
      } catch { return new Response('', { status: 404 }); }
    });
    session.defaultSession.setSpellCheckerEnabled(false); // jangan mengunduh kamus ejaan
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write'));
    Menu.setApplicationMenu(null);
    const win = create();
    if (process.argv.includes('--uji')) require('./uji.cjs').run(app, win, fs);
  });
}
