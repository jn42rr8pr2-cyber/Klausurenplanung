// Verschlüsselte automatische Sicherung (plan.enc) mit älteren Sicherungsständen.
// Ohne Electron testbar: krypto = safeStorage bzw. Ersatz mit isEncryptionAvailable/encryptString/decryptString.
const fs = require('fs');
const path = require('path');

const MAX_STAENDE = 10;
const STAND = /^plan-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.enc$/;
const BEISEITE = /^plan-unlesbar-.*\.enc$/;

function speicher(ordner, krypto) {
  const datei = path.join(ordner, 'plan.enc');
  const klar = path.join(ordner, 'plan.json');            // alt, unverschlüsselt (bis v0.9.x)
  const staendeOrdner = path.join(ordner, 'sicherungen');
  // Kann eine vorhandene plan.enc nicht gelesen werden, wird nichts überschrieben: gesperrt bleibt gesetzt,
  // bis die Datei mit entsperren() beiseitegelegt wurde.
  let gesperrt = false;

  const lesen = (f) => JSON.parse(krypto.decryptString(fs.readFileSync(f)));
  const zeitstempel = (d) => {
    const z = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
  };
  // Erst vollständig in eine Nebendatei schreiben, dann umbenennen: ein Absturz hinterlässt nie eine halbe plan.enc.
  function sicherSchreiben(ziel, daten) {
    const tmp = ziel + '.tmp';
    fs.writeFileSync(tmp, daten);
    fs.renameSync(tmp, ziel);
  }

  function staende() {
    if (!fs.existsSync(staendeOrdner)) return [];
    return fs.readdirSync(staendeOrdner).filter((n) => STAND.test(n)).sort().reverse();
  }
  // Stand vom letzten Programmlauf aufheben, höchstens MAX_STAENDE
  function standAnlegen() {
    fs.mkdirSync(staendeOrdner, { recursive: true });
    const ziel = path.join(staendeOrdner, `plan-${zeitstempel(fs.statSync(datei).mtime)}.enc`);
    if (!fs.existsSync(ziel)) fs.copyFileSync(datei, ziel);
    staende().slice(MAX_STAENDE).forEach((n) => fs.rmSync(path.join(staendeOrdner, n), { force: true }));
  }

  function laden() {
    const verfuegbar = krypto.isEncryptionAvailable();
    if (fs.existsSync(datei)) {
      let plan;
      try {
        if (!verfuegbar) throw new Error('Verschlüsselung nicht verfügbar');
        plan = lesen(datei);
      } catch {
        gesperrt = true;
        return { entsperrbar: verfuegbar, fehler: 'Der gesicherte Plan (plan.enc) kann nicht entschlüsselt werden. Er wird nicht überschrieben. '
          + 'Automatisches Speichern ist ausgeschaltet.' };
      }
      try { standAnlegen(); } catch { /* Sicherungsstand ist nur zusätzlich, der Plan ist geladen */ }
      return { plan };
    }
    if (!verfuegbar) {
      gesperrt = true;
      return { entsperrbar: false, fehler: 'Verschlüsselung ist auf diesem Gerät nicht verfügbar. Automatisches Speichern ist ausgeschaltet. '
        + 'Bitte mit „Speichern unter …“ sichern.' };
    }
    // alte Klartext-Datei: laden, beim nächsten Speichern verschlüsselt ersetzen
    return { plan: fs.existsSync(klar) ? JSON.parse(fs.readFileSync(klar, 'utf8')) : null };
  }

  function speichern(plan) {
    if (gesperrt || !krypto.isEncryptionAvailable()) return false;
    sicherSchreiben(datei, krypto.encryptString(JSON.stringify(plan)));
    fs.rmSync(klar, { force: true });
    return true;
  }

  // Unlesbare plan.enc umbenennen (nicht löschen) und automatisches Speichern wieder einschalten
  function entsperren() {
    if (!krypto.isEncryptionAvailable()) return false;
    if (gesperrt && fs.existsSync(datei)) fs.renameSync(datei, path.join(ordner, `plan-unlesbar-${zeitstempel(new Date())}.enc`));
    gesperrt = false;
    return true;
  }

  // Nur Stände anbieten, die sich auf diesem Gerät auch lesen lassen
  function staendeListe() {
    const out = [];
    for (const n of staende()) {
      try {
        const p = lesen(path.join(staendeOrdner, n));
        out.push({ id: n, halbjahr: p.halbjahr?.name || '', kurse: p.kurse.length, termine: p.klausuren.filter((k) => k.datum).length });
      } catch { /* unlesbar: nicht anbieten */ }
    }
    return out;
  }
  function standLesen(id) {
    if (!STAND.test(String(id))) throw new Error('Unbekannter Sicherungsstand');
    return lesen(path.join(staendeOrdner, id));
  }

  // „Alles löschen“: auch Sicherungsstände und beiseitegelegte Dateien
  function allesLoeschen() {
    fs.rmSync(staendeOrdner, { recursive: true, force: true });
    for (const f of [datei, datei + '.tmp', klar]) fs.rmSync(f, { force: true });
    if (fs.existsSync(ordner)) fs.readdirSync(ordner).filter((n) => BEISEITE.test(n)).forEach((n) => fs.rmSync(path.join(ordner, n), { force: true }));
    gesperrt = !krypto.isEncryptionAvailable();
    return !gesperrt;
  }

  return { laden, speichern, entsperren, staendeListe, standLesen, allesLoeschen };
}

module.exports = { speicher, MAX_STAENDE };
