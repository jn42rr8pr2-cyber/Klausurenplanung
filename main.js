// Klausurenplanung – Hauptprozess (Electron)
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

let win;
const datei = (n) => path.join(app.getPath('userData'), n);
const klarDatei = () => datei('plan.json');   // alt, unverschlüsselt
const encDatei = () => datei('plan.enc');     // verschlüsselt (Windows: DPAPI, macOS: Schlüsselbund)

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
// Automatische Sicherung nur verschlüsselt. Kann eine vorhandene plan.enc nicht gelesen werden
// (z. B. Schlüsselbund nach Update), wird nichts überschrieben: autoGesperrt bleibt gesetzt.
let autoGesperrt = false;
function autoLaden() {
  const verfuegbar = safeStorage.isEncryptionAvailable();
  if (fs.existsSync(encDatei())) {
    try {
      if (!verfuegbar) throw new Error('Verschlüsselung nicht verfügbar');
      return { plan: JSON.parse(safeStorage.decryptString(fs.readFileSync(encDatei()))), verschluesselt: true };
    } catch (e) {
      autoGesperrt = true;
      return { fehler: 'Der gesicherte Plan (plan.enc) kann nicht entschlüsselt werden. Er wird nicht überschrieben. '
        + 'Automatisches Speichern ist ausgeschaltet. Bitte eine mit „Speichern …“ exportierte Datei laden.' };
    }
  }
  if (!verfuegbar) {
    autoGesperrt = true;
    return { fehler: 'Verschlüsselung ist auf diesem Gerät nicht verfügbar. Automatisches Speichern ist ausgeschaltet. '
      + 'Bitte mit „Speichern …“ sichern.' };
  }
  // alte Klartext-Datei (bis v0.9.x): laden, beim nächsten Speichern verschlüsselt ersetzen
  return { plan: fs.existsSync(klarDatei()) ? JSON.parse(fs.readFileSync(klarDatei(), 'utf8')) : null, verschluesselt: true };
}
function autoSpeichern(plan) {
  if (autoGesperrt || !safeStorage.isEncryptionAvailable()) return false;
  fs.writeFileSync(encDatei(), safeStorage.encryptString(JSON.stringify(plan)));
  if (fs.existsSync(klarDatei())) fs.rmSync(klarDatei(), { force: true });
  return true;
}
handle('auto-load', async () => autoLaden());
handle('auto-save', async (plan) => autoSpeichern(plan));

// ---------- Dateien ----------
const MAX_DATEI = 20e6;
function pruefeGroesse(f) {
  if (fs.statSync(f).size > MAX_DATEI) throw new Error(`${path.basename(f)} ist zu groß (höchstens ${MAX_DATEI / 1e6} MB).`);
  return f;
}
// Nur selbst gespeicherte Dateien dürfen im Ordner gezeigt werden.
const gespeichert = new Set();
const merke = (f) => { if (f) gespeichert.add(f); return f; };
async function saveDialog(title, defaultName, ext, label) {
  const r = await dialog.showSaveDialog(win, {
    title, defaultPath: path.join(app.getPath('downloads'), defaultName),
    filters: [{ name: label, extensions: [ext] }]
  });
  return r.canceled ? null : merke(r.filePath);
}

handle('open-file', async (title, exts, label) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters: [{ name: label, extensions: exts }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = pruefeGroesse(r.filePaths[0]);
  return { name: path.basename(f), bytes: new Uint8Array(fs.readFileSync(f)) };
});

// Excel-Kurslisten (.xls/.xlsx/.ods): je Tabellenblatt eine Zeilenliste
handle('excel-open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Excel-Kurslisten öffnen', properties: ['openFile'],
    filters: [{ name: 'Excel', extensions: ['xls', 'xlsx', 'ods'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  pruefeGroesse(r.filePaths[0]);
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

// ---------- PDF ----------
handle('export-pdf', async (html, baseName, quer) => {
  const file = await saveDialog('Als PDF speichern', `${baseName}.pdf`, 'pdf', 'PDF');
  if (!file) return null;
  const pw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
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

handle('show-file', async (f) => { if (!gespeichert.has(f)) return false; shell.showItemInFolder(f); return true; });
