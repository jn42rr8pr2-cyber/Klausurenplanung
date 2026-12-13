// Stundenplan aus Untis-XML-Export einlesen (<lesson> mit <times><time><assigned_day>/<assigned_period>).
// Bewusst tolerant: Tag/Stunde werden auch aus anderen Elementnamen mit "day"/"period" bzw. "tag"/"stunde" gelesen.
(function (root) {
  const ent = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  const strip = (id) => ent(id).split(/\s+/).filter(Boolean).map((x) => x.replace(/^(SU|CL|TR|RM|SG|LS|DS)_/i, '')).join(' ');

  // erstes Element <name ...>text</name> oder <name id="..."/>
  function feld(block, re) {
    const m = block.match(new RegExp(`<(${re})\\b([^>]*?)(?:/>|>([\\s\\S]*?)</\\1>)`, 'i'));
    if (!m) return '';
    const id = (m[2].match(/\bid\s*=\s*"([^"]*)"/i) || [])[1];
    const text = m[3] && !/</.test(m[3]) ? m[3] : '';
    return strip(text || id || '');
  }

  function parseUntisXml(text) {
    text = String(text || '').replace(/^﻿/, '').replace(/<!--[\s\S]*?-->/g, '');
    // Untis-Kürzel → Langnamen (z. B. <subject id="SU_MA"><longname>Mathematik</longname>)
    const lessons = []; const re = /<lesson\b([^>]*)>([\s\S]*?)<\/lesson>/gi; let m;
    while ((m = re.exec(text))) {
      const b = m[2];
      const fach = feld(b, 'lesson_subject|subject|fach');
      const klassen = feld(b, 'lesson_classes|classes|klassen?');
      const lehrer = feld(b, 'lesson_teacher|teacher|lehrer');
      const gruppe = feld(b, 'lesson_studentgroup|studentgroup|lesson_alias|kurs');
      const slots = [];
      const tre = /<(time|zeit)\b[^>]*>([\s\S]*?)<\/\1>/gi; let t;
      while ((t = tre.exec(b))) {
        const tag = parseInt(feld(t[2], 'assigned_day|day|tag'), 10);
        const st = parseInt(feld(t[2], 'assigned_period|period|stunde'), 10);
        if (tag >= 1 && tag <= 7 && st >= 1) slots.push({ tag, stunde: st });
      }
      if (!slots.length) continue;
      const titel = gruppe || [fach, klassen].filter(Boolean).join(' ') || (m[1].match(/id="([^"]*)"/) || [])[1] || 'Unterricht';
      lessons.push({ titel, fach, klassen, lehrer, slots });
    }
    // gleiche Titel zusammenfassen
    const map = new Map();
    for (const l of lessons) {
      const g = map.get(l.titel) || { titel: l.titel, anzahl: 0, slots: [], info: new Set() };
      g.anzahl += l.slots.length; g.slots.push(...l.slots);
      [l.lehrer, l.klassen && l.titel.includes(l.klassen) ? '' : l.klassen].filter(Boolean).forEach((x) => g.info.add(x));
      map.set(l.titel, g);
    }
    return [...map.values()].map((g) => {
      const seen = new Set();
      const slots = g.slots.filter((s) => s.tag <= 5 && !seen.has(s.tag + '-' + s.stunde) && seen.add(s.tag + '-' + s.stunde))
        .sort((a, b) => a.tag - b.tag || a.stunde - b.stunde);
      return { titel: g.titel, anzahl: g.anzahl, slots, info: [...g.info].join(' · ') };
    }).sort((a, b) => a.titel.localeCompare(b.titel, 'de'));
  }

  const api = { parseUntisXml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpUntisXml = api;
})(typeof window !== 'undefined' ? window : globalThis);
