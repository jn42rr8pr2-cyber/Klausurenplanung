// Klausurenplanung – Kernlogik: Daten, Regeln, Prüfung und Verteilungsvorschlag.
(function (root) {
  // ---------- Datum ----------
  const toD = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const toIso = (d) => d.toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = toD(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
  const diffDays = (a, b) => Math.round((toD(b) - toD(a)) / 86400000);
  const wochentag = (iso) => { const w = toD(iso).getUTCDay(); return w === 0 ? 7 : w; }; // Mo=1 … So=7
  const wochenStart = (iso) => addDays(iso, 1 - wochentag(iso));
  const TAGE = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const fmt = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };

  const uid = (p) => p + Math.random().toString(36).slice(2, 9);

  // ---------- Standarddaten ----------
  // Stundenraster Gymnasium Lütjenburg; freitags beginnen Stunde 7–9 früher (keine Mittagspause)
  function standardRaster() {
    return [
      ['07:55', '08:40'], ['08:45', '09:30'], ['09:45', '10:30'], ['10:35', '11:20'], ['11:35', '12:20'],
      ['12:25', '13:10'], ['14:05', '14:50', '13:15', '14:00'], ['14:50', '15:35', '14:05', '14:50'], ['15:40', '16:25', '14:50', '15:35']
    ].map(([beginn, ende, frBeginn = '', frEnde = ''], i) => ({ nr: i + 1, beginn, ende, frBeginn, frEnde }));
  }
  // Raster für einen Wochentag (1=Mo … 5=Fr), Freitags-Abweichungen berücksichtigt
  function rasterFuer(raster, tag) {
    return raster.map((r) => (tag === 5 && r.frBeginn ? { nr: r.nr, beginn: r.frBeginn, ende: r.frEnde || r.ende } : { nr: r.nr, beginn: r.beginn, ende: r.ende }));
  }

  function neuerPlan() {
    const raster = standardRaster();
    return {
      version: 1,
      halbjahr: { name: '', von: '', bis: '' },
      regeln: { maxProWoche: 2, maxProTag: 1, abstandStandard: 14, nurUnterrichtstage: true, fachGleicherTag: true },
      raster,
      jahrgaenge: [],
      faecher: [],
      kurse: [],
      schueler: [],
      sperren: [],
      klausuren: [],
      ical: { url: '', gruppen: [] }
    };
  }

  // Ist das eine gespeicherte Planung? (Schutz vor fremden oder beschädigten JSON-Dateien)
  function istPlan(o) {
    const objekt = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    const liste = (x, ok) => Array.isArray(x) && x.every((e) => objekt(e) && ok(e));
    const optional = (x, ok) => x === undefined || ok(x);
    const text = (x) => typeof x === 'string';
    const datum = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
    return objekt(o) && objekt(o.halbjahr) &&
      liste(o.jahrgaenge, (j) => text(j.id) && text(j.name) && liste(j.profile, (p) => text(p.id))) &&
      liste(o.faecher, (f) => text(f.id) && text(f.name)) &&
      liste(o.kurse, (k) => text(k.id) && text(k.name) && ['profile', 'schueler', 'stundenplan'].every((f) => Array.isArray(k[f]))) &&
      liste(o.klausuren, (k) => text(k.id) && text(k.kursId) && (!k.datum || datum(k.datum))) &&
      optional(o.sperren, (x) => liste(x, (s) => text(s.id) && text(s.von))) &&
      optional(o.schueler, (x) => liste(x, (s) => text(s.name))) &&
      optional(o.raster, (x) => liste(x, (r) => Number.isFinite(r.nr))) &&
      optional(o.regeln, objekt) && optional(o.ical, objekt);
  }

  // ---------- Stundenplan-Text "Mo 1-2, Do 3" ----------
  function slotsAusText(text) {
    const out = [];
    const re = /(mo|di|mi|do|fr)[a-z]*\.?\s*([\d\s,\-–/]+)/gi; let m;
    while ((m = re.exec(String(text || '')))) {
      const tag = ['mo', 'di', 'mi', 'do', 'fr'].indexOf(m[1].toLowerCase()) + 1;
      for (const part of m[2].split(/[,/\s]+/).filter(Boolean)) {
        const [a, b] = part.split(/[-–]/).map(Number);
        if (!a) continue;
        for (let s = a; s <= (b || a); s++) out.push({ tag, stunde: s });
      }
    }
    return dedupSlots(out);
  }
  function dedupSlots(slots) {
    const seen = new Set();
    return slots.filter((s) => { const k = s.tag + '-' + s.stunde; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.tag - b.tag || a.stunde - b.stunde);
  }
  function slotsText(slots) {
    const by = {};
    for (const s of slots || []) (by[s.tag] ||= []).push(s.stunde);
    return Object.keys(by).sort().map((t) => {
      const st = by[t].sort((a, b) => a - b); const parts = []; let a = st[0], p = st[0];
      for (const x of st.slice(1).concat([null])) {
        if (x === p + 1) { p = x; continue; }
        parts.push(a === p ? `${a}` : `${a}-${p}`); a = p = x;
      }
      return `${TAGE[t]} ${parts.join(',')}`;
    }).join(', ');
  }

  // ---------- Hilfen ----------
  const byId = (arr, id) => arr.find((x) => x.id === id);
  const kursName = (plan, kurs) => kurs ? kurs.name : '?';

  function klausurenAbgleichen(plan) {
    const keep = [];
    for (const k of plan.kurse) {
      const n = Math.max(0, Math.min(8, parseInt(k.anzahl, 10) || 0));
      for (let nr = 1; nr <= n; nr++) {
        let kl = plan.klausuren.find((x) => x.kursId === k.id && x.nr === nr);
        if (!kl) kl = { id: uid('kl'), kursId: k.id, nr, datum: null, stunde: null, dauer: null, fixiert: false, lage: '' };
        keep.push(kl);
      }
    }
    plan.klausuren = keep;
    return plan;
  }

  const dauerVon = (plan, kl) => kl.dauer || byId(plan.kurse, kl.kursId)?.dauer || 2;
  const lageVon = (plan, kl) => kl.lage || byId(plan.kurse, kl.kursId)?.lage || 'frei';

  function abstandVon(plan, kurs) {
    const f = byId(plan.faecher, kurs.fachId);
    const v = kurs.abstand ?? f?.abstand;
    return v != null && v !== '' ? +v : +plan.regeln.abstandStandard || 0;
  }

  function gesperrt(plan, iso, jgId) {
    return plan.sperren.find((s) => s.von <= iso && iso <= (s.bis || s.von) &&
      (!s.jahrgaenge || !s.jahrgaenge.length || s.jahrgaenge.includes(jgId)));
  }

  function schultage(plan, jgId) {
    const { von, bis } = plan.halbjahr; const out = [];
    if (!von || !bis || von > bis) return out;
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (wochentag(d) > 5) continue;
      if (gesperrt(plan, d, jgId)) continue;
      out.push(d);
    }
    return out;
  }

  // Gleiche Fächer im selben Jahrgang schreiben zusammen; deren Schüler doppeln sich nicht
  // Kopplung: gleiche Fächer im selben Jahrgang, die parallel Unterricht haben (gemeinsame Stunden im Stundenplan).
  // Ergebnis: Map kursId -> { key, slots } (slots = gemeinsame Stunden der Gruppe)
  function fachGruppen(plan) {
    const out = new Map();
    if (plan.regeln.fachGleicherTag === false) return out;
    // Startstunden, ab denen alle gemeinsamen Stunden für d Stunden am Stück reichen
    const starts = (set, d) => {
      const res = [];
      for (const x of set) {
        const [tag, st] = x.split('-').map(Number);
        let ok = true; for (let i = 1; i < d; i++) if (!set.has(tag + '-' + (st + i))) { ok = false; break; }
        if (ok) res.push({ tag, stunde: st });
      }
      return res.sort((a, b) => a.tag - b.tag || a.stunde - b.stunde);
    };
    const groups = [];
    const kurse = [...plan.kurse].filter((k) => k.fachId && (k.stundenplan || []).length && (+k.anzahl || 0) > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const k of kurse) {
      const ks = new Set(k.stundenplan.map((x) => x.tag + '-' + x.stunde));
      const dk = +k.dauer || 2;
      const g = groups.find((g) => {
        if (g.jg !== k.jahrgangId || g.fach !== k.fachId) return false;
        const common = new Set([...g.slots].filter((x) => ks.has(x)));
        return starts(common, Math.max(g.dauer, dk)).length > 0;   // alle nötigen Stunden parallel
      });
      if (g) { g.slots = new Set([...g.slots].filter((x) => ks.has(x))); g.dauer = Math.max(g.dauer, dk); g.kurse.push(k.id); }
      else groups.push({ jg: k.jahrgangId, fach: k.fachId, slots: ks, dauer: dk, kurse: [k.id] });
    }
    groups.forEach((g, i) => {
      if (g.kurse.length < 2) return;
      const st = starts(g.slots, g.dauer);
      g.kurse.forEach((id) => out.set(id, { key: 'G' + i, slots: st, dauer: g.dauer }));
    });
    return out;
  }

  // ---------- Belastung je Schüler ----------
  // Schülerliste eines Kurses (eigene Liste, sonst Verzeichnis über Profile) oder null, wenn unbekannt
  function namenVon(plan, kurs) {
    if (kurs.schueler?.length) return kurs.schueler;
    const namen = plan.schueler.filter((s) => s.jahrgangId === kurs.jahrgangId && (!kurs.profile?.length || kurs.profile.includes(s.profil))).map((s) => s.name);
    return namen.length ? namen : null;
  }

  // Personen = echte Schüler aus den Listen; wo Listen fehlen, zusätzlich eine angenommene Person je Profil.
  // Ergebnis: Map kursId -> Personen { name|null, einheit: Map kursId -> Schlüssel }.
  // Kurse mit gleichem Schlüssel (gekoppelte Kurse ohne Liste) besucht eine Person nur alternativ.
  function personenJeKurs(plan) {
    const gruppen = fachGruppen(plan);
    const einheit = (k) => gruppen.get(k.id)?.key || k.id;
    const profileVon = (k) => {
      if (k.profile?.length) return k.profile;
      const alle = byId(plan.jahrgaenge, k.jahrgangId)?.profile || [];
      return alle.length ? alle.map((p) => p.id) : ['_alle'];
    };
    const ohneListe = [], schueler = new Map();
    for (const k of plan.kurse) {
      const namen = namenVon(plan, k);
      if (!namen) { ohneListe.push(k); continue; }
      for (const n of new Set(namen.map((x) => x.toLowerCase()))) {
        if (!schueler.has(n)) schueler.set(n, { name: namen.find((x) => x.toLowerCase() === n), kurse: [] });
        schueler.get(n).kurse.push(k);
      }
    }
    const personen = [];
    for (const { name, kurse } of schueler.values()) {
      const eigene = new Map(kurse.map((k) => [k.id, k.id]));
      const belegt = new Set(kurse.map(einheit));
      const varianten = [];
      for (const jgId of new Set(kurse.map((k) => k.jahrgangId))) {
        const offen = ohneListe.filter((k) => k.jahrgangId === jgId && !belegt.has(einheit(k)));
        if (!offen.length) continue;
        // mögliche Profile: passend zu allen Kursen; bei widersprüchlichen Angaben alle genannten
        const listen = kurse.filter((k) => k.jahrgangId === jgId).map(profileVon);
        let profile = listen.reduce((x, y) => x.filter((p) => y.includes(p)));
        if (!profile.length) profile = [...new Set(listen.flat())];
        for (const p of profile) {
          const passend = offen.filter((k) => profileVon(k).includes(p));
          if (passend.length) varianten.push(new Map([...eigene, ...passend.map((k) => [k.id, einheit(k)])]));
        }
      }
      for (const v of varianten.length ? varianten : [eigene]) personen.push({ name, einheit: v });
    }
    const annahmen = new Map();
    for (const k of ohneListe) for (const p of profileVon(k)) {
      const key = k.jahrgangId + '|' + p;
      if (!annahmen.has(key)) annahmen.set(key, { name: null, einheit: new Map() });
      annahmen.get(key).einheit.set(k.id, einheit(k));
    }
    personen.push(...annahmen.values());
    const out = new Map(plan.kurse.map((k) => [k.id, []]));
    for (const p of personen) for (const id of p.einheit.keys()) out.get(id).push(p);
    return out;
  }

  // Wie viele der Klausuren schreibt diese Person?
  function belastung(person, klausuren) {
    const jeKurs = new Map(), jeEinheit = new Map();
    for (const kl of klausuren) {
      const e = person.einheit.get(kl.kursId); if (!e) continue;
      const n = (jeKurs.get(kl.kursId) || 0) + 1; jeKurs.set(kl.kursId, n);
      jeEinheit.set(e, Math.max(jeEinheit.get(e) || 0, n));
    }
    let summe = 0; for (const n of jeEinheit.values()) summe += n;
    return summe;
  }

  // ---------- Klausurzeit ----------
  const letzteStunde = (plan) => plan.raster.length ? Math.max(...plan.raster.map((r) => +r.nr)) : 9;
  // Beginn so weit vorziehen, dass die Klausur nicht über die letzte Stunde hinausgeht
  const imRaster = (plan, stunde, dauer) => Math.max(1, Math.min(stunde, letzteStunde(plan) - dauer + 1));

  // Beginn am Unterrichtstag: möglichst viele Klausurstunden im eigenen Unterricht, bei Gleichstand früh
  function startStunde(plan, kurs, iso, dauer = +kurs.dauer || 2) {
    const tag = wochentag(iso);
    const st = (kurs.stundenplan || []).filter((s) => s.tag === tag).map((s) => s.stunde).sort((a, b) => a - b);
    if (!st.length) return null;
    let best = null, bestN = -1;
    for (const s of st) {
      const beginn = imRaster(plan, s, dauer);
      const n = st.filter((x) => x >= beginn && x < beginn + dauer).length;
      if (n > bestN) { best = beginn; bestN = n; }
    }
    return best;
  }

  // ---------- Lehrkraft und Raum ----------
  const teile = (s) => [...new Set(String(s || '').split(/[,;~]+/).map((x) => x.trim()).filter(Boolean))];
  const gemeinsam = (a, b) => { const kb = new Set(b.map((x) => x.toLowerCase())); return a.filter((x) => kb.has(x.toLowerCase())); };
  function gleichzeitig(plan, a, b) {
    if (!a.datum || a.datum !== b.datum || !a.stunde || !b.stunde) return false;
    return a.stunde < b.stunde + dauerVon(plan, b) && b.stunde < a.stunde + dauerVon(plan, a);
  }
  // Welche Lehrkräfte/Räume sind doppelt belegt? lehrerSicher/raumSicher: in beiden Klausuren ausdrücklich eingetragen, sonst nur aus dem Kurs übernommen
  function doppelt(plan, a, b) {
    const ka = byId(plan.kurse, a.kursId), kb = byId(plan.kurse, b.kursId);
    const aA = teile(a.aufsicht), aB = teile(b.aufsicht), lA = aA.length ? aA : teile(ka.lehrer), lB = aB.length ? aB : teile(kb.lehrer);
    let lehrer = gemeinsam(lA, lB);
    // Lehrkräfte aus dem Kurs: kein Problem, solange für beide Klausuren verschiedene Personen übrig bleiben
    if (!aA.length && !aB.length) { if (new Set([...lA, ...lB].map((x) => x.toLowerCase())).size > 1) lehrer = []; }
    else if (!aA.length && lehrer.length < lA.length) lehrer = [];
    else if (!aB.length && lehrer.length < lB.length) lehrer = [];
    const rA = teile(a.raum), rB = teile(b.raum);
    const raum = gemeinsam(rA.length ? rA : teile(ka.raum), rB.length ? rB : teile(kb.raum));
    return { lehrer, raum, lehrerSicher: !!(aA.length && aB.length), raumSicher: !!(rA.length && rB.length) };
  }

  // ---------- Prüfung ----------
  function pruefen(plan) {
    const konflikte = [];
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const placed = plan.klausuren.filter((k) => k.datum && kursMap.has(k.kursId));
    const personen = personenJeKurs(plan);
    const add = (art, ids, text, schwer = true) => konflikte.push({ art, ids, text, schwer });
    const name = (kl) => `${kursMap.get(kl.kursId).name} (${kl.nr}.)`;

    for (const kl of plan.klausuren) if (!kl.datum && kursMap.has(kl.kursId)) add('offen', [kl.id], `${name(kl)} hat noch keinen Termin.`, false);

    for (const kl of placed) {
      const k = kursMap.get(kl.kursId);
      const s = gesperrt(plan, kl.datum, k.jahrgangId);
      if (s) add('sperre', [kl.id], `${name(kl)} am ${fmt(kl.datum)} liegt auf Sperrtermin „${s.grund}“.`);
      if (wochentag(kl.datum) > 5) add('wochenende', [kl.id], `${name(kl)} liegt am Wochenende (${fmt(kl.datum)}).`);
      if (plan.halbjahr.von && (kl.datum < plan.halbjahr.von || kl.datum > plan.halbjahr.bis))
        add('halbjahr', [kl.id], `${name(kl)} liegt außerhalb des Halbjahres (${fmt(kl.datum)}).`);
      if (plan.regeln.nurUnterrichtstage && (k.stundenplan || []).length && startStunde(plan, k, kl.datum) == null)
        add('stundenplan', [kl.id], `${name(kl)}: Kurs hat ${TAGE[wochentag(kl.datum)]} keinen Unterricht.`, false);
      const ende = (kl.stunde || 1) + dauerVon(plan, kl) - 1;
      if (ende > letzteStunde(plan)) add('raster', [kl.id], `${name(kl)} am ${fmt(kl.datum)} geht bis zur ${ende}. Stunde, das Stundenraster endet nach der ${letzteStunde(plan)}.`);
    }
    // Abstand innerhalb eines Kurses
    for (const k of plan.kurse) {
      const list = placed.filter((x) => x.kursId === k.id).sort((a, b) => a.datum.localeCompare(b.datum));
      const ab = abstandVon(plan, k);
      for (let i = 1; i < list.length; i++) {
        const d = diffDays(list[i - 1].datum, list[i].datum);
        if (d < ab) add('abstand', [list[i - 1].id, list[i].id], `${k.name}: nur ${d} Tage zwischen ${list[i - 1].nr}. und ${list[i].nr}. Klausur (mind. ${ab}).`);
      }
    }
    // Schüler: pro Tag / pro Woche
    const maxTag = +plan.regeln.maxProTag || 1, maxWoche = +plan.regeln.maxProWoche || 99;
    const byDay = new Map(), byWeek = new Map();
    for (const kl of placed) {
      (byDay.get(kl.datum) || byDay.set(kl.datum, []).get(kl.datum)).push(kl);
      const w = wochenStart(kl.datum);
      (byWeek.get(w) || byWeek.set(w, []).get(w)).push(kl);
    }
    const gruppenPruefen = (map, max, art, label) => {
      for (const [key, list] of map) {
        if (list.length <= max) continue;
        const faelle = new Map(); // gleiche Klausuren zusammenfassen
        for (const p of new Set(list.flatMap((kl) => personen.get(kl.kursId)))) {
          if (belastung(p, list) <= max) continue;
          const betroffen = list.filter((kl) => p.einheit.has(kl.kursId));
          const sig = betroffen.map((kl) => kl.id).sort().join(',');
          if (!faelle.has(sig)) faelle.set(sig, { betroffen, namen: new Set() });
          if (p.name) faelle.get(sig).namen.add(p.name);
        }
        for (const { betroffen, namen } of faelle.values()) {
          const wer = namen.size ? `gemeinsame Schüler: ${[...namen].slice(0, 3).join('; ')}${namen.size > 3 ? ` u. a. (${namen.size})` : ''}` : 'Überschneidung über Profile/Jahrgang (keine Schülerlisten)';
          add(art, betroffen.map((x) => x.id), `${label(key)}: ${betroffen.map(name).join(', ')} – ${wer} (max. ${max}).`);
        }
      }
    };
    gruppenPruefen(byDay, maxTag, 'tag', (d) => `${TAGE[wochentag(d)]} ${fmt(d)}`);
    gruppenPruefen(byWeek, maxWoche, 'woche', (w) => `Woche ab ${fmt(w)}`);
    // Lehrkraft und Raum zur selben Zeit doppelt
    for (const [d, list] of byDay) list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (!gleichzeitig(plan, a, b)) return;
      const x = doppelt(plan, a, b), wann = `${TAGE[wochentag(d)]} ${fmt(d)}: ${name(a)} und ${name(b)} gleichzeitig`;
      if (x.lehrer.length) add('lehrkraft', [a.id, b.id], `${wann} – Aufsicht doppelt: ${x.lehrer.join(', ')}.`, x.lehrerSicher);
      if (x.raum.length) add('raum', [a.id, b.id], `${wann} – Raum doppelt: ${x.raum.join(', ')}.`, x.raumSicher);
    }));
    return konflikte;
  }

  // ---------- Vorschlag ----------
  // optionen.alleNeu: true = alle nicht fixierten neu setzen; false = nur offene setzen
  function vorschlag(plan, optionen = {}) {
    klausurenAbgleichen(plan);
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const personen = personenJeKurs(plan);
    const maxTag = +plan.regeln.maxProTag || 1, maxWoche = +plan.regeln.maxProWoche || 99;
    const tageCache = new Map();
    const tage = (jg) => tageCache.get(jg) || tageCache.set(jg, schultage(plan, jg)).get(jg);
    const block = plan.regeln.fachGleicherTag !== false;

    for (const kl of plan.klausuren) {
      if (kl.fixiert) continue;
      if (optionen.alleNeu || (kl.datum && !kursMap.has(kl.kursId))) { kl.datum = null; kl.stunde = null; }
    }
    const fest = plan.klausuren.filter((k) => k.datum);
    const offen = plan.klausuren.filter((k) => !k.datum && kursMap.has(k.kursId));
    const gruppen = fachGruppen(plan);
    const blockKey = (kl) => { const g = block && gruppen.get(kl.kursId); return g ? `${g.key}|${kl.nr}` : kl.id; };
    // Einheiten: gleiche Fächer (Jahrgang + Fach + Nummer) werden zusammen eingeplant
    const units = new Map();
    for (const kl of offen) { const key = blockKey(kl); (units.get(key) || units.set(key, []).get(key)).push(kl); }
    const lehrtage = (k) => { const d = tage(k.jahrgangId); return (k.stundenplan || []).length && plan.regeln.nurUnterrichtstage ? d.filter((x) => startStunde(plan, k, x) != null).length : d.length; };
    const liste = [...units.entries()].map(([key, m]) => ({
      key, m, nr: m[0].nr, wicht: Math.max(...m.map((x) => +kursMap.get(x.kursId).wichtigkeit || 3)),
      moeg: Math.min(...m.map((x) => lehrtage(kursMap.get(x.kursId)))), name: kursMap.get(m[0].kursId).name
    }));
    // Reihenfolge: nach Nummer, große Gruppen zuerst, Wichtigkeit, wenig mögliche Tage
    liste.sort((a, b) => a.nr - b.nr || b.m.length - a.m.length || b.wicht - a.wicht || a.moeg - b.moeg || a.name.localeCompare(b.name));

    const unplatziert = [];
    for (const u of liste) {
      const k0 = kursMap.get(u.m[0].kursId);
      const days = tage(k0.jahrgangId);
      if (!days.length) { unplatziert.push(...u.m); continue; }
      const n = Math.max(1, +k0.anzahl || 1);
      const lage = lageVon(plan, u.m[0]);
      let f = (u.nr - 0.5) / n;
      if (lage === 'früh') f = (u.nr - 1) / n + 0.15 / n;
      if (lage === 'spät') f = u.nr / n - 0.15 / n;
      const ideal = f * (days.length - 1);
      // schon gesetzte Klausuren derselben Gruppe (z. B. fixiert) geben den Tag vor
      const gesetzt = u.key.includes('|') ? fest.filter((x) => blockKey(x) === u.key) : [];
      const mitPlan = u.m.filter((kl) => (kursMap.get(kl.kursId).stundenplan || []).length);
      // höchste Belastung einer Person des Kurses durch schon gesetzte Klausuren (je Tag bzw. Woche)
      const hoechste = (kursId, list) => list.length ? Math.max(0, ...personen.get(kursId).map((p) => belastung(p, list))) : 0;
      const jeWoche = new Map();
      const wochenLast = (kursId, w) => {
        const key = kursId + '|' + w;
        if (!jeWoche.has(key)) jeWoche.set(key, hoechste(kursId, fest.filter((o) => wochenStart(o.datum) === w)));
        return jeWoche.get(key);
      };
      const beginn = (kl, d, gemeinsamerStart) => imRaster(plan, (u.m.length > 1 && gemeinsamerStart) || startStunde(plan, kursMap.get(kl.kursId), d, dauerVon(plan, kl)) || 1, dauerVon(plan, kl));
      let best = null, bestCost = Infinity;
      days.forEach((d, idx) => {
        let cost = Math.abs(idx - ideal) * (lage === 'frei' ? 0.3 : 1);
        let st = null;
        const grp = u.m.length > 1 ? gruppen.get(u.m[0].kursId) : null;
        if (grp) { // gekoppelte Kurse: nur an Tagen mit gemeinsamer (paralleler) Stunde, Beginn = erste gemeinsame Stunde
          const st0 = grp.slots.filter((x) => x.tag === wochentag(d)).map((x) => x.stunde);
          if (!st0.length) return;
          st = Math.min(...st0);
        } else if (plan.regeln.nurUnterrichtstage && mitPlan.length) {
          const starts = mitPlan.map((kl) => startStunde(plan, kursMap.get(kl.kursId), d)).filter((x) => x != null);
          if (!starts.length) return;                       // niemand aus der Gruppe hat an diesem Tag Unterricht
          cost += (mitPlan.length - starts.length) * 5;     // lieber Tage, an denen alle Unterricht haben
          st = Math.min(...starts);
        }
        const amTagFest = fest.filter((o) => o.datum === d);
        for (const g of gesetzt) if (g.datum !== d) cost += 2000;
        const w = wochenStart(d);
        let belegtTag = 0;
        for (const kl of u.m) {
          const k = kursMap.get(kl.kursId);
          const ab = abstandVon(plan, k);
          for (const o of fest) {
            if (o.kursId === k.id) {
              const dd = Math.abs(diffDays(o.datum, d));
              if (dd < ab) cost += 1000 + (ab - dd) * 10;
              if ((o.nr < kl.nr && o.datum >= d) || (o.nr > kl.nr && o.datum <= d)) cost += 500;
            }
          }
          const amTag = hoechste(k.id, amTagFest), inWoche = wochenLast(k.id, w);
          belegtTag += amTagFest.length;
          const probe = { ...kl, datum: d, stunde: beginn(kl, d, st) };
          for (const o of amTagFest) if (gleichzeitig(plan, probe, o)) {
            const x = doppelt(plan, probe, o);
            cost += (x.lehrer.length ? 30 : 0) + (x.raum.length ? 30 : 0);
          }
          if (amTag + 1 > maxTag) cost += 10000;
          if (inWoche + 1 > maxWoche) cost += 3000;
          cost += inWoche * 2;
        }
        cost += belegtTag * 0.5 / u.m.length;
        if (cost < bestCost) { bestCost = cost; best = { d, st }; }
      });
      if (!best) { unplatziert.push(...u.m); continue; }
      for (const kl of u.m) {
        kl.stunde = beginn(kl, best.d, best.st); kl.datum = best.d;
        fest.push(kl);
      }
    }
    return { unplatziert: unplatziert.length };
  }

  const api = {
    neuerPlan, standardRaster, rasterFuer, uid, istPlan, fachGruppen, klausurenAbgleichen, vorschlag, pruefen, schultage, imRaster,
    slotsAusText, slotsText, dedupSlots, startStunde, gesperrt, abstandVon, dauerVon, lageVon,
    addDays, diffDays, wochentag, wochenStart, fmt, TAGE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpPlaner = api;
})(typeof window !== 'undefined' ? window : globalThis);
