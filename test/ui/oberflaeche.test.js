// Oberfläche im Browser mit nachgebildetem Hauptprozess (window.api).
// Browser: installiertes Chrome oder CHROME_PATH.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright-core');
const P = require('../../src/planer');

const SEITE = pathToFileURL(path.join(__dirname, '../../renderer/index.html')).href;
let browser;
test.before(async () => { browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }); });
test.after(() => browser?.close());

function beispiel() {
  const plan = P.neuerPlan();
  plan.halbjahr = { name: 'HJ', von: '2027-02-01', bis: '2027-03-31', nr: 2 };
  plan.faecherV = 1;
  plan.jahrgaenge = [{ id: 'j', name: '12', profile: [] }];
  plan.faecher = [{ id: 'f', name: 'Mathematik', kuerzel: 'Ma' }];
  plan.kurse = [{ id: 'k', name: '12 MA1', jahrgangId: 'j', fachId: 'f', lehrer: 'Bt', profile: [], schueler: [], stundenplan: P.slotsAusText('Mo 1-2'), anzahl: 1, dauer: 2, lage: 'frei', wichtigkeit: 3, abstand: null }];
  plan.klausuren = [{ id: 'q', kursId: 'k', nr: 1, datum: '2027-02-08', stunde: 1, dauer: null, fixiert: true, lage: '' }];
  return plan;
}
// antworten: Name -> Rückgabe des Hauptprozesses
async function oeffnen(t, antworten = {}) {
  const page = await browser.newPage();
  const fehler = []; page.on('pageerror', (e) => fehler.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(fehler, []); });
  await page.addInitScript((a) => {
    window.aufrufe = [];
    window.api = { call: async (name, ...args) => {
      window.aufrufe.push([name, JSON.parse(JSON.stringify(args))]);
      const r = name in a ? a[name] : true;
      return r?.text !== undefined ? { name: r.name, bytes: new TextEncoder().encode(r.text) } : r;
    } };
  }, { 'auto-load': { plan: beispiel() }, ...antworten });
  await page.goto(SEITE);
  return page;
}
const plan = (page) => page.evaluate(() => plan);
const namen = (page) => page.evaluate(() => window.aufrufe.map((x) => x[0]));
const toast = (page, re) => page.locator('#toast', { hasText: re }).waitFor();

test('Enter im Klausurdialog übernimmt, Abbrechen und Esc verwerfen', async (t) => {
  const page = await oeffnen(t);
  const raum = async (wert, ende) => { await page.click('.chip'); await page.fill('[name=raum]', wert); await ende(); await page.locator('#dlg').waitFor({ state: 'hidden' }); return (await plan(page)).klausuren[0].raum; };
  assert.equal(await raum('205', () => page.press('[name=raum]', 'Enter')), '205');
  assert.equal(await raum('999', () => page.click('text=Abbrechen')), '205');
  assert.equal(await raum('999', () => page.keyboard.press('Escape')), '205');
});

test('Rückgängig und Wiederholen', async (t) => {
  const page = await oeffnen(t);
  assert.ok(await page.isDisabled('#btnUndo'));
  await page.click('.chip'); await page.fill('[name=datum]', '2027-02-15'); await page.press('[name=raum]', 'Enter');
  await page.locator('[data-datum="2027-02-15"] .chip').waitFor();
  await page.keyboard.press('Control+z');
  await page.locator('[data-datum="2027-02-08"] .chip').waitFor();
  await page.keyboard.press('Control+y');
  await page.locator('[data-datum="2027-02-15"] .chip').waitFor();
  await page.click('#btnUndo');
  assert.equal((await plan(page)).klausuren[0].datum, '2027-02-08');
  assert.ok(await page.isDisabled('#btnUndo'));
});

test('Fremde JSON-Datei ändert nichts, echte Planung lässt sich rückgängig machen', async (t) => {
  let page = await oeffnen(t, { 'open-file': { name: 'fremd.json', text: '{"foo":1}' } });
  await page.click('#btnOeffnen'); await toast(page, /keine Klausurplanung/);
  assert.equal((await plan(page)).kurse.length, 1);
  page = await oeffnen(t, { 'open-file': { name: 'leer.json', text: JSON.stringify(P.neuerPlan()) } });
  await page.click('#btnOeffnen'); await toast(page, /Geöffnet/);
  assert.equal((await plan(page)).kurse.length, 0);
  await page.click('#btnUndo');
  assert.equal((await plan(page)).kurse.length, 1);
});

test('GPU001-Import behält von Hand geänderte Klausurenanzahl und fixierte Termine', async (t) => {
  const page = await oeffnen(t, { 'open-file': { name: 'GPU001.TXT', text: '1,"12 BI","Bt","MA1","205",1,1,,\n1,"12 BI","Bt","MA1","205",1,2,,\n' } });
  const importieren = async () => { await page.click('[data-tab=io]'); await page.click('#btnGpuDatei'); await page.click('text="Importieren"'); await toast(page, /aktualisiert/); };
  await page.click('[data-tab=kurse]'); await page.fill('[data-f=anzahl]', '3'); await page.press('[data-f=anzahl]', 'Tab');
  await importieren();
  let p = await plan(page);
  assert.equal(p.kurse[0].anzahl, 3);
  assert.equal(p.klausuren.find((k) => k.id === 'q').datum, '2027-02-08');
  await page.click('[data-tab=kurse]'); await page.click('#btnVorgabe');  // ausdrücklich: Vorgabe gilt wieder
  p = await plan(page);
  assert.equal(p.kurse[0].anzahl, 1);
});

test('Unlesbare Sicherung: Weiterarbeiten schaltet das automatische Speichern wieder ein', async (t) => {
  const page = await oeffnen(t, { 'auto-load': { fehler: 'nicht lesbar.', entsperrbar: true } });
  await page.click('[data-tab=stamm]'); await page.fill('#jgNeuName', '11'); await page.click('#btnJgNeu');
  await page.waitForTimeout(600);
  assert.ok(!(await namen(page)).includes('auto-save'));
  await page.click('#btnNeuBeginnen');
  await page.locator('#autoWarn').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.aufrufe.some((x) => x[0] === 'auto-save'));
  assert.ok((await namen(page)).includes('auto-entsperren'));
});

test('Sicherungsstand wiederherstellen', async (t) => {
  const alt = beispiel(); alt.halbjahr.name = 'Alter Stand';
  const page = await oeffnen(t, { staende: [{ id: 'plan-2027-01-05_08-30-00.enc', halbjahr: 'Alter Stand', kurse: 1, termine: 1 }], 'stand-lesen': alt });
  await page.click('[data-tab=io]'); await page.click('#btnStaende');
  await page.locator('#dlg', { hasText: '05.01.2027, 08:30 Uhr' }).waitFor();
  await page.click('#dlg button.primary'); await toast(page, /wiederhergestellt/);
  assert.equal((await plan(page)).halbjahr.name, 'Alter Stand');
});

test('Alles löschen lässt sich nicht zurückholen', async (t) => {
  const page = await oeffnen(t);
  await page.click('[data-tab=io]'); await page.click('#btnAllClear'); await page.click('text=Ohne Sichern löschen');
  await toast(page, /komplett gelöscht/);
  assert.equal((await plan(page)).kurse.length, 0);
  assert.ok(await page.isDisabled('#btnUndo'));
  assert.ok((await namen(page)).includes('auto-loeschen'));
});
