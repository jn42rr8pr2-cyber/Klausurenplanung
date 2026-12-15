// CSV-Hilfen: Trennzeichen ; , Tab automatisch, Anführungszeichen, UTF-8 oder Windows-1252.
(function (root) {
  function decode(bytes) {
    if (typeof bytes === 'string') return bytes.replace(/^﻿/, '');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { text = new TextDecoder('windows-1252').decode(bytes); }
    return text.replace(/^﻿/, '');
  }

  function detectSep(text) {
    const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
    const counts = [';', ',', '\t'].map((s) => [s, first.split(s).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : ';';
  }

  function parseRows(input) {
    const text = decode(input);
    const sep = detectSep(text);
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim())).filter((r) => r.some((c) => c));
  }

  // Datum "20.12.2026", "20.12.26", "2026-12-20" -> "2026-12-20"
  function parseDate(s) {
    s = String(s || '').trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
    if (m) {
      const y = m[3].length === 2 ? '20' + m[3] : m[3];
      return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    return null;
  }

  // Ferien/Sperrtermine: "von;bis;Bezeichnung" (bis optional), Kopfzeile optional
  function parseFerien(input) {
    const out = []; const warnings = [];
    parseRows(input).forEach((r, i) => {
      const von = parseDate(r[0]);
      if (!von) { if (i > 0) warnings.push(`Zeile ${i + 1}: kein Datum erkannt – übersprungen.`); return; }
      const bis = parseDate(r[1]) || von;
      const grund = (parseDate(r[1]) ? r[2] : r[1]) || 'Ferien';
      out.push({ von, bis: bis < von ? von : bis, grund });
    });
    return { termine: out, warnings };
  }

  // Kurslisten: je Zeile ein Schüler in einem Kurs.
  // Erkannte Spalten (Kopfzeile): Kurs, Schüler/Name, Nachname, Vorname, Profil, Fach, Lehrer
  // Ohne Kopfzeile: Kurs; Name [; Vorname] [; Profil]
  function parseKurse(input) {
    const rows = parseRows(input);
    if (!rows.length) return { eintraege: [], warnings: ['Datei ist leer.'] };
    const h = rows[0].map((c) => c.toLowerCase());
    const find = (re) => h.findIndex((c) => re.test(c));
    let col = { kurs: find(/kurs|unterricht|gruppe/), name: find(/sch(ü|ue)ler|^name$|schüler.*name/),
      nach: find(/nachname|familienname/), vor: find(/vorname|rufname/), profil: find(/profil/),
      fach: find(/^fach/), lehrer: find(/lehr/) };
    let start = 1;
    if (col.kurs < 0 || (col.name < 0 && col.nach < 0)) {
      start = 0;
      col = { kurs: 0, name: 1, nach: -1, vor: rows[0].length > 2 ? 2 : -1, profil: rows[0].length > 3 ? 3 : -1, fach: -1, lehrer: -1 };
    }
    const eintraege = []; const warnings = [];
    for (let i = start; i < rows.length; i++) {
      const r = rows[i]; const g = (k) => (col[k] >= 0 ? r[col[k]] || '' : '');
      let name = g('name');
      if (col.nach >= 0) name = [g('nach'), g('vor')].filter(Boolean).join(', ');
      else if (col.vor >= 0 && g('vor')) name = `${name}, ${g('vor')}`;
      if (!name) { warnings.push(`Zeile ${i + 1}: kein Name – übersprungen.`); continue; }
      eintraege.push({ kurs: g('kurs'), name, profil: g('profil'), fach: g('fach'), lehrer: g('lehrer') });
    }
    return { eintraege, warnings };
  }

  // WebUntis-Unterrichtsexport: lessonId, lessonNumber, subject, teacher, klassen, studentgroup, periods, …
  // Zeilen können komplett in Anführungszeichen stehen ("a<TAB>b<TAB>c").
  function parseUntisUnterricht(input) {
    const lines = decode(input).split(/\r?\n/).map((l) => {
      const t = l.trim();
      return /^".*"$/.test(t) && !t.slice(1, -1).includes('"') ? t.slice(1, -1) : l;
    });
    const rows = parseRows(lines.join('\n'));
    if (!rows.length) return { unterrichte: [], warnings: ['Datei ist leer.'] };
    const h = rows[0].map((c) => c.toLowerCase().replace(/[^a-z]/g, ''));
    const col = (n) => h.indexOf(n);
    const c = { nr: col('lessonnumber'), id: col('lessonid'), fach: col('subject'), lehrer: col('teacher'), klassen: col('klassen'),
      gruppe: col('studentgroup'), std: col('periods') };
    if (c.fach < 0 || c.klassen < 0) return { unterrichte: [], warnings: ['Spalten „subject“ und „klassen“ nicht gefunden.'] };
    const map = new Map();
    for (const r of rows.slice(1)) {
      const g = (k) => (c[k] >= 0 ? r[c[k]] || '' : '');
      const fach = g('fach'); if (!fach) continue;
      const klassen = g('klassen').split('~').map((x) => x.trim()).filter(Boolean);
      const gruppe = g('gruppe');
      const name = gruppe || `${fach} ${klassen.join(', ')}`;
      // Jahrgang = führende Zahl der Klasse bzw. Gruppe; Profil = Rest ("11 BI" -> 11 / BI)
      const jgOf = (s) => (String(s).match(/^\s*(\d{1,2})/) || [])[1] || '';
      const jahrgang = jgOf(klassen[0] || '') || jgOf(gruppe);
      const profile = klassen.map((k) => k.replace(/^\s*\d{1,2}\s*/, '').trim()).filter(Boolean);
      const key = (g('nr') || g('id') || name) + '|' + name;
      const u = map.get(key) || { name, fach, lehrer: [], jahrgang, klassen, profile, stunden: 0 };
      g('lehrer').split('~').map((x) => x.trim()).filter(Boolean).forEach((l) => !u.lehrer.includes(l) && u.lehrer.push(l));
      u.stunden = Math.max(u.stunden, parseInt(g('std'), 10) || 0);
      map.set(key, u);
    }
    // gleiche Kursnamen im selben Jahrgang zusammenführen
    const out = new Map();
    for (const u of map.values()) {
      const k = u.jahrgang + '|' + u.name.toLowerCase();
      const o = out.get(k);
      if (!o) { out.set(k, u); continue; }
      u.lehrer.forEach((l) => !o.lehrer.includes(l) && o.lehrer.push(l));
      u.profile.forEach((p) => !o.profile.includes(p) && o.profile.push(p));
      o.stunden += u.stunden;
    }
    return { unterrichte: [...out.values()], warnings: [] };
  }

  // "Nachname, Vorname (Rufname)" -> "Nachname, Vorname"
  const schuelerName = (s) => String(s || '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();

  // Excel mit einem Tabellenblatt je Kurs: Blattname = Kursname, Namen in Spalte "Name" (sonst erste Spalte)
  function kurseAusBlaettern(blaetter) {
    return blaetter.map((b) => {
      const zeilen = (b.zeilen || []).map((r) => r.map((c) => String(c ?? '').trim()));
      let start = 0, col = 0;
      const kopf = zeilen.findIndex((r) => r.some((c) => /^(name|sch(ü|ue)ler|nachname)/i.test(c)));
      if (kopf >= 0 && kopf < 5) { start = kopf + 1; col = zeilen[kopf].findIndex((c) => /^(name|sch(ü|ue)ler|nachname)/i.test(c)); }
      const namen = [];
      for (const r of zeilen.slice(start)) {
        const n = schuelerName(r[col]);
        if (n && /[a-zäöüß]/i.test(n) && !namen.includes(n)) namen.push(n);
      }
      const jahrgang = (b.name.match(/(\d{1,2})/) || [])[1] || '';
      return { kurs: b.name.trim(), jahrgang, namen };
    });
  }

  // Kursnamen vergleichbar machen: Groß/klein, Leerzeichen und Zusätze in Klammern ignorieren
  // genau=true: Zusätze wie "(eA)" bzw. ":eA" bleiben als "ea" erhalten; sonst werden sie entfernt
  const kursSchluessel = (s, genau) => {
    let t = String(s || '').toLowerCase();
    t = genau ? t.replace(/[():]/g, ' ') : t.replace(/\([^)]*\)/g, '').replace(/:.*$/, '');
    return t.replace(/[\s_\-.]+/g, '');
  };

  // Untis-Stundenplan GPU001.TXT: Unr, Klasse, Lehrer, Fach, Raum, Tag (1=Mo), Stunde, …
  // Ergebnis: Gruppen je Jahrgang + Fach + Lehrkraft mit Wochenstunden [{tag, stunde}]
  function parseGpu001(input) {
    const rows = parseRows(input);
    const map = new Map();
    for (const r of rows) {
      const [unr, klasse = '', lehrer = '', fach = '', raum = '', tagS, stS] = r;
      const tag = parseInt(tagS, 10), stunde = parseInt(stS, 10);
      if (!fach || !(tag >= 1 && tag <= 5) || !(stunde >= 1)) continue;
      const jahrgang = (klasse.match(/^\s*(\d{1,2})/) || [])[1] || '';
      if (!jahrgang) continue; // z. B. Referendare, Sonderpläne
      // Oberstufe ("11 BI"): Fach-Spalte ist der Kurs ("MA1" -> "11 MA1"), gilt für alle Profile.
      // Sek I ("7b"): Kurs = Fach + Klasse.
      const oberstufe = /^\s*\d{1,2}\s+\S/.test(klasse);
      const kurs = oberstufe ? `${jahrgang} ${fach}` : `${fach} ${klasse}`;
      const key = kurs; // Groß-/Kleinschreibung unterscheidet Kurse ("BI" ≠ "bi")
      const g = map.get(key) || { kurs, jahrgang, fach, lehrer: '', lehrerListe: [], klassen: [], unr: [], slots: [], raeume: {} };
      if (raum) g.raeume[raum] = (g.raeume[raum] || 0) + 1;
      if (lehrer && !g.lehrerListe.includes(lehrer)) g.lehrerListe.push(lehrer);
      g.lehrer = g.lehrerListe.join(', ');
      if (klasse && !g.klassen.includes(klasse)) g.klassen.push(klasse);
      if (unr && !g.unr.includes(unr)) g.unr.push(unr);
      if (!g.slots.some((x) => x.tag === tag && x.stunde === stunde)) g.slots.push({ tag, stunde });
      map.set(key, g);
    }
    return [...map.values()].map((g) => ({
      ...g,
      slots: g.slots.sort((a, b) => a.tag - b.tag || a.stunde - b.stunde),
      raum: Object.entries(g.raeume).sort((a, b) => b[1] - a[1])[0]?.[0] || '',
      titel: g.kurs,
      info: [g.lehrer, g.klassen.join(', ')].filter(Boolean).join(' · '),
      anzahl: g.slots.length
    })).sort((a, b) => (+a.jahrgang - +b.jahrgang) || a.kurs.localeCompare(b.kurs, 'de'));
  }

  const api = { parseGpu001, schuelerName, kurseAusBlaettern, kursSchluessel, parseUntisUnterricht, decode, parseRows, parseDate, parseFerien, parseKurse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpCsv = api;
})(typeof window !== 'undefined' ? window : globalThis);
