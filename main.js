// Klausurenplanung – Hauptprozess (Electron)
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const dns = require('dns').promises;
const { isIP, isIPv4 } = require('net');

let win;
const autoFile = () => path.join(app.getPath('userData'), 'plan.json');

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    title: 'Klausurenplanung',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}
app.setAboutPanelOptions({ copyright: 'Felix Bartels · erstellt mit Claude Opus 5.5' });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });

// ---------- Sicherheit ----------
// Nur die eigene Oberfläche (renderer/index.html im Hauptframe) darf den Hauptprozess aufrufen.
const vomFenster = (e) => {
  const f = e.senderFrame;
  return !!f && !f.parent && /^file:\/\/.*\/renderer\/index\.html$/.test(f.url.split(/[?#]/)[0]);
};
// Keine Navigation weg von der App, keine neuen Fenster.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (ev, url) => { if (url !== wc.getURL()) ev.preventDefault(); });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

const handle = (name, fn) => ipcMain.handle(name, async (e, ...args) => {
  if (!vomFenster(e)) return { ok: false, error: 'Nicht erlaubt' };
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

// Excel-Kurslisten (.xls/.xlsx/.ods): je Tabellenblatt eine Zeilenliste
handle('excel-open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Excel-Kurslisten öffnen', properties: ['openFile'],
    filters: [{ name: 'Excel', extensions: ['xls', 'xlsx', 'ods'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const XLSX = require('xlsx');
  const wb = XLSX.read(fs.readFileSync(r.filePaths[0]), { type: 'buffer' });
  return {
    name: path.basename(r.filePaths[0]),
    blaetter: wb.SheetNames.map((n) => ({ name: n, zeilen: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false }) }))
  };
});

// Textdatei speichern (Untis erwartet Windows-Zeichensatz)
handle('export-text', async (text, defaultName) => {
  const file = await saveDialog('Für Untis exportieren', String(defaultName || 'GPU017.TXT'), 'TXT', 'Untis-Datei');
  if (!file) return null;
  fs.writeFileSync(file, Buffer.from(String(text), 'latin1'));
  return file;
});

handle('plan-save', async (plan, name) => {
  const file = await saveDialog('Planung speichern', `${name || 'Klausurenplanung'}.klausurplan.json`, 'json', 'Klausurplanung');
  if (!file) return null;
  fs.writeFileSync(file, JSON.stringify(plan, null, 1));
  return file;
});

// ---------- iCal-Abo laden ----------
// Nur http(s), nicht an den eigenen Rechner (localhost, 127.x, ::1, 169.254.x). Das Schulnetz (10.x, 192.168.x …)
// bleibt erlaubt, weil Schulserver dort liegen können. Jede Weiterleitung wird erneut geprüft.
function eigenerRechner(ip) {
  if (ip.toLowerCase().startsWith('::ffff:')) ip = ip.slice(7);
  if (isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 127 || a === 0 || (a === 169 && b === 254); }
  const x = ip.toLowerCase();
  return x === '::1' || x === '::' || /^fe[89ab]/.test(x);
}
async function pruefeZiel(u) {
  const url = new URL(u);
  if (!/^https?:$/.test(url.protocol)) throw new Error('Bitte einen Link beginnend mit https:// oder webcal:// angeben.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const adressen = isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (/^localhost$/i.test(host) || adressen.some(eigenerRechner)) throw new Error('Dieser Kalender-Link ist nicht erlaubt.');
}
// Eigene Sitzung für den Kalender-Abruf: jede Anfrage (auch nach Weiterleitungen) wird geprüft
let icalSitzung;
function icalSession() {
  if (!icalSitzung) {
    icalSitzung = session.fromPartition('ical');
    icalSitzung.webRequest.onBeforeRequest((d, cb) => { pruefeZiel(d.url).then(() => cb({}), () => cb({ cancel: true })); });
  }
  return icalSitzung;
}
handle('ical-fetch', async (url) => {
  url = String(url || '').trim().replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) throw new Error('Bitte einen Link beginnend mit https:// oder webcal:// angeben.');
  await pruefeZiel(url); // für eine verständliche Fehlermeldung
  let res;
  try { res = await icalSession().fetch(url, { signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new Error(/BLOCKED_BY_CLIENT/.test(e.message) ? 'Dieser Kalender-Link ist nicht erlaubt (Weiterleitung).' : 'Abruf fehlgeschlagen: ' + e.message); }
  if (!res.ok) throw new Error(`Abruf fehlgeschlagen (HTTP ${res.status}).`);
  if (Number(res.headers.get('content-length')) > 20e6) throw new Error('Die Kalenderdatei ist zu groß.');
  const text = await res.text();
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('Unter dem Link liegt kein iCal-Kalender.');
  return text;
});

// ---------- PDF ----------
handle('export-pdf', async (html, baseName, quer) => {
  const file = await saveDialog('Als PDF speichern', `${baseName}.pdf`, 'pdf', 'PDF');
  if (!file) return null;
  const pw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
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
