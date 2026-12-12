const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/planer');
const C = require('../src/csv');
const I = require('../src/ical');

function beispiel() {
  const plan = P.neuerPlan();
  plan.halbjahr = { name: 'Test', von: '2027-02-01', bis: '2027-06-30' };
  plan.jahrgaenge = [{ id: 'j12', name: '12', profile: [{ id: 'nat', name: 'Naturwiss.' }, { id: 'spr', name: 'Sprachlich' }] }];
  plan.faecher = [{ id: 'ma', name: 'Mathematik', kuerzel: 'Ma', abstand: 21 }, { id: 'ph', name: 'Physik', kuerzel: 'Ph' }, { id: 'de', name: 'Deutsch', kuerzel: 'De' }];
  plan.kurse = [
    { id: 'k1', name: 'Ma 12a', jahrgangId: 'j12', fachId: 'ma', profile: [], schueler: ['Anna', 'Ben', 'Cem'], stundenplan: P.slotsAusText('Mo 1-2, Do 3'), anzahl: 2, dauer: 3, lage: 'frei', wichtigkeit: 3 },
    { id: 'k2', name: 'Ph 12', jahrgangId: 'j12', fachId: 'ph', profile: ['nat'], schueler: ['Anna', 'Dora'], stundenplan: P.slotsAusText('Di 3-4'), anzahl: 2, dauer: 2, lage: 'früh', wichtigkeit: 3 },
    { id: 'k3', name: 'De 12b', jahrgangId: 'j12', fachId: 'de', profile: [], schueler: ['Ben', 'Dora', 'Emil'], stundenplan: [], anzahl: 2, dauer: 4, lage: 'spät', wichtigkeit: 5 }
  ];
  plan.sperren = [{ id: 's1', von: '2027-03-29', bis: '2027-04-09', grund: 'Osterferien' }];
  return plan;
}

test('Stundenplan-Text hin und zurück', () => {
  const s = P.slotsAusText('Mo 1-2, Do 3, fr 5/6');
  assert.equal(s.length, 5);
  assert.equal(P.slotsText(s), 'Mo 1-2, Do 3, Fr 5-6');
});

test('Vorschlag ohne Konflikte, Regeln eingehalten', () => {
  const plan = beispiel();
  const r = P.vorschlag(plan, { alleNeu: true });
  assert.equal(r.unplatziert, 0);
  assert.equal(plan.klausuren.length, 6);
  const k = P.pruefen(plan).filter((x) => x.schwer);
  assert.deepEqual(k, []);
  for (const kl of plan.klausuren) {
    assert.ok(kl.datum >= '2027-02-01' && kl.datum <= '2027-06-30');
    assert.ok(!(kl.datum >= '2027-03-29' && kl.datum <= '2027-04-09'));
    if (kl.kursId === 'k1') assert.ok([1, 4].includes(P.wochentag(kl.datum)));
    if (kl.kursId === 'k2') { assert.equal(P.wochentag(kl.datum), 2); assert.equal(kl.stunde, 3); }
  }
  const ma = plan.klausuren.filter((k) => k.kursId === 'k1').sort((a, b) => a.nr - b.nr);
  assert.ok(P.diffDays(ma[0].datum, ma[1].datum) >= 21);
});

test('Fixierte Klausuren bleiben, Konflikte werden erkannt', () => {
  const plan = beispiel();
  P.vorschlag(plan, { alleNeu: true });
  const a = plan.klausuren.find((k) => k.kursId === 'k1' && k.nr === 1);
  const b = plan.klausuren.find((k) => k.kursId === 'k3' && k.nr === 1);
  b.datum = a.datum; b.fixiert = true; // Ben schreibt zwei am selben Tag
  assert.ok(P.pruefen(plan).some((k) => k.art === 'tag'));
  P.vorschlag(plan, { alleNeu: true });
  assert.equal(b.datum, plan.klausuren.find((k) => k.id === b.id).datum);
  assert.ok(!P.pruefen(plan).some((k) => k.art === 'tag'));
});

test('Profile ohne Schülerlisten überschneiden sich', () => {
  const plan = beispiel();
  plan.kurse.forEach((k) => (k.schueler = []));
  const t1 = P.teilnehmer(plan, plan.kurse[0]); // ganzer Jahrgang
  const t2 = P.teilnehmer(plan, plan.kurse[1]); // nat
  assert.ok(P.ueberschneidung(t1, t2));
  plan.kurse[0].profile = ['spr'];
  assert.ok(!P.ueberschneidung(P.teilnehmer(plan, plan.kurse[0]), t2));
});

test('CSV: Ferien und Kurse', () => {
  const f = C.parseFerien('von;bis;Bezeichnung\n21.12.2026;06.01.2027;Weihnachtsferien\n2027-05-14;;Brückentag');
  assert.equal(f.termine.length, 2);
  assert.deepEqual(f.termine[0], { von: '2026-12-21', bis: '2027-01-06', grund: 'Weihnachtsferien' });
  assert.equal(f.termine[1].bis, '2027-05-14');
  const k = C.parseKurse('Kurs;Nachname;Vorname;Profil\nMa 12a;Muster;Anna;nat\nMa 12a;Beispiel;Ben;spr');
  assert.equal(k.eintraege.length, 2);
  assert.equal(k.eintraege[0].name, 'Muster, Anna');
  assert.equal(k.eintraege[1].profil, 'spr');
});

test('iCal: Wochenmuster aus Terminen', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'DTSTART:20270201T074500', 'DTEND:20270201T091500', 'SUMMARY:Ma 12a', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20270208T074500', 'DTEND:20270208T091500', 'SUMMARY:Ma 12a', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20270204T093500', 'DTEND:20270204T102000', 'SUMMARY:Ma 12a', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20270202T093500', 'DTEND:20270202T110500', 'SUMMARY:Ph 12', 'STATUS:CANCELLED', 'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const ev = I.parseIcs(ics);
  assert.equal(ev.length, 3);
  const g = I.gruppieren(ev, P.neuerPlan().raster);
  assert.equal(g.length, 1);
  assert.equal(P.slotsText(g[0].slots), 'Mo 1-2, Do 3');
});
