const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/planer');
const C = require('../src/csv');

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
  plan.kurse = plan.kurse.slice(0, 2);
  plan.kurse.forEach((k) => { k.schueler = []; k.anzahl = 1; });
  P.klausurenAbgleichen(plan);
  plan.klausuren.forEach((k) => (k.datum = '2027-02-09'));
  const tag = () => P.pruefen(plan).filter((k) => k.art === 'tag').length;
  assert.equal(tag(), 1);                    // ganzer Jahrgang und „nat“
  plan.kurse[0].profile = ['spr'];
  assert.equal(tag(), 0);                    // „spr“ und „nat“
  plan.kurse[1].profile = [];
  plan.kurse[0].schueler = ['Anna'];         // Liste nur in einem Kurs
  assert.equal(tag(), 1);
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


test('Raster: Freitag abweichend', () => {
  const r = P.standardRaster();
  assert.equal(r.length, 9);
  assert.equal(P.rasterFuer(r, 5)[6].beginn, '13:15');
  assert.equal(P.rasterFuer(r, 4)[6].beginn, '14:05');
});

test('Untis-XML', () => {
  const X = require('../src/untisxml');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><document><lessons>
    <lesson id="LS_1"><lesson_subject id="SU_MA"/><lesson_teacher id="TR_BAR"/><lesson_classes id="CL_12"/><lesson_studentgroup id="SG_12ma1"/>
      <times><time><assigned_day>1</assigned_day><assigned_period>1</assigned_period></time><time><assigned_day>1</assigned_day><assigned_period>2</assigned_period></time></times></lesson>
    <lesson id="LS_2"><lesson_subject id="SU_MA"/><lesson_classes id="CL_12"/><lesson_studentgroup id="SG_12ma1"/>
      <times><time><assigned_day>4</assigned_day><assigned_period>3</assigned_period></time></times></lesson>
    <lesson id="LS_3"><lesson_subject id="SU_PH"/><lesson_classes id="CL_7A CL_7B"/>
      <times><time><assigned_day>2</assigned_day><assigned_period>5</assigned_period></time></times></lesson>
  </lessons></document>`;
  const g = X.parseUntisXml(xml);
  assert.equal(g.length, 2);
  const ma = g.find((x) => x.titel === '12ma1');
  assert.equal(P.slotsText(ma.slots), 'Mo 1-2, Do 3');
  assert.equal(ma.info, 'BAR');
  assert.ok(g.find((x) => x.titel === 'PH 7A 7B'));
});

test('WebUntis-Unterrichtsexport', () => {
  const t = '"lessonId\tlessonNumber\tsubject\tteacher\tklassen\tstudentgroup\tperiods\tstartDate\tendDate\troom\tforeignKey"\n' +
    '"12913\t16200\tre\tOl\t11 BI~11 GEO~11 WP\t11 re\t2\t17.08.2026\t02.07.2027\t\t"\n' +
    '"12914\t16201\tMa\tBar~Xy\t11 BI\t11 Ma1\t4\t17.08.2026\t02.07.2027\tR1\t"\n' +
    '"12915\t16300\tD\tAb\t7a\t\t4\t17.08.2026\t02.07.2027\t\t"\n';
  const { unterrichte } = C.parseUntisUnterricht(t);
  assert.equal(unterrichte.length, 3);
  const re = unterrichte[0];
  assert.deepEqual([re.name, re.fach, re.jahrgang, re.profile.join(','), re.lehrer.join(',')], ['11 re', 're', '11', 'BI,GEO,WP', 'Ol']);
  assert.deepEqual(unterrichte[1].lehrer, ['Bar', 'Xy']);
  assert.deepEqual([unterrichte[2].name, unterrichte[2].jahrgang], ['D 7a', '7']);
});

test('Excel-Kurslisten (ein Blatt je Kurs)', () => {
  const r = C.kurseAusBlaettern([
    { name: '11 MA1', zeilen: [['Name'], ['Muster, Anna Maria (Anna)'], ['Beispiel, Ben'], [''], ['Muster, Anna Maria (Anna)']] },
    { name: '12 MA1 (eA)', zeilen: [['Name']] },
    { name: 'Physik 7a', zeilen: [['Klasse 7a'], ['Name', 'Geburtsdatum'], ['Test, Tom (Tommy)', '1.1.2014']] }
  ]);
  assert.deepEqual(r[0], { kurs: '11 MA1', jahrgang: '11', namen: ['Muster, Anna Maria', 'Beispiel, Ben'] });
  assert.deepEqual(r[1].namen, []);
  assert.deepEqual([r[2].jahrgang, r[2].namen], ['7', ['Test, Tom']]);
  assert.equal(C.kursSchluessel('12 MA1 (eA)'), C.kursSchluessel('12 Ma1'));
});

test('Untis GPU001', () => {
  const t = '138,"11 BI","Bt","MA1","205",5,1,,\n138,"11 GEO","Bt","MA1","205",5,1,,\n138,"11 BI","Bt","MA1","205",2,3,,\n' +
    '84,"12 GEO","Pf","GEO","203",5,1,,\n84,"12 GEO","Gi","GEO","203",5,1,,\n' +
    '1,"7b","Ma","ma","148",1,1,,\n2,"7a","Ab","ma","148",2,1,,\n9,"Ref0","Xx","ma","1",1,1,,\n';
  const g = C.parseGpu001(t);
  assert.deepEqual(g.map((x) => x.titel), ['ma 7a', 'ma 7b', '11 MA1', '12 GEO']);
  const ma = g.find((x) => x.titel === '11 MA1');
  assert.equal(P.slotsText(ma.slots), 'Di 3, Fr 1');
  assert.deepEqual(ma.klassen, ['11 BI', '11 GEO']);
  assert.equal(g.find((x) => x.titel === '12 GEO').lehrer, 'Pf, Gi');
});

test('Kursnamen vergleichen', () => {
  assert.equal(C.kursSchluessel('12 MA1 (eA)', true), C.kursSchluessel('12 MA1:eA', true));
  assert.notEqual(C.kursSchluessel('12 MA1:eA', true), C.kursSchluessel('12 MA1:gA', true));
  assert.equal(C.kursSchluessel('12 MA1:eA'), C.kursSchluessel('12 Ma1'));
});

test('GPU017-Export', () => {
  const E = require('../src/untisexport');
  const plan = P.neuerPlan();
  plan.kurse = [{ id: 'a', name: '11 MA1', untisName: '11 MA1', untisUnr: ['308'], lehrer: 'Bt', raum: '205', jahrgangId: 'j', dauer: 2 },
    { id: 'b', name: '12 MA1 (eA)', untisName: '12 MA1:eA', untisUnr: ['211', '212'], lehrer: 'Bt, Ru', raum: '', jahrgangId: 'k', dauer: 3 }];
  plan.klausuren = [
    { id: 1, kursId: 'b', nr: 1, datum: '2026-12-15', stunde: 4, dauer: null, text: 'GTR "erlaubt"', raum: '202' },
    { id: 2, kursId: 'a', nr: 2, datum: '2026-12-14', stunde: 3, dauer: null },
    { id: 3, kursId: 'a', nr: 1, datum: null }];
  const r = E.gpu017(plan);
  assert.equal(r.anzahl, 2);
  assert.equal(r.text, '"11 MA1 K2";1;"";20261214;3;4;"11 MA1";"308";"";"Bt";"205"\r\n' +
    '"12 MA1:eA K1";2;"GTR ""erlaubt""";20261215;4;6;"12 MA1:eA";"211~212";"";"Bt~Ru";"202"\r\n');
  assert.equal(E.gpu017(plan, 'k').anzahl, 1);
});

test('Gleiche Fächer mit parallelem Unterricht schreiben gekoppelt', () => {
  const plan = P.neuerPlan();
  plan.halbjahr = { von: '2027-02-01', bis: '2027-06-30' };
  plan.jahrgaenge = [{ id: 'j', name: '12', profile: [{ id: 'a', name: 'BI' }, { id: 'b', name: 'GEO' }] }];
  plan.faecher = [{ id: 'ma', name: 'Mathematik' }, { id: 'de', name: 'Deutsch' }];
  const kurs = (id, fachId, sp) => ({ id, name: id, jahrgangId: 'j', fachId, profile: [], schueler: [], stundenplan: P.slotsAusText(sp), anzahl: 2, dauer: 2, lage: 'frei' });
  plan.kurse = [kurs('MA1', 'ma', 'Di 1-2, Fr 3'), kurs('MA2', 'ma', 'Di 1-2'), kurs('MA3', 'ma', 'Mi 1'), kurs('DE1', 'de', 'Mo 1-2, Di 5'), kurs('DE2', 'de', 'Mo 1-2')];
  P.vorschlag(plan, { alleNeu: true });
  const kl = (k, nr) => plan.klausuren.find((x) => x.kursId === k && x.nr === nr);
  for (const nr of [1, 2]) {
    assert.equal(kl('MA1', nr).datum, kl('MA2', nr).datum);
    assert.equal(P.wochentag(kl('MA1', nr).datum), 2);
    assert.equal(kl('MA1', nr).stunde, 1);
    assert.notEqual(kl('MA1', nr).datum, kl('MA3', nr).datum); // nicht parallel -> getrennt
    assert.equal(kl('DE1', nr).datum, kl('DE2', nr).datum);
    assert.equal(P.wochentag(kl('DE1', nr).datum), 1);
  }
  assert.deepEqual(P.pruefen(plan).filter((k) => k.schwer), []);
});

test('Schülerlisten ohne Überschneidung -> kein Konflikt (auch verschiedene Fächer)', () => {
  const plan = P.neuerPlan();
  plan.halbjahr = { von: '2027-02-01', bis: '2027-03-30' };
  plan.regeln.fachGleicherTag = false;
  plan.jahrgaenge = [{ id: 'j', name: '11', profile: [{ id: 'a', name: 'BI' }] }];
  plan.faecher = [{ id: 'ma', name: 'Ma' }, { id: 'ph', name: 'Ph' }];
  plan.kurse = [{ id: 'k1', name: '11 MA1', jahrgangId: 'j', fachId: 'ma', profile: ['a'], schueler: ['A, B', 'C, D'], stundenplan: [], anzahl: 1 },
    { id: 'k2', name: '11 ph', jahrgangId: 'j', fachId: 'ph', profile: ['a'], schueler: ['E, F'], stundenplan: [], anzahl: 1 }];
  P.klausurenAbgleichen(plan);
  plan.klausuren.forEach((k) => (k.datum = '2027-02-09'));
  assert.deepEqual(P.pruefen(plan).filter((k) => k.schwer), []);
  plan.kurse[1].schueler.push('c, d');
  const k = P.pruefen(plan).filter((x) => x.art === 'tag');
  assert.equal(k.length, 1); assert.match(k[0].text, /c, d/i);
});

test('GPU001: BI und bi sind verschiedene Kurse', () => {
  const g = C.parseGpu001('231,"13 BI","Sd","BI","ntw5",1,6,,\n242,"13 GEO","Ra","bi","ntw2",1,6,,\n242,"13 GE","Ra","bi","ntw2",1,6,,\n');
  assert.deepEqual(g.map((x) => [x.titel, x.lehrer, x.klassen.join(',')]), [['13 bi', 'Ra', '13 GEO,13 GE'], ['13 BI', 'Sd', '13 BI']]);
});

test('Oberstufen-Vorgabe Klausurenanzahl', () => {
  const V = require('../src/vorgabe');
  assert.equal(V.zeile('12 MA1:eA', 'Mathematik', 'Ma'), 'MA');
  assert.equal(V.zeile('12 PS_BI', 'Biologie', 'Bi'), 'PS');
  assert.equal(V.zeile('11 fr-2.1', 'Französisch', 'Fr'), 'FL');
  assert.ok(V.istEA('12 MA1:eA') && V.istEA('12 MA1 (eA)') && !V.istEA('12 MA2'));
  assert.deepEqual(V.anzahl(12, 2, 'MA', [], true), { n: 2, vierstuendig: false });
  assert.equal(V.anzahl(12, 2, 'MA', [], false).n, 1);
  assert.equal(V.anzahl(13, 2, 'D', [], true).n, 0);
  assert.equal(V.anzahl(13, 2, 'D', [], false).n, 1);
  assert.deepEqual(V.anzahl(12, 2, 'D', ['BI'], true), { n: 2, vierstuendig: true });
  assert.equal(V.anzahl(11, 2, 'BI', ['BI'], false).n, 2);
  assert.equal(V.anzahl(11, 2, 'BI', ['GEO', 'WP'], false).n, 1);
  assert.equal(V.anzahl(12, 1, 'PS', [], false).n, 0);
  assert.equal(V.anzahl(12, 1, 'GEO', ['WP', 'KU'], false).n, 0);
});

test('Kopplung nur, wenn alle Klausurstunden parallel liegen', () => {
  const plan = P.neuerPlan();
  plan.halbjahr = { von: '2027-02-01', bis: '2027-06-30' };
  plan.jahrgaenge = [{ id: 'j', name: '12', profile: [] }];
  plan.faecher = [{ id: 'ma', name: 'Mathematik' }];
  const kurs = (id, sp, dauer) => ({ id, name: id, jahrgangId: 'j', fachId: 'ma', profile: [], schueler: [], stundenplan: P.slotsAusText(sp), anzahl: 1, dauer, lage: 'frei' });
  plan.kurse = [kurs('A', 'Mi 6, Fr 3-4', 2), kurs('B', 'Mi 6, Fr 3', 2), kurs('C', 'Mi 5-6, Fr 3-4', 2)];
  const g = P.fachGruppen(plan);
  assert.equal(g.get('A').key, g.get('C').key);           // Fr 3-4 gemeinsam
  assert.ok(!g.has('B'));                                  // nur 1 gemeinsame Stunde am Stück
  assert.deepEqual(g.get('A').slots, [{ tag: 5, stunde: 3 }]);
  plan.kurse[2].dauer = 3;                                 // 3 Stunden nötig -> keine Kopplung mehr
  assert.equal(P.fachGruppen(plan).size, 0);
});

// Kleiner Plan mit einer Klausur je Kurs
function klein(kurse) {
  const plan = P.neuerPlan();
  plan.halbjahr = { von: '2027-02-01', bis: '2027-06-30' };
  plan.jahrgaenge = [{ id: 'j', name: '12', profile: [] }];
  plan.kurse = kurse.map(({ sp = '', ...k }) => ({ name: k.id, jahrgangId: 'j', fachId: k.id, lehrer: '', profile: [], schueler: [], stundenplan: P.slotsAusText(sp), anzahl: 1, dauer: 2, lage: 'frei', ...k }));
  P.klausurenAbgleichen(plan);
  return plan;
}
const schwer = (plan) => P.pruefen(plan).filter((k) => k.schwer);

test('Wochengrenze zählt je Schüler, nicht je Kurs', () => {
  const plan = klein([{ id: 'A', schueler: ['x', 'y'] }, { id: 'B', schueler: ['x'] }, { id: 'C', schueler: ['y'] }]);
  ['2027-02-08', '2027-02-09', '2027-02-10'].forEach((d, i) => (plan.klausuren[i].datum = d));
  assert.deepEqual(schwer(plan), []);        // x und y schreiben je 2
  plan.kurse[2].schueler.push('X');          // x schreibt jetzt 3 (Schreibweise egal)
  const k = schwer(plan);
  assert.equal(k.length, 1);
  assert.equal(k[0].art, 'woche');
  assert.equal(k[0].ids.length, 3);
  assert.match(k[0].text, /gemeinsame Schüler: x \(max\. 2\)/);
});

test('Gekoppelte Kurse ohne Listen zählen für eine Person nur einmal', () => {
  const plan = klein([{ id: 'M1', fachId: 'ma', sp: 'Mo 1-2' }, { id: 'M2', fachId: 'ma', sp: 'Mo 1-2' }, { id: 'D' }, { id: 'E' }]);
  ['2027-02-08', '2027-02-08', '2027-02-09'].forEach((d, i) => (plan.klausuren[i].datum = d));
  assert.deepEqual(schwer(plan), []);
  plan.klausuren[3].datum = '2027-02-10';
  assert.deepEqual(schwer(plan).map((k) => k.art), ['woche']);
});

test('Lehrkraft und Raum gleichzeitig doppelt', () => {
  const plan = klein([{ id: 'A', schueler: ['x'], lehrer: 'Bt', raum: '205' }, { id: 'B', schueler: ['y'], lehrer: 'bt', raum: '205' }]);
  const [a, b] = plan.klausuren;
  Object.assign(a, { datum: '2027-02-08', stunde: 1 }); Object.assign(b, { datum: '2027-02-08', stunde: 2 });
  assert.deepEqual(P.pruefen(plan).map((k) => [k.art, k.schwer]), [['lehrkraft', false], ['raum', false]]);
  b.stunde = 3;                              // direkt danach ist in Ordnung
  assert.deepEqual(P.pruefen(plan), []);
  b.stunde = 1; b.raum = '206'; plan.kurse[1].lehrer = 'Bt, Ru'; // Ru kann B übernehmen
  assert.deepEqual(P.pruefen(plan), []);
  a.aufsicht = 'Bt'; b.aufsicht = 'Bt'; a.raum = '206';          // ausdrücklich eingetragen
  assert.deepEqual(P.pruefen(plan).map((k) => [k.art, k.schwer]), [['lehrkraft', true], ['raum', true]]);
});

test('Klausurbeginn: passende Doppelstunde, nie über das Raster hinaus', () => {
  const plan = klein([{ id: 'A', sp: 'Mo 1, Mo 5-6' }, { id: 'B', sp: 'Di 9', dauer: 4 }]);
  const [a, b] = plan.kurse;
  assert.equal(P.startStunde(plan, a, '2027-02-08'), 5);
  assert.equal(P.startStunde(plan, a, '2027-02-08', 3), 5);
  assert.equal(P.startStunde(plan, b, '2027-02-09'), 6);
  assert.equal(P.startStunde(plan, a, '2027-02-09'), null);
  P.vorschlag(plan, { alleNeu: true });
  assert.deepEqual(plan.klausuren.map((k) => k.stunde), [5, 6]);
  plan.klausuren[1].stunde = 8;
  assert.deepEqual(schwer(plan).map((k) => k.art), ['raster']);
});

test('Nur echte Planungen werden als Datei angenommen', () => {
  assert.ok(P.istPlan(P.neuerPlan()));
  assert.ok(P.istPlan(JSON.parse(JSON.stringify(beispiel()))));
  for (const x of [null, [], {}, { foo: 1 }, 'x', { ...P.neuerPlan(), kurse: {} }, { ...beispiel(), kurse: [{ id: 'k' }] }, { ...beispiel(), raster: null }]) assert.ok(!P.istPlan(x));
});
