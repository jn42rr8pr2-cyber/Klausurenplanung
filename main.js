// Klausurenplanung – Hauptprozess (Electron)
const { app, BrowserWindow, ipcMain, dialog, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');

let win;
const autoFile = () => path.join(app.getPath('userData'), 'plan.json');

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    title: 'Klausurenplanung',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}
app.setAboutPanelOptions({ copyright: 'Felix Bartels · erstellt mit Claude Opus 5.5' });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });

const handle = (name, fn) => ipcMain.handle(name, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; }
  catch (err) { return { ok: false, error: err.message || String(err) }; }
});

// ---------- Automatisch speichern ----------
handle('auto-load', async () => (fs.existsSync(autoFile()) ? JSON.parse(fs.readFileSync(autoFile(), 'utf8')) : null));
handle('auto-save', async (plan) => { fs.writeFileSync(autoFile(), JSON.stringify(plan)); return true; });

// ---------- Dateien ----------
async function saveDialog(title, defaultName, ext, label) {
  const r = await dialog.showSaveDialog(win, {
    title, defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: label, extensions: [ext] }]
  });
  return r.canceled ? null : r.filePath;
}

handle('open-file', async (title, exts, label) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters: [{ name: label, extensions: exts }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = r.filePaths[0];
  return { name: path.basename(f), bytes: new Uint8Array(fs.readFileSync(f)) };
});

handle('plan-save', async (plan, name) => {
  const file = await saveDialog('Planung speichern', `${name || 'Klausurenplanung'}.klausurplan.json`, 'json', 'Klausurplanung');
  if (!file) return null;
  fs.writeFileSync(file, JSON.stringify(plan, null, 1));
  return file;
});

// ---------- iCal-Abo laden ----------
handle('ical-fetch', async (url) => {
  url = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) throw new Error('Bitte einen Link beginnend mit https:// oder webcal:// angeben.');
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`Abruf fehlgeschlagen (HTTP ${res.status}).`);
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('Unter dem Link liegt kein iCal-Kalender.');
  return text;
});

// ---------- PDF ----------
handle('export-pdf', async (html, baseName, quer) => {
  const file = await saveDialog('Als PDF speichern', `${baseName}.pdf`, 'pdf', 'PDF');
  if (!file) return null;
  const pw = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await pw.webContents.printToPDF({
      pageSize: 'A4', landscape: !!quer, printBackground: true,
      margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 }
    });
    fs.writeFileSync(file, pdf);
  } finally { pw.destroy(); }
  return file;
});

handle('show-file', async (f) => { shell.showItemInFolder(f); return true; });
