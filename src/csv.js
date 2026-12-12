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

  const api = { decode, parseRows, parseDate, parseFerien, parseKurse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpCsv = api;
})(typeof window !== 'undefined' ? window : globalThis);
