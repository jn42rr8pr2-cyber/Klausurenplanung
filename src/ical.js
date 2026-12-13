// iCal (.ics / WebUntis-Abo) einlesen und in einen Wochen-Stundenplan umrechnen.
(function (root) {
  function unfold(text) { return text.replace(/\r?\n[ \t]/g, ''); }

  const unesc = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

  // "20261214T074500Z" oder "20261214T074500" -> {datum:'2026-12-14', min: 465}
  function parseDt(value, params) {
    const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
    if (!m) return null;
    if (!m[4]) return { datum: `${m[1]}-${m[2]}-${m[3]}`, min: null };
    if (m[7]) { // UTC -> lokale Zeit (Rechner, i. d. R. Europe/Berlin)
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
      const p = (n) => String(n).padStart(2, '0');
      return { datum: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, min: d.getHours() * 60 + d.getMinutes() };
    }
    return { datum: `${m[1]}-${m[2]}-${m[3]}`, min: +m[4] * 60 + +m[5] };
  }

  function parseIcs(text) {
    const lines = unfold(String(text).replace(/^﻿/, '')).split(/\r?\n/);
    const events = []; let cur = null;
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
      if (line === 'END:VEVENT') { if (cur && cur.start) events.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = line.indexOf(':'); if (i < 0) continue;
      const [name, ...params] = line.slice(0, i).split(';');
      const value = line.slice(i + 1);
      switch (name.toUpperCase()) {
        case 'DTSTART': cur.start = parseDt(value, params); break;
        case 'DTEND': cur.end = parseDt(value, params); break;
        case 'SUMMARY': cur.summary = unesc(value); break;
        case 'DESCRIPTION': cur.description = unesc(value); break;
        case 'LOCATION': cur.location = unesc(value); break;
        case 'STATUS': cur.status = value.trim().toUpperCase(); break;
      }
    }
    return events.filter((e) => e.status !== 'CANCELLED' && e.start.min != null);
  }

  const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
  const weekday = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

  // Stunden, die ein Termin überdeckt (mind. halbe Überlappung)
  function stundenFuer(startMin, endMin, raster) {
    const out = [];
    for (const s of raster) {
      const a = toMin(s.beginn), b = toMin(s.ende);
      const ov = Math.min(b, endMin) - Math.max(a, startMin);
      if (ov >= (b - a) / 2) out.push(s.nr);
    }
    if (!out.length) { // nächstgelegene Stunde
      let best = null, bd = Infinity;
      for (const s of raster) { const d = Math.abs(toMin(s.beginn) - startMin); if (d < bd) { bd = d; best = s.nr; } }
      if (best != null) out.push(best);
    }
    return out;
  }

  // Gruppen nach Titel (SUMMARY) -> Wochenmuster [{tag:1..5, stunde}]
  // raster: Array oder Funktion (wochentag) -> Array
  function gruppieren(events, raster) {
    const rf = typeof raster === 'function' ? raster : () => raster;
    const groups = new Map();
    for (const e of events) {
      const key = e.summary || '(ohne Titel)';
      const g = groups.get(key) || { titel: key, anzahl: 0, slots: new Map(), info: new Set() };
      g.anzahl++;
      const tag = weekday(e.start.datum);
      const endMin = e.end && e.end.min != null ? e.end.min : e.start.min + 45;
      for (const st of stundenFuer(e.start.min, endMin, rf(tag))) {
        const k = `${tag}-${st}`; g.slots.set(k, (g.slots.get(k) || 0) + 1);
      }
      if (e.location) g.info.add(e.location);
      if (e.description) g.info.add(e.description);
      groups.set(key, g);
    }
    return [...groups.values()].map((g) => {
      const max = Math.max(...g.slots.values());
      const slots = [...g.slots.entries()]
        .filter(([, n]) => n >= Math.max(1, Math.ceil(max * 0.3)))
        .map(([k]) => { const [tag, stunde] = k.split('-').map(Number); return { tag, stunde }; })
        .filter((s) => s.tag >= 1 && s.tag <= 5)
        .sort((a, b) => a.tag - b.tag || a.stunde - b.stunde);
      return { titel: g.titel, anzahl: g.anzahl, slots, info: [...g.info].slice(0, 3).join(' · ') };
    }).sort((a, b) => a.titel.localeCompare(b.titel, 'de'));
  }

  const api = { parseIcs, gruppieren, stundenFuer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpIcal = api;
})(typeof window !== 'undefined' ? window : globalThis);
