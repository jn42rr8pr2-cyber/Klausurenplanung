// Export der Klausuren als Untis-Importdatei GPU017.TXT
// Spalten: Name; ID; Text; Datum (JJJJMMTT); von Stunde; bis Stunde; Kurse (~); Unterrichtsnummern (~); Schüler (~); Aufsicht (~); Räume (~)
(function (root) {
  const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const liste = (s) => String(s || '').split(/[,;~]+/).map((x) => x.trim()).filter(Boolean).join('~');

  function gpu017(plan, jahrgangId) {
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const kl = plan.klausuren
      .filter((x) => x.datum && kursMap.has(x.kursId) && (!jahrgangId || kursMap.get(x.kursId).jahrgangId === jahrgangId))
      .sort((a, b) => a.datum.localeCompare(b.datum) || (a.stunde || 0) - (b.stunde || 0) || kursMap.get(a.kursId).name.localeCompare(kursMap.get(b.kursId).name));
    const zeilen = kl.map((x, i) => {
      const k = kursMap.get(x.kursId);
      const kurs = k.untisName || k.name;
      const von = x.stunde || 1;
      const dauer = x.dauer || k.dauer || 2;
      return [
        q(`${kurs} K${x.nr}`), i + 1, q(x.text || ''), x.datum.replace(/-/g, ''), von, von + dauer - 1,
        q(kurs), q(liste((k.untisUnr || []).join('~'))), q(''), q(liste(x.aufsicht || k.lehrer)), q(liste(x.raum || k.raum))
      ].join(';');
    });
    return { text: zeilen.join('\r\n') + (zeilen.length ? '\r\n' : ''), anzahl: zeilen.length };
  }

  const api = { gpu017 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpUntisExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
