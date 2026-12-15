const { contextBridge, ipcRenderer } = require('electron');

// Nur diese Funktionen des Hauptprozesses sind für die Oberfläche freigegeben.
const ERLAUBT = new Set([
  'auto-load',
  'auto-save',
  'open-file',
  'excel-open',
  'plan-save',
  'ical-fetch',
  'export-pdf',
  'export-text',
  'show-file'
]);

const call = async (name, ...args) => {
  if (!ERLAUBT.has(name)) throw new Error('Unbekannte Funktion: ' + name);
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

contextBridge.exposeInMainWorld('api', { call });
