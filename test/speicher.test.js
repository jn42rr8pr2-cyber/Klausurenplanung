const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { speicher, MAX_STAENDE } = require('../src/speicher');

// Ersatz für Electron safeStorage; „kaputt“ = Schlüssel passt nicht mehr
const krypto = (o = {}) => ({
  isEncryptionAvailable: () => o.verfuegbar !== false,
  encryptString: (s) => Buffer.from('v1' + Buffer.from(s).toString('base64')),
  decryptString: (b) => { const s = b.toString(); if (o.kaputt || !s.startsWith('v1')) throw new Error('Schlüssel'); return Buffer.from(s.slice(2), 'base64').toString(); }
});
const plan = (n) => ({ halbjahr: { name: 'HJ' + n }, kurse: [{}], klausuren: [{ datum: '2027-02-01' }, { datum: null }] });
function ordner(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

test('Speichern und Laden, alte Klartext-Datei wird ersetzt', (t) => {
  const d = ordner(t);
  fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify(plan(0)));
  const s = speicher(d, krypto());
  assert.deepEqual(s.laden().plan, plan(0));
  assert.equal(s.speichern(plan(1)), true);
  assert.deepEqual(fs.readdirSync(d), ['plan.enc']);
  assert.deepEqual(speicher(d, krypto()).laden().plan, plan(1));
});

test('Je Programmstart ein Sicherungsstand, höchstens MAX_STAENDE', (t) => {
  const d = ordner(t);
  for (let i = 0; i < MAX_STAENDE + 3; i++) {
    const s = speicher(d, krypto()); s.laden(); s.speichern(plan(i));
    const zeit = new Date(2027, 0, 1 + i); fs.utimesSync(path.join(d, 'plan.enc'), zeit, zeit);
  }
  const s = speicher(d, krypto()); s.laden();
  const l = s.staendeListe();
  assert.equal(l.length, MAX_STAENDE);
  assert.deepEqual([l[0].halbjahr, l[0].kurse, l[0].termine], ['HJ' + (MAX_STAENDE + 2), 1, 1]); // neuester zuerst
  assert.deepEqual(s.standLesen(l[1].id), plan(MAX_STAENDE + 1));
  assert.throws(() => s.standLesen('../plan.enc'));
});

test('Unlesbare plan.enc wird nie überschrieben, Entsperren legt sie beiseite', (t) => {
  const d = ordner(t);
  fs.writeFileSync(path.join(d, 'plan.enc'), 'alt');
  const s = speicher(d, krypto());
  const r = s.laden();
  assert.ok(r.fehler && r.entsperrbar);
  assert.equal(s.speichern(plan(1)), false);
  assert.equal(fs.readFileSync(path.join(d, 'plan.enc'), 'utf8'), 'alt');
  assert.equal(s.entsperren(), true);
  assert.equal(s.speichern(plan(1)), true);
  const alt = fs.readdirSync(d).find((n) => n.startsWith('plan-unlesbar-'));
  assert.equal(fs.readFileSync(path.join(d, alt), 'utf8'), 'alt');
  assert.deepEqual(speicher(d, krypto()).laden().plan, plan(1));
});

test('Ohne Verschlüsselung wird nichts gespeichert', (t) => {
  const d = ordner(t);
  const s = speicher(d, krypto({ verfuegbar: false }));
  assert.equal(s.laden().entsperrbar, false);
  assert.equal(s.speichern(plan(1)), false);
  assert.equal(s.entsperren(), false);
  assert.deepEqual(fs.readdirSync(d), []);
});

test('Alles löschen entfernt auch Sicherungsstände und beiseitegelegte Dateien', (t) => {
  const d = ordner(t);
  fs.writeFileSync(path.join(d, 'plan.enc'), 'alt');
  fs.writeFileSync(path.join(d, 'andere.txt'), 'bleibt');
  let s = speicher(d, krypto()); s.laden(); s.entsperren(); s.speichern(plan(1));
  s = speicher(d, krypto()); s.laden();
  assert.equal(s.staendeListe().length, 1);
  assert.equal(s.allesLoeschen(), true);
  assert.deepEqual(fs.readdirSync(d), ['andere.txt']);
  assert.equal(s.speichern(plan(2)), true);
});
