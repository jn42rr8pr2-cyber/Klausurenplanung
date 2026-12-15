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

  // Teilnehmende eines Kurses (Schülernamen oder Platzhalter je Profil)
  function teilnehmer(plan, kurs) {
    const jg = byId(plan.jahrgaenge, kurs.jahrgangId);
    const reg = plan.schueler.filter((s) => s.jahrgangId === kurs.jahrgangId);
    const profile = (kurs.profile && kurs.profile.length) ? kurs.profile
      : (jg && jg.profile.length ? jg.profile.map((p) => p.id) : ['_alle']);
    const set = new Set();
    if (kurs.schueler && kurs.schueler.length) {
      kurs.schueler.forEach((n) => set.add('s:' + n.toLowerCase()));
      if (!reg.length) profile.forEach((p) => set.add(`p:${kurs.jahrgangId}:${p}`));
      return set;
    }
    const regP = reg.filter((s) => profile.includes(s.profil) || profile.includes('_alle'));
    if (regP.length) regP.forEach((s) => set.add('s:' + s.name.toLowerCase()));
    else profile.forEach((p) => set.add(`p:${kurs.jahrgangId}:${p}`));
    // Platzhalter "_alle" trifft auf jedes Profil des Jahrgangs
    return set;
  }
  function ueberschneidung(a, b) {
    for (const x of a) {
      if (b.has(x)) return true;
      if (x.startsWith('p:') && x.endsWith(':_alle')) {
        const pre = x.slice(0, -5);
        for (const y of b) if (y.startsWith(pre)) return true;
      }
    }
    for (const y of b) if (y.startsWith('p:') && y.endsWith(':_alle')) {
      const pre = y.slice(0, -5);
      for (const x of a) if (x.startsWith(pre)) return true;
    }
    return false;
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
  let gruppenCache = null;
  const fachBlock = (plan, a, b) => { const ga = gruppenCache?.get(a.id); return !!ga && ga.key === gruppenCache.get(b.id)?.key; };
  function konfliktFn(plan) {
    gruppenCache = fachGruppen(plan);
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const tn = new Map(plan.kurse.map((k) => [k.id, teilnehmer(plan, k)]));
    const cache = new Map();
    return (idA, idB) => {
      if (idA === idB) return true;
      const key = idA < idB ? idA + '|' + idB : idB + '|' + idA;
      if (cache.has(key)) return cache.get(key);
      const a = kursMap.get(idA), b = kursMap.get(idB);
      let r;
      const beideListen = !!(a.schueler?.length && b.schueler?.length);
      if (beideListen) { // beide Schülerlisten bekannt: nur echte gemeinsame Schüler zählen
        const sb = new Set(b.schueler.map((n) => n.toLowerCase()));
        r = a.schueler.some((n) => sb.has(n.toLowerCase()));
      } else if (fachBlock(plan, a, b)) r = false;
      else r = ueberschneidung(tn.get(idA), tn.get(idB));
      cache.set(key, r); return r;
    };
  }

  function startStunde(plan, kurs, iso) {
    const tag = wochentag(iso);
    const st = (kurs.stundenplan || []).filter((s) => s.tag === tag).map((s) => s.stunde);
    return st.length ? Math.min(...st) : null;
  }

  // ---------- Prüfung ----------
  function pruefen(plan) {
    const konflikte = [];
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const tn = new Map(plan.kurse.map((k) => [k.id, teilnehmer(plan, k)]));
    const placed = plan.klausuren.filter((k) => k.datum && kursMap.has(k.kursId));
    const konflikt = konfliktFn(plan);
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
        // für jede Klausur: wie viele andere am selben Tag/in derselben Woche überschneiden sich?
        const gemeldet = new Set();
        for (const kl of list) {
          const mit = list.filter((o) => o !== kl && konflikt(kl.kursId, o.kursId));
          if (mit.length + 1 > max) {
            const ids = [kl, ...mit].map((x) => x.id).sort();
            const sig = ids.join(',');
            if (gemeldet.has(sig)) continue; gemeldet.add(sig);
            const ka = kursMap.get(kl.kursId), gem = new Set();
            for (const o of mit) { const ko = kursMap.get(o.kursId);
              if (ka.schueler?.length && ko.schueler?.length) { const la = new Set(ka.schueler.map((n) => n.toLowerCase())); ko.schueler.filter((n) => la.has(n.toLowerCase())).forEach((n) => gem.add(n)); } }
            const wer = gem.size ? `gemeinsame Schüler: ${[...gem].slice(0, 3).join('; ')}${gem.size > 3 ? ` u. a. (${gem.size})` : ''}` : 'Überschneidung über Profile/Jahrgang (keine Schülerlisten)';
            add(art, ids, `${label(key)}: ${[kl, ...mit].map(name).join(', ')} – ${wer} (max. ${max}).`);
          }
        }
      }
    };
    gruppenPruefen(byDay, maxTag, 'tag', (d) => `${TAGE[wochentag(d)]} ${fmt(d)}`);
    gruppenPruefen(byWeek, maxWoche, 'woche', (w) => `Woche ab ${fmt(w)}`);
    return konflikte;
  }

  // ---------- Vorschlag ----------
  // optionen.alleNeu: true = alle nicht fixierten neu setzen; false = nur offene setzen
  function vorschlag(plan, optionen = {}) {
    klausurenAbgleichen(plan);
    const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
    const konflikt = konfliktFn(plan);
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
          let amTag = 0, inWoche = 0;
          for (const o of fest) {
            const ov = konflikt(k.id, o.kursId);
            if (o.datum === d) { belegtTag++; if (ov) amTag++; }
            if (ov && wochenStart(o.datum) === w) inWoche++;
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
        const eigen = startStunde(plan, kursMap.get(kl.kursId), best.d);
        kl.datum = best.d; kl.stunde = (u.m.length > 1 ? best.st : eigen) || eigen || 1;
        fest.push(kl);
      }
    }
    return { unplatziert: unplatziert.length };
  }

  const api = {
    neuerPlan, standardRaster, rasterFuer, uid, konfliktFn, fachGruppen, klausurenAbgleichen, vorschlag, pruefen, schultage, teilnehmer, ueberschneidung,
    slotsAusText, slotsText, dedupSlots, startStunde, gesperrt, abstandVon, dauerVon, lageVon,
    addDays, diffDays, wochentag, wochenStart, fmt, TAGE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpPlaner = api;
})(typeof window !== 'undefined' ? window : globalThis);
