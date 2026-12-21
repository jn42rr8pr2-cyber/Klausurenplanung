// Klausurenplanung – Oberfläche
const P = window.KpPlaner, C = window.KpCsv;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = (arr, id) => arr.find((x) => x.id === id);
const FARBEN = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac', '#2f6f9f', '#c05780'];
// Untis-Fachkürzel ohne Klausuren (Sport, hos, UuA)
const OHNE_KLAUSUR = ['sp', 'hos', 'uua'];
const LAGEN = [['frei', 'egal'], ['früh', 'früh im Halbjahr'], ['mitte', 'gleichmäßig'], ['spät', 'spät im Halbjahr']];

let plan = P.neuerPlan();
let ui = { tab: 'planung', jg: '' };

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4000);
}
const call = async (...a) => { try { return await window.api.call(...a); } catch (e) { toast('Fehler: ' + e.message); return null; } };

// ---------- Rückgängig / Wiederholen ----------
// Jede Änderung läuft über changed(): dort wird der vorherige Stand (als JSON) gemerkt.
const MAX_SCHRITTE = 50;
let stand = null, zurueck = [], vor = [];
function schrittMerken() {
  const neu = JSON.stringify(plan);
  if (stand !== null && neu !== stand) { zurueck.push(stand); if (zurueck.length > MAX_SCHRITTE) zurueck.shift(); vor = []; }
  stand = neu; verlaufKnoepfe();
}
function verlaufKnoepfe() { $('btnUndo').disabled = !zurueck.length; $('btnRedo').disabled = !vor.length; }
function verlaufLeeren() { stand = JSON.stringify(plan); zurueck = []; vor = []; verlaufKnoepfe(); }
function schritt(von, nach) {
  if (!von.length || $('dlg').open) return;
  nach.push(JSON.stringify(plan));
  stand = von.pop(); plan = JSON.parse(stand);
  verlaufKnoepfe(); autoSpeichern(); render();
}
$('btnUndo').onclick = () => schritt(zurueck, vor);
$('btnRedo').onclick = () => schritt(vor, zurueck);
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (e.target.closest?.('textarea, input:not([type=checkbox]):not([type=color])')) return; // im Textfeld gilt dessen eigenes Rückgängig
  const t = e.key.toLowerCase();
  if (t === 'z' || t === 'y') { e.preventDefault(); if (t === 'y' || e.shiftKey) schritt(vor, zurueck); else schritt(zurueck, vor); }
});

let saveTimer, autoAus = false, entsperrbar = false;
function autoSpeichern() {
  if (!autoAus) { clearTimeout(saveTimer); saveTimer = setTimeout(() => call('auto-save', plan), 400); }
}
function changed(rerender = true) {
  P.klausurenAbgleichen(plan);
  schrittMerken();
  autoSpeichern();
  if (rerender) { clearTimeout(changed.r); changed.r = setTimeout(render, 0); }
}

// ---------- Hilfen ----------
const jgName = (id) => byId(plan.jahrgaenge, id)?.name || '?';
const fach = (id) => byId(plan.faecher, id);
const farbe = (kurs) => fach(kurs.fachId)?.farbe || '#8a94a6';
const jgOptions = (sel, mitAlle) => (mitAlle ? `<option value="">Alle Jahrgänge</option>` : '') +
  plan.jahrgaenge.map((j) => `<option value="${j.id}" ${j.id === sel ? 'selected' : ''}>Jahrgang ${esc(j.name)}</option>`).join('');
const profilNamen = (kurs) => {
  const jg = byId(plan.jahrgaenge, kurs.jahrgangId);
  if (!kurs.profile?.length) return 'alle';
  return kurs.profile.map((p) => byId(jg?.profile || [], p)?.name || '?').join(', ');
};
const stdText = (kl, mitZeit) => {
  const s = kl.stunde || 1, d = P.dauerVon(plan, kl);
  let t = `${s}.–${s + d - 1}. Std.`;
  if (mitZeit && kl.datum) {
    const r = P.rasterFuer(plan.raster, P.wochentag(kl.datum));
    const a = r.find((x) => x.nr === s), b = r.find((x) => x.nr === s + d - 1);
    if (a) t += ` (${a.beginn}–${(b || r[r.length - 1]).ende})`;
  }
  return t;
};

// ---------- Tabs ----------
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tab; render(); }));

function render() {
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === ui.tab));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== 'tab-' + ui.tab));
  $('hjName').textContent = plan.halbjahr.name || (plan.halbjahr.von ? `${P.fmt(plan.halbjahr.von)} – ${P.fmt(plan.halbjahr.bis)}` : 'Halbjahr noch nicht festgelegt');
  if (ui.jg && !byId(plan.jahrgaenge, ui.jg)) ui.jg = '';
  ({ planung: renderPlanung, kurse: renderKurse, stamm: renderStamm, sperren: renderSperren, stundenplan: renderStundenplan, regeln: renderRegeln, io: renderIo })[ui.tab]();
}

// ================= PLANUNG =================
function renderPlanung() {
  $('plJg').innerHTML = jgOptions(ui.jg, true);
  const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
  const sichtbar = (kl) => { const k = kursMap.get(kl.kursId); return k && (!ui.jg || k.jahrgangId === ui.jg); };
  const konf = P.pruefen(plan).filter((k) => k.ids.some((id) => sichtbar(byId(plan.klausuren, id))));
  const schwerIds = new Set(konf.filter((k) => k.schwer).flatMap((k) => k.ids));
  const warnIds = new Set(konf.filter((k) => !k.schwer && k.art !== 'offen').flatMap((k) => k.ids));

  const chip = (kl) => {
    const k = kursMap.get(kl.kursId);
    const cls = schwerIds.has(kl.id) ? 'bad' : warnIds.has(kl.id) ? 'warn' : '';
    return `<div class="chip ${cls}" draggable="true" data-id="${kl.id}" style="--c:${farbe(k)}" title="${esc(k.name)} · ${kl.nr}. Klausur · ${P.dauerVon(plan, kl)} Std. · Jg. ${esc(jgName(k.jahrgangId))}">
      <b>${esc(k.name)}</b> <span>${kl.nr}.</span>${kl.fixiert ? ' 🔒' : ''}<small>${kl.datum ? stdText(kl, true) : P.dauerVon(plan, kl) + ' Std.'}${ui.jg ? '' : ' · ' + esc(jgName(k.jahrgangId))}</small></div>`;
  };

  const { von, bis } = plan.halbjahr;
  if (!von || !bis || von > bis) {
    $('kalender').innerHTML = `<div class="hinweisbox">Bitte zuerst unter <b>Halbjahr &amp; Regeln</b> den ersten und letzten Klausurtag eintragen.</div>`;
  } else {
    const byDay = new Map();
    for (const kl of plan.klausuren) if (kl.datum && sichtbar(kl)) (byDay.get(kl.datum) || byDay.set(kl.datum, []).get(kl.datum)).push(kl);
    let h = `<table class="kal"><tr><th class="kw">Woche</th>${[1, 2, 3, 4, 5].map((t) => `<th>${P.TAGE[t]}</th>`).join('')}</tr>`;
    const heute = new Date().toISOString().slice(0, 10);
    for (let w = P.wochenStart(von); w <= bis; w = P.addDays(w, 7)) {
      h += `<tr><td class="kw">${P.fmt(w).slice(0, 6)}</td>`;
      for (let t = 0; t < 5; t++) {
        const d = P.addDays(w, t);
        const aus = d < von || d > bis;
        const sp = P.gesperrt(plan, d, ui.jg || '__');
        const spAlle = plan.sperren.find((s) => s.von <= d && d <= (s.bis || s.von));
        const list = (byDay.get(d) || []).sort((a, b) => (a.stunde || 0) - (b.stunde || 0));
        const label = sp ? sp.grund : (!ui.jg && spAlle ? spAlle.grund + ' (teilw.)' : '');
        h += `<td class="tag droptarget ${aus ? 'aus' : ''} ${sp ? 'gesperrt' : ''} ${d === heute ? 'heute' : ''}" data-datum="${d}">
          <div class="dnum">${d.slice(8)}.${d.slice(5, 7)}.${label ? ` <span class="sp">${esc(label)}</span>` : ''}</div>${list.map(chip).join('')}</td>`;
      }
      h += '</tr>';
    }
    $('kalender').innerHTML = h + '</table>';
  }
  const offen = plan.klausuren.filter((kl) => !kl.datum && sichtbar(kl));
  $('offen').innerHTML = offen.length ? offen.map(chip).join('') : '<p class="muted small">Alle Klausuren haben einen Termin.</p>';
  $('offenAnz').textContent = `(${offen.length})`;
  const zeigen = konf.filter((k) => k.art !== 'offen');
  $('konfAnz').textContent = `(${zeigen.length})`;
  $('konflikte').innerHTML = zeigen.length ? zeigen.map((k) =>
    `<div class="konflikt ${k.schwer ? '' : 'hinweis'}" data-ids="${k.ids.join(',')}">${esc(k.text)}</div>`).join('')
    : '<div class="ok-box">Keine Konflikte.</div>';
}

$('plJg').onchange = (e) => { ui.jg = e.target.value; render(); };
function vorschlag(alleNeu) {
  if (!plan.halbjahr.von || !plan.halbjahr.bis) { toast('Bitte zuerst das Halbjahr festlegen.'); return; }
  if (!plan.kurse.length) { toast('Noch keine Kurse angelegt.'); return; }
  // nur den gewählten Jahrgang neu verteilen: andere vorübergehend fixieren
  const temp = [];
  if (ui.jg) for (const kl of plan.klausuren) {
    const k = byId(plan.kurse, kl.kursId);
    if (k && k.jahrgangId !== ui.jg && !kl.fixiert) { kl.fixiert = true; temp.push(kl); }
  }
  const r = P.vorschlag(plan, { alleNeu });
  temp.forEach((kl) => (kl.fixiert = false));
  changed();
  const n = P.pruefen(plan).filter((k) => k.schwer).length;
  toast(`Vorschlag erstellt. ${r.unplatziert ? r.unplatziert + ' Klausur(en) ohne möglichen Tag. ' : ''}${n ? n + ' Konflikt(e) bitte prüfen.' : 'Keine Konflikte.'} Rückgängig mit Strg+Z.`);
}
$('btnVorschlagOffen').onclick = () => vorschlag(false);
$('btnVorschlagNeu').onclick = () => vorschlag(true);
$('btnGpu017').onclick = async () => {
  const jgSel = $('ioJg').value;
  const r = window.KpUntisExport.gpu017(plan, jgSel);
  if (!r.anzahl) { toast('Keine Klausuren mit Termin' + (jgSel ? ' in diesem Jahrgang.' : '.')); return; }
  const ohneUnr = plan.kurse.filter((k) => (!jgSel || k.jahrgangId === jgSel) && !(k.untisUnr || []).length &&
    plan.klausuren.some((x) => x.kursId === k.id && x.datum)).length;
  const f = await call('export-text', r.text, 'GPU017.TXT');
  if (f) toast(`${r.anzahl} Klausuren exportiert: ${f}` + (ohneUnr ? ` · Hinweis: ${ohneUnr} Kurse ohne Untis-Unterrichtsnummer (GPU001.TXT importieren).` : ''));
};
$('btnAllClear').onclick = () => {
  const n = plan.kurse.length, kl = plan.klausuren.filter((x) => x.datum).length;
  const f = $('dlgForm');
  f.innerHTML = `<h2>⚠ Alles löschen?</h2>
    <p>Die gesamte Planung wird gelöscht: <b>${n} Kurse</b>, <b>${kl} geplante Klausuren</b>, alle Jahrgänge, Profile, Fächer, Sperrtermine, Einstellungen und die automatischen Sicherungsstände.</p>
    <p class="warnbox">Nicht gesicherte Daten sind danach <b>unwiderruflich verloren</b>. Sichere die Planung vorher mit „Erst sichern …“.</p>
    <div class="dlgbtn"><button value="cancel">Abbrechen</button><button value="sichern">Erst sichern …</button><button value="loeschen" class="danger">Ohne Sichern löschen</button></div>`;
  $('dlg').returnValue = '';
  $('dlg').onclose = async () => {
    const v = $('dlg').returnValue;
    if (v === 'sichern') {
      const file = await call('plan-save', plan, (plan.halbjahr.name || 'Klausurenplanung').replace(/[\\/:*?"<>|]/g, '-'));
      if (!file) { toast('Nicht gesichert – nichts gelöscht.'); return; }
      if (await allesLoeschen()) toast('Gesichert unter ' + file + ' und alles gelöscht.');
    } else if (v === 'loeschen') { if (await allesLoeschen()) toast('Planung komplett gelöscht.'); }
  };
  $('dlg').showModal();
};
async function allesLoeschen() {
  clearTimeout(saveTimer);
  const aktiv = await call('auto-loeschen');
  if (aktiv === null) return false; // Fehler wurde schon gemeldet
  if (aktiv) autoAn();
  plan = P.neuerPlan(); plan.faecherV = 1; ui.jg = ''; ui.tab = 'regeln';
  verlaufLeeren(); changed();       // gelöschte Daten nicht über „Rückgängig“ zurückholen
  return true;
}
$('btnPdf2').onclick = () => $('btnPdf').click();
$('btnSpeichern2').onclick = () => $('btnSpeichern').click();
$('btnLoesen').onclick = () => {
  plan.klausuren.forEach((kl) => { const k = byId(plan.kurse, kl.kursId); if (k && (!ui.jg || k.jahrgangId === ui.jg)) kl.fixiert = false; });
  changed();
};

// Drag & Drop im Kalender
document.addEventListener('dragstart', (e) => {
  const c = e.target.closest?.('.chip'); if (!c) return;
  e.dataTransfer.setData('text/plain', c.dataset.id); e.dataTransfer.effectAllowed = 'move';
});
document.addEventListener('dragover', (e) => {
  const t = e.target.closest?.('.droptarget'); if (!t) return;
  e.preventDefault(); document.querySelectorAll('.over').forEach((x) => x !== t && x.classList.remove('over')); t.classList.add('over');
});
document.addEventListener('drop', (e) => {
  const t = e.target.closest?.('.droptarget'); if (!t) return;
  e.preventDefault(); t.classList.remove('over');
  const kl = byId(plan.klausuren, e.dataTransfer.getData('text/plain')); if (!kl) return;
  const gruppe = e.altKey ? [kl] : fachGruppe(kl);
  const ziel = t.dataset.datum || null, start = gruppe.length > 1 && ziel ? gruppenStart(kl, ziel) : null;
  gruppe.forEach((x) => setzeTermin(x, ziel, start));
  changed();
  if (gruppe.length > 1) toast(`${gruppe.length} Klausuren der Fachgruppe verschoben (Alt gedrückt halten = nur diese eine).`);
});
// Klausuren gleicher Nummer im selben Fach und Jahrgang (vom Vorschlag gemeinsam gelegt)
function fachGruppe(kl) {
  const gr = P.fachGruppen(plan); const g = gr.get(kl.kursId);
  if (!g) return [kl];
  return plan.klausuren.filter((x) => x.nr === kl.nr && gr.get(x.kursId)?.key === g.key && x.datum === kl.datum);
}
// Erste gemeinsame Stunde der gekoppelten Kurse an diesem Tag
function gruppenStart(kl, datum) {
  const st = P.fachGruppen(plan).get(kl.kursId)?.slots.filter((x) => x.tag === P.wochentag(datum)).map((x) => x.stunde) || [];
  return st.length ? Math.min(...st) : null;
}
function setzeTermin(kl, datum, start) {
  const k = byId(plan.kurse, kl.kursId), d = P.dauerVon(plan, kl);
  kl.datum = datum;
  kl.stunde = datum ? P.imRaster(plan, start || P.startStunde(plan, k, datum, d) || kl.stunde || 1, d) : null;
  kl.fixiert = !!datum;
}
$('kalender').addEventListener('click', klickChip);
$('offen').addEventListener('click', klickChip);
$('konflikte').addEventListener('click', (e) => {
  const d = e.target.closest('.konflikt'); if (!d) return;
  const ids = d.dataset.ids.split(',');
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('hl', ids.includes(c.dataset.id)));
  document.querySelector('.chip.hl')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});
function klickChip(e) {
  const c = e.target.closest('.chip'); if (c) klausurDialog(byId(plan.klausuren, c.dataset.id));
}

// ---------- Dialoge ----------
function dialog(html, onOk, okText = 'Übernehmen') {
  const f = $('dlgForm');
  f.innerHTML = html + `<div class="dlgbtn"><button type="button" data-a="abbrechen">Abbrechen</button><button value="ok" class="primary">${okText}</button></div>`;
  // kein Submit-Knopf: Enter löst den ersten Submit-Knopf aus, und das soll „Übernehmen“ sein
  f.querySelector('[data-a=abbrechen]').onclick = () => $('dlg').close('cancel');
  $('dlg').returnValue = '';
  $('dlg').onclose = () => { if ($('dlg').returnValue === 'ok') onOk(f); };
  $('dlg').showModal();
}

function klausurDialog(kl) {
  const k = byId(plan.kurse, kl.kursId);
  const stdOpt = P.rasterFuer(plan.raster, kl.datum ? P.wochentag(kl.datum) : 1).map((r) => `<option value="${r.nr}" ${r.nr === (kl.stunde || P.startStunde(plan, k, kl.datum || '2000-01-03', P.dauerVon(plan, kl)) || 1) ? 'selected' : ''}>${r.nr}. Stunde (${r.beginn})</option>`).join('');
  dialog(`<h2>${esc(k.name)} – ${kl.nr}. Klausur</h2>
    <p class="muted small">Jahrgang ${esc(jgName(k.jahrgangId))} · Unterricht: ${esc(P.slotsText(k.stundenplan) || 'nicht hinterlegt')}</p>
    <label>Datum <input type="date" name="datum" value="${kl.datum || ''}"></label>
    <label>Beginn <select name="stunde">${stdOpt}</select></label>
    <label>Dauer (Schulstunden) <select name="dauer">${[2, 3, 4, 5, 6].map((d) => `<option ${d === P.dauerVon(plan, kl) ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
    <label>Lage <select name="lage"><option value="">wie Kurs (${esc(P.lageVon(plan, { kursId: k.id }))})</option>${LAGEN.map(([v, t]) => `<option value="${v}" ${kl.lage === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Aufsicht <input name="aufsicht" value="${esc(kl.aufsicht || '')}" placeholder="${esc(k.lehrer || 'Kürzel')}"></label>
    <label>Raum <input name="raum" value="${esc(kl.raum || '')}" placeholder="${esc(k.raum || 'Raum')}"></label>
    <label>Hinweis (für Untis) <input name="text" value="${esc(kl.text || '')}" placeholder="z. B. Hilfsmittel: GTR"></label>
    <label class="check"><input type="checkbox" name="fixiert" ${kl.fixiert ? 'checked' : ''}> fixiert (bleibt bei „Neu verteilen“)</label>`,
  (f) => {
    const d = f.datum.value || null;
    kl.dauer = +f.dauer.value === (k.dauer || 2) ? null : +f.dauer.value;
    kl.lage = f.lage.value;
    kl.aufsicht = f.aufsicht.value.trim(); kl.raum = f.raum.value.trim(); kl.text = f.text.value.trim();
    kl.datum = d; kl.stunde = d ? +f.stunde.value : null;
    kl.fixiert = f.fixiert.checked && !!d;
    changed();
  });
}

// ================= KURSE =================
function renderKurse() {
  if (!ui.jg && plan.jahrgaenge.length) ui.jg = plan.jahrgaenge[0].id;
  $('kuJg').innerHTML = jgOptions(ui.jg, false);
  if (!plan.jahrgaenge.length) { $('kursTab').innerHTML = '<tr><td>Bitte zuerst unter „Jahrgänge, Profile &amp; Fächer“ einen Jahrgang anlegen.</td></tr>'; return; }
  const kurse = plan.kurse.filter((k) => k.jahrgangId === ui.jg).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const fOpt = (sel) => `<option value="">–</option>` + plan.faecher.map((f) => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
  $('kursTab').innerHTML = `<tr><th>Kurs</th><th>Fach</th><th>Lehrkraft</th><th>Profile</th><th>Unterricht (z. B. Mo 1-2, Do 3)</th><th>Klausuren</th><th>Dauer (Std.)</th><th>Lage im Halbjahr</th><th title="höher = wird zuerst eingeplant">Priorität</th><th title="leer = Fach/Standard">Abstand (Tage)</th><th>Schüler</th><th></th></tr>` +
    (kurse.length ? kurse.map((k) => `<tr data-id="${k.id}">
      <td><input data-f="name" value="${esc(k.name)}"></td>
      <td><select data-f="fachId">${fOpt(k.fachId)}</select></td>
      <td><input data-f="lehrer" value="${esc(k.lehrer || '')}" class="kurz"></td>
      <td><button type="button" data-a="profile" class="link">${esc(profilNamen(k))}</button></td>
      <td><input data-f="stundenplan" value="${esc(P.slotsText(k.stundenplan))}"></td>
      <td><input data-f="anzahl" type="number" min="0" max="8" value="${k.anzahl}"></td>
      <td><select data-f="dauer">${[2, 3, 4, 5, 6].map((d) => `<option ${d === +k.dauer ? 'selected' : ''}>${d}</option>`).join('')}</select></td>
      <td><select data-f="lage">${LAGEN.map(([v, t]) => `<option value="${v}" ${k.lage === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
      <td><select data-f="wichtigkeit">${[1, 2, 3, 4, 5].map((d) => `<option ${d === +(k.wichtigkeit || 3) ? 'selected' : ''}>${d}</option>`).join('')}</select></td>
      <td><input data-f="abstand" type="number" min="0" value="${k.abstand ?? ''}" placeholder="${P.abstandVon(plan, { ...k, abstand: null })}"></td>
      <td><button type="button" data-a="schueler" class="link">${k.schueler?.length || 0}</button></td>
      <td><button type="button" data-a="del" title="Kurs löschen">✕</button></td></tr>`).join('')
      : '<tr><td colspan="12" class="muted">Noch keine Kurse in diesem Jahrgang.</td></tr>');
}
$('kuJg').onchange = (e) => { ui.jg = e.target.value; render(); };
$('btnKursNeu').onclick = () => {
  if (!plan.jahrgaenge.length) { toast('Bitte zuerst einen Jahrgang anlegen.'); return; }
  plan.kurse.push(neuerKurs('Neuer Kurs', ui.jg));
  changed();
};
function neuerKurs(name, jgId, fachId = '') {
  return { id: P.uid('k'), name, jahrgangId: jgId, fachId, lehrer: '', profile: [], schueler: [], stundenplan: [], anzahl: 2, dauer: 2, lage: 'frei', wichtigkeit: 3, abstand: null };
}
$('kursTab').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-id]'); const f = e.target.dataset.f; if (!tr || !f) return;
  const k = byId(plan.kurse, tr.dataset.id); const v = e.target.value;
  if (f === 'stundenplan') k.stundenplan = P.slotsAusText(v);
  else if (f === 'abstand') k.abstand = v === '' ? null : +v;
  else if (['anzahl', 'dauer', 'wichtigkeit'].includes(f)) { k[f] = +v; if (f === 'anzahl') k.anzahlVonHand = true; }
  else k[f] = v;
  changed(f === 'stundenplan' || f === 'fachId');
});
$('kursTab').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const k = byId(plan.kurse, b.closest('tr').dataset.id);
  if (b.dataset.a === 'del') {
    if (!confirm(`Kurs „${k.name}“ mit seinen Klausuren löschen?`)) return;
    plan.kurse = plan.kurse.filter((x) => x !== k); changed();
  }
  if (b.dataset.a === 'schueler') dialog(`<h2>Schüler in ${esc(k.name)}</h2><p class="muted small">Ein Name pro Zeile (z. B. „Nachname, Vorname“).</p>
    <textarea name="liste" rows="18">${esc((k.schueler || []).join('\n'))}</textarea>`,
  (f) => { k.schueler = [...new Set(f.liste.value.split('\n').map((s) => s.trim()).filter(Boolean))]; changed(); });
  if (b.dataset.a === 'profile') {
    const jg = byId(plan.jahrgaenge, k.jahrgangId);
    if (!jg.profile.length) { toast('Für diesen Jahrgang sind keine Profile angelegt.'); return; }
    dialog(`<h2>Profile für ${esc(k.name)}</h2><p class="muted small">Welche Profile schreiben in diesem Kurs? Keine Auswahl = ganzer Jahrgang. (Wird nur benutzt, solange keine Schülerliste hinterlegt ist.)</p>
      ${jg.profile.map((p) => `<label class="check"><input type="checkbox" name="p" value="${p.id}" ${k.profile.includes(p.id) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('')}`,
    (f) => { k.profile = [...f.querySelectorAll('input[name=p]:checked')].map((x) => x.value); changed(); });
  }
});

$('btnUntisImport').onclick = async () => {
  const f = await call('open-file', 'WebUntis-Unterrichte (CSV) öffnen', ['csv', 'txt'], 'CSV'); if (!f) return;
  const { unterrichte, warnings } = C.parseUntisUnterricht(f.bytes);
  if (!unterrichte.length) {
    if (C.parseGpu001(f.bytes).length) { gpuImport(f.bytes); return; } // versehentlich GPU001 gewählt
    toast(warnings[0] || 'Keine Unterrichte gefunden.'); return;
  }
  const jgs = [...new Set(unterrichte.map((u) => u.jahrgang || '?'))].sort((a, b) => (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99));
  const oberstufe = jgs.filter((j) => +j >= 11);
  dialog(`<h2>WebUntis-Unterrichte importieren</h2><p class="muted small">${unterrichte.length} Kurse gefunden. Welche Jahrgänge übernehmen?</p>
    ${jgs.map((j) => `<label class="check"><input type="checkbox" name="j" value="${esc(j)}" ${(oberstufe.length ? oberstufe.includes(j) : true) ? 'checked' : ''}> Jahrgang ${esc(j)} (${unterrichte.filter((u) => (u.jahrgang || '?') === j).length} Kurse)</label>`).join('')}
    <p class="muted small">Klassen wie „11 BI“ werden als Profil „BI“ des Jahrgangs angelegt. Vorhandene Kurse gleichen Namens werden aktualisiert.</p>`,
  (form) => {
    const wahl = [...form.querySelectorAll('input[name=j]:checked')].map((x) => x.value);
    let kNeu = 0, kAkt = 0, fNeu = 0;
    for (const u of unterrichte.filter((x) => wahl.includes(x.jahrgang || '?'))) {
      const jgN = u.jahrgang || '?';
      let jg = plan.jahrgaenge.find((j) => j.name === jgN);
      if (!jg) { jg = { id: P.uid('j'), name: jgN, profile: [] }; plan.jahrgaenge.push(jg); }
      const pids = u.profile.map((pn) => {
        let p = jg.profile.find((x) => x.name.toLowerCase() === pn.toLowerCase());
        if (!p) { p = { id: P.uid('p'), name: pn }; jg.profile.push(p); }
        return p.id;
      });
      let fa = plan.faecher.find((x) => (x.kuerzel || '').toLowerCase() === u.fach.toLowerCase() || x.name.toLowerCase() === u.fach.toLowerCase());
      if (!fa) { fa = { id: P.uid('f'), name: u.fach, kuerzel: u.fach, farbe: FARBEN[plan.faecher.length % FARBEN.length], abstand: null }; plan.faecher.push(fa); fNeu++; }
      let k = plan.kurse.find((x) => x.jahrgangId === jg.id && x.name.toLowerCase() === u.name.toLowerCase());
      if (!k) { k = neuerKurs(u.name, jg.id); plan.kurse.push(k); kNeu++; } else kAkt++;
      k.fachId = fa.id; k.lehrer = u.lehrer.join(', '); k.profile = pids; k.wochenstunden = u.stunden;
    }
    plan.jahrgaenge.sort((a, b) => (parseInt(a.name, 10) || 99) - (parseInt(b.name, 10) || 99));
    ui.jg = plan.jahrgaenge.find((j) => j.name === wahl[0])?.id || ui.jg;
    changed();
    toast(`${kNeu} Kurse neu, ${kAkt} aktualisiert${fNeu ? `, ${fNeu} Fächer neu (Namen/Farben im Reiter „Fächer“ anpassbar)` : ''}.`);
  }, 'Importieren');
};
function fachRaten(text) {
  const woerter = String(text).replace(/\([^)]*\)/g, ' ').split(/[\s_\-]+/).map((w) => w.replace(/\d+/g, '').toLowerCase()).filter((w) => w.length > 1 || /^[a-zäöü]$/.test(w));
  for (const w of woerter) {
    const f = plan.faecher.find((x) => x.name.toLowerCase() === w || (x.kuerzel || '').toLowerCase() === w);
    if (f) return f;
  }
  for (const w of woerter) {
    const f = plan.faecher.find((x) => x.name.toLowerCase().startsWith(w) && w.length >= 2);
    if (f) return f;
  }
  return null;
}
function kursFinden(name, jgName) {
  const exakt = plan.kurse.filter((k) => k.name === name || k.untisName === name || k.untisName === String(name).replace(/\s*\((\S+)\)$/, ':$1'));
  if (exakt.length) return exakt.find((k) => !jgName || jgName === byId(plan.jahrgaenge, k.jahrgangId)?.name) || exakt[0];
  for (const genau of [true, false]) {
    const key = C.kursSchluessel(name, genau);
    const treffer = plan.kurse.filter((k) => C.kursSchluessel(k.name, genau) === key);
    const t = treffer.find((k) => !jgName || jgName === byId(plan.jahrgaenge, k.jahrgangId)?.name) || treffer[0];
    if (t) return t;
  }
  return null;
}
$('btnExcelImport').onclick = async () => {
  const f = await call('excel-open'); if (!f) return;
  const listen = C.kurseAusBlaettern(f.blaetter);
  if (!listen.length) { toast('Keine Tabellenblätter gefunden.'); return; }
  listen.forEach((l) => (l.ziel = kursFinden(l.kurs, l.jahrgang)));
  dialog(`<h2>Excel-Kurslisten importieren</h2><p class="muted small">${esc(f.name)} · ${listen.length} Tabellenblätter. Die Schülerlisten der gewählten Kurse werden ersetzt.</p>
    <table class="dlgtab"><tr><th></th><th>Blatt</th><th>Schüler</th><th>wird zu</th></tr>${listen.map((l, i) => `<tr>
      <td><input type="checkbox" name="b" value="${i}" ${l.namen.length ? 'checked' : ''}></td><td>${esc(l.kurs)}</td><td>${l.namen.length}</td>
      <td>${l.ziel ? `${esc(l.ziel.name)} <span class="muted">(Jg. ${esc(jgName(l.ziel.jahrgangId))})</span>` : `<i>neuer Kurs</i>${l.jahrgang ? ` <span class="muted">(Jg. ${esc(l.jahrgang)})</span>` : ' <span class="muted">(Jahrgang unbekannt)</span>'}`}</td></tr>`).join('')}</table>`,
  (form) => {
    const wahl = [...form.querySelectorAll('input[name=b]:checked')].map((x) => listen[+x.value]);
    let neu = 0, akt = 0, ohneJg = 0; const alle = new Set();
    for (const l of wahl) {
      let k = l.ziel;
      if (!k) {
        if (!l.jahrgang) { ohneJg++; continue; }
        let jg = plan.jahrgaenge.find((j) => j.name === l.jahrgang);
        if (!jg) { jg = { id: P.uid('j'), name: l.jahrgang, profile: [] }; plan.jahrgaenge.push(jg); }
        k = neuerKurs(l.kurs, jg.id, fachRaten(l.kurs)?.id || ''); plan.kurse.push(k); neu++;
      } else akt++;
      k.schueler = [...l.namen];
      l.namen.forEach((n) => alle.add(n));
    }
    plan.jahrgaenge.sort((a, b) => (parseInt(a.name, 10) || 99) - (parseInt(b.name, 10) || 99));
    changed();
    toast(`${akt + neu} Kurse mit ${alle.size} Schüler/innen eingelesen (${neu} Kurse neu).${ohneJg ? ` ${ohneJg} Blätter ohne Jahrgang übersprungen.` : ''}`);
  }, 'Importieren');
};

// ================= STAMMDATEN =================
function renderStamm() {
  $('jgListe').innerHTML = plan.jahrgaenge.length ? plan.jahrgaenge.map((j) => `<div class="jg" data-id="${j.id}">
    <div class="row"><b>Jahrgang</b> <input data-f="jgname" value="${esc(j.name)}" class="kurz">
      <span class="muted small">${plan.kurse.filter((k) => k.jahrgangId === j.id).length} Kurse</span><span class="spacer"></span><button type="button" data-a="jgdel">✕</button></div>
    <div class="profile">${j.profile.map((p) => `<span class="tagchip">${esc(p.name)} <button type="button" data-a="pdel" data-p="${p.id}">✕</button></span>`).join('') || '<span class="muted small">keine Profile</span>'}
      <input data-f="pneu" placeholder="+ Profil (Enter)" class="kurz"></div></div>`).join('')
    : '<p class="muted">Noch keine Jahrgänge.</p>';
  $('fachTab').innerHTML = `<tr><th>Fach</th><th>Kürzel</th><th>Farbe</th><th>Abstand (Tage)</th><th>keine Klausuren</th><th></th></tr>` +
    plan.faecher.map((f) => `<tr data-id="${f.id}"><td><input data-f="name" value="${esc(f.name)}"></td>
      <td><input data-f="kuerzel" value="${esc(f.kuerzel || '')}" class="kurz"></td>
      <td><input data-f="farbe" type="color" value="${f.farbe || '#8a94a6'}"></td>
      <td><input data-f="abstand" type="number" min="0" value="${f.abstand ?? ''}" placeholder="${plan.regeln.abstandStandard}"></td>
      <td><input data-f="ohneKlausur" type="checkbox" ${f.ohneKlausur ? 'checked' : ''}></td>
      <td><button type="button" data-a="fdel">✕</button></td></tr>`).join('');
}
$('btnJgNeu').onclick = () => {
  const n = $('jgNeuName').value.trim(); if (!n) return;
  plan.jahrgaenge.push({ id: P.uid('j'), name: n, profile: [] }); $('jgNeuName').value = ''; changed();
};
$('jgNeuName').onkeydown = (e) => { if (e.key === 'Enter') $('btnJgNeu').click(); };
$('jgListe').addEventListener('change', (e) => {
  const j = byId(plan.jahrgaenge, e.target.closest('.jg').dataset.id);
  if (e.target.dataset.f === 'jgname') { j.name = e.target.value.trim(); changed(false); }
});
$('jgListe').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.dataset.f !== 'pneu') return;
  const j = byId(plan.jahrgaenge, e.target.closest('.jg').dataset.id); const n = e.target.value.trim();
  if (n) { j.profile.push({ id: P.uid('p'), name: n }); changed(); }
});
$('jgListe').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const j = byId(plan.jahrgaenge, b.closest('.jg').dataset.id);
  if (b.dataset.a === 'pdel') {
    j.profile = j.profile.filter((p) => p.id !== b.dataset.p);
    plan.kurse.forEach((k) => (k.profile = k.profile.filter((p) => p !== b.dataset.p)));
    changed();
  }
  if (b.dataset.a === 'jgdel') {
    const n = plan.kurse.filter((k) => k.jahrgangId === j.id).length;
    if (!confirm(`Jahrgang ${j.name}${n ? ` mit ${n} Kursen` : ''} löschen?`)) return;
    plan.jahrgaenge = plan.jahrgaenge.filter((x) => x !== j);
    plan.kurse = plan.kurse.filter((k) => k.jahrgangId !== j.id);
    plan.schueler = plan.schueler.filter((s) => s.jahrgangId !== j.id);
    changed();
  }
});
$('btnFachNeu').onclick = () => { plan.faecher.push({ id: P.uid('f'), name: 'Neues Fach', kuerzel: '', farbe: FARBEN[plan.faecher.length % FARBEN.length], abstand: null }); changed(); };
$('btnFachStd').onclick = () => {
  const std = [['Deutsch', 'De'], ['Mathematik', 'Ma'], ['Englisch', 'En'], ['Französisch', 'Fr'], ['Latein', 'La'], ['Spanisch', 'Spa'], ['Dänisch', 'Dä'],
    ['Physik', 'Ph'], ['Chemie', 'Ch'], ['Biologie', 'Bi'], ['Informatik', 'If'], ['Geschichte', 'Ge'], ['Geographie', 'Geo'], ['Wirtschaft/Politik', 'WiPo'],
    ['Philosophie', 'Phil'], ['Religion', 'Re'], ['Kunst', 'Ku'], ['Musik', 'Mu'], ['Sport', 'Sp']];
  let n = 0;
  for (const [name, kuerzel] of std) if (!plan.faecher.some((f) => f.name === name)) {
    plan.faecher.push({ id: P.uid('f'), name, kuerzel, farbe: FARBEN[plan.faecher.length % FARBEN.length], abstand: null, ohneKlausur: OHNE_KLAUSUR.includes(kuerzel.toLowerCase()) }); n++;
  }
  changed(); toast(`${n} Fächer eingefügt.`);
};
$('fachTab').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-id]'); const f = e.target.dataset.f; if (!tr || !f) return;
  const fa = byId(plan.faecher, tr.dataset.id);
  if (f === 'ohneKlausur') {
    fa.ohneKlausur = e.target.checked;
    plan.kurse.forEach((k) => { if (k.fachId === fa.id) { k.anzahl = fa.ohneKlausur ? 0 : (k.anzahl || 2); k.anzahlVonHand = false; } });
    changed(); toast(fa.ohneKlausur ? `${fa.name}: Kurse bekommen keine Klausuren mehr.` : `${fa.name}: Kurse bekommen wieder Klausuren.`); return;
  }
  fa[f] = f === 'abstand' ? (e.target.value === '' ? null : +e.target.value) : e.target.value;
  changed(false);
});
$('fachTab').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a=fdel]'); if (!b) return;
  const id = b.closest('tr').dataset.id;
  plan.faecher = plan.faecher.filter((f) => f.id !== id);
  plan.kurse.forEach((k) => { if (k.fachId === id) k.fachId = ''; });
  changed();
});

// ================= SPERRTERMINE =================
function renderSperren() {
  const list = [...plan.sperren].sort((a, b) => a.von.localeCompare(b.von));
  $('sperrTab').innerHTML = `<tr><th>von</th><th>bis</th><th>Bezeichnung</th><th>gilt für</th><th></th></tr>` +
    (list.length ? list.map((s) => `<tr data-id="${s.id}"><td><input type="date" data-f="von" value="${s.von}"></td>
      <td><input type="date" data-f="bis" value="${s.bis || s.von}"></td>
      <td><input data-f="grund" value="${esc(s.grund)}" class="wide"></td>
      <td><button type="button" class="link" data-a="jg">${s.jahrgaenge?.length ? 'Jg. ' + s.jahrgaenge.map(jgName).join(', ') : 'alle Jahrgänge'}</button></td>
      <td><button type="button" data-a="del">✕</button></td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">Noch keine Sperrtermine.</td></tr>');
}
$('btnSperreNeu').onclick = () => {
  const d = plan.halbjahr.von || new Date().toISOString().slice(0, 10);
  plan.sperren.push({ id: P.uid('s'), von: d, bis: d, grund: 'Blocktermin', jahrgaenge: [] }); changed();
};
$('btnFerienImport').onclick = async () => {
  const f = await call('open-file', 'Ferien (CSV) öffnen', ['csv', 'txt'], 'CSV'); if (!f) return;
  const { termine, warnings } = C.parseFerien(f.bytes);
  let n = 0;
  for (const t of termine) {
    if (plan.sperren.some((s) => s.von === t.von && s.bis === t.bis)) continue;
    plan.sperren.push({ id: P.uid('s'), ...t, jahrgaenge: [] }); n++;
  }
  changed(); toast(`${n} Termine importiert.${warnings.length ? ' ' + warnings.length + ' Zeilen übersprungen.' : ''}`);
};
$('sperrTab').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-id]'); const f = e.target.dataset.f; if (!tr || !f) return;
  const s = byId(plan.sperren, tr.dataset.id); s[f] = e.target.value;
  if (f === 'von' && (!s.bis || s.bis < s.von)) s.bis = s.von;
  changed(f !== 'grund');
});
$('sperrTab').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const s = byId(plan.sperren, b.closest('tr').dataset.id);
  if (b.dataset.a === 'del') { plan.sperren = plan.sperren.filter((x) => x !== s); changed(); }
  if (b.dataset.a === 'jg') dialog(`<h2>Gilt für</h2><p class="muted small">Keine Auswahl = alle Jahrgänge.</p>` +
    plan.jahrgaenge.map((j) => `<label class="check"><input type="checkbox" name="j" value="${j.id}" ${s.jahrgaenge?.includes(j.id) ? 'checked' : ''}> Jahrgang ${esc(j.name)}</label>`).join(''),
  (f) => { s.jahrgaenge = [...f.querySelectorAll('input[name=j]:checked')].map((x) => x.value); changed(); });
});

// ================= STUNDENPLAN / iCal =================
function renderIo() {
  $('ioJg').innerHTML = jgOptions($('ioJg').value || '', true);
  renderIcalTab();
}
function renderStundenplan() {
  $('rasterTab').innerHTML = `<tr><th>Std.</th><th>Beginn</th><th>Ende</th><th>Fr Beginn</th><th>Fr Ende</th><th></th></tr>` + plan.raster.map((r, i) =>
    `<tr data-i="${i}"><td>${r.nr}</td>${['beginn', 'ende', 'frBeginn', 'frEnde'].map((f) => `<td><input type="time" data-f="${f}" value="${r[f] || ''}"></td>`).join('')}
    <td>${i === plan.raster.length - 1 ? '<button type="button" data-a="del">✕</button>' : ''}</td></tr>`).join('');
}
function renderIcalTab() {
  const g = plan.ical.gruppen || [];
  $('btnIcalUebernehmen').hidden = !g.length;
  const kOpt = (sel) => `<option value="">– nicht übernehmen –</option>` + plan.jahrgaenge.map((j) =>
    `<optgroup label="Jahrgang ${esc(j.name)}">${plan.kurse.filter((k) => k.jahrgangId === j.id).map((k) => `<option value="${k.id}" ${k.id === sel ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</optgroup>`).join('');
  $('icalTab').innerHTML = g.length ? `<tr><th>Unterricht</th><th>Anzahl</th><th>Stunden</th><th>Kurs</th></tr>` + g.map((x, i) =>
    `<tr data-i="${i}"><td>${esc(x.titel)}<br><small class="muted">${esc(x.info || '')}</small></td><td>${x.anzahl}</td><td>${esc(P.slotsText(x.slots))}</td><td><select>${kOpt(x.kursId)}</select></td></tr>`).join('') : '';
}
$('rasterTab').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-i]'); if (!tr) return;
  plan.raster[+tr.dataset.i][e.target.dataset.f] = e.target.value; changed(false);
});
$('rasterTab').addEventListener('click', (e) => {
  if (e.target.dataset.a === 'del') { plan.raster.pop(); changed(); }
});
$('btnRasterPlus').onclick = () => {
  const l = plan.raster[plan.raster.length - 1];
  plan.raster.push({ nr: plan.raster.length + 1, beginn: l?.ende || '08:00', ende: l?.ende || '08:45', frBeginn: '', frEnde: '' }); changed();
};
$('btnRasterStd').onclick = () => { plan.raster = P.standardRaster(); changed(); toast('Standardzeiten eingetragen.'); };
$('btnXmlDatei').onclick = async () => {
  const f = await call('open-file', 'Untis-XML öffnen', ['xml'], 'XML'); if (!f) return;
  const g = window.KpUntisXml.parseUntisXml(C.decode(f.bytes));
  if (!g.length) { toast('In der Datei wurden keine Unterrichte mit Tag/Stunde gefunden.'); return; }
  gruppenZuordnen(g);
  toast(`${g.length} verschiedene Unterrichte gefunden. Bitte Kurse zuordnen und übernehmen.`);
};
// Kurs zu einer GPU001-Gruppe (Jahrgang + Fach + Lehrkraft)
function gpuKurs(g, belegt = new Set()) {
  for (const genau of [true, false]) {
    const key = C.kursSchluessel(g.kurs, genau);
    const k0 = plan.kurse.find((k) => !belegt.has(k.id) && (!k.untisName || k.untisName === g.kurs) && C.kursSchluessel(k.name, genau) === key && byId(plan.jahrgaenge, k.jahrgangId)?.name === g.jahrgang);
    if (k0) return k0;
  }
  const fl = g.fach.toLowerCase(), ll = (g.lehrer || '').toLowerCase();
  const kand = plan.kurse.filter((k) => !belegt.has(k.id) && (!k.untisName || k.untisName === g.kurs) && byId(plan.jahrgaenge, k.jahrgangId)?.name === g.jahrgang).filter((k) => {
    const f = fach(k.fachId);
    const fachOk = (f && ((f.kuerzel || '').toLowerCase() === fl || f.name.toLowerCase() === fl)) ||
      k.name.toLowerCase().split(/[\s\d_]+/).includes(fl);
    return fachOk;
  });
  const mitLehrer = kand.filter((k) => ll.split(/[,;\s]+/).some((l) => l && (k.lehrer || '').toLowerCase().split(/[,;\s]+/).includes(l)));
  const klassen = g.klassen.filter((c) => !/\s/.test(c)).map((c) => c.toLowerCase());
  const mitKlasse = kand.filter((k) => klassen.some((c) => k.name.toLowerCase().replace(/\s+/g, '').endsWith(c)));
  if (klassen.length) return mitKlasse.length === 1 ? mitKlasse[0] : null; // Sek I: nur passende Klasse
  return mitLehrer[0] || null;
}
$('btnGpuDatei').onclick = async () => {
  const f = await call('open-file', 'Untis-Stundenplan GPU001.TXT öffnen', ['txt', 'csv'], 'GPU001'); if (f) gpuImport(f.bytes);
};
// Fach aus Untis-Kurskürzel ("MA1:eA" -> "MA", "bi1" -> "bi")
function fachAusUntis(code) {
  const base = String(code).replace(/:.*$/, '').replace(/^ps_/i, '').replace(/\d+$/, '').trim();
  const bl = base.toLowerCase();
  let fa = plan.faecher.find((x) => (x.kuerzel || '').toLowerCase() === bl || x.name.toLowerCase() === bl) || fachRaten(base);
  if (!fa && base) { fa = { id: P.uid('f'), name: base, kuerzel: base, farbe: FARBEN[plan.faecher.length % FARBEN.length], abstand: null, ohneKlausur: OHNE_KLAUSUR.includes(bl) }; plan.faecher.push(fa); }
  return fa;
}
function gpuImport(bytes) {
  // hos und UuA werden nicht importiert
  const NICHT_IMPORT = ['hos', 'uua'];
  const istNicht = (code) => NICHT_IMPORT.includes(String(code).replace(/:.*$/, '').replace(/\d+$/, '').toLowerCase());
  const gruppen = C.parseGpu001(bytes).filter((g) => !istNicht(g.fach));
  if (!gruppen.length) { toast('Keine Unterrichte mit Tag und Stunde gefunden – ist das eine GPU001.TXT?'); return; }
  const jgs = [...new Set(gruppen.map((g) => g.jahrgang))].sort((a, b) => +a - +b);
  const oberstufe = jgs.filter((j) => +j >= 11);
  dialog(`<h2>GPU001.TXT importieren</h2><p class="muted small">${gruppen.length} Unterrichte gefunden. Welche Jahrgänge übernehmen?</p>
    ${jgs.map((j) => `<label class="check"><input type="checkbox" name="j" value="${j}" ${(oberstufe.length ? oberstufe.includes(j) : true) ? 'checked' : ''}> Jahrgang ${j} (${gruppen.filter((g) => g.jahrgang === j).length})</label>`).join('')}
    <label class="check"><input type="radio" name="modus" value="alle" checked> fehlende Kurse neu anlegen</label>
    <label class="check"><input type="radio" name="modus" value="nur"> nur vorhandene Kurse aktualisieren</label>
    <p class="muted small">Klassen wie „11 BI“ werden als Profil „BI“ übernommen.</p>`,
  (form) => {
    const wahl = [...form.querySelectorAll('input[name=j]:checked')].map((x) => x.value);
    const anlegen = form.querySelector('input[name=modus]:checked').value === 'alle';
    let neu = 0, akt = 0;
    const belegt = new Set(), treffer = new Map();
    const gew = gruppen.filter((x) => wahl.includes(x.jahrgang));
    // erst exakte Namensgleichheit, dann lockere Zuordnung – jeder Kurs nur einmal
    const imJg = (x, g) => byId(plan.jahrgaenge, x.jahrgangId)?.name === g.jahrgang;
    const anzeige = (g) => g.kurs.replace(/:(\S+)$/, ' ($1)');
    // 1. exakt (Groß-/Kleinschreibung zählt: "13 BI" ≠ "13 bi")
    for (const g of gew) {
      const k = plan.kurse.find((x) => !belegt.has(x.id) && imJg(x, g) && (x.untisName === g.kurs || x.name === g.kurs || x.name === anzeige(g)));
      if (k) { belegt.add(k.id); treffer.set(g, k); } }
    // 2. ohne Groß-/Kleinschreibung, Zusätze wie (eA)/:eA gleichwertig
    for (const g of gew) if (!treffer.has(g)) { const key = C.kursSchluessel(g.kurs, true);
      const k = plan.kurse.find((x) => !belegt.has(x.id) && imJg(x, g) && !x.untisName && C.kursSchluessel(x.name, true) === key);
      if (k) { belegt.add(k.id); treffer.set(g, k); } }
    for (const g of gew) if (!treffer.has(g)) { const k = gpuKurs(g, belegt); if (k) { belegt.add(k.id); treffer.set(g, k); } }
    for (const g of gew) {
      let k = treffer.get(g);
      let jg = plan.jahrgaenge.find((j) => j.name === g.jahrgang);
      if (!k) {
        if (!anlegen) continue;
        if (!jg) { jg = { id: P.uid('j'), name: g.jahrgang, profile: [] }; plan.jahrgaenge.push(jg); }
        k = neuerKurs(g.kurs.replace(/:(\S+)$/, ' ($1)'), jg.id, fachAusUntis(g.fach)?.id || ''); plan.kurse.push(k); neu++;
      } else akt++;
      jg = byId(plan.jahrgaenge, k.jahrgangId);
      const profile = g.klassen.filter((c) => /^\s*\d{1,2}\s+\S/.test(c)).map((c) => c.replace(/^\s*\d{1,2}\s*/, ''));
      if (profile.length) k.profile = profile.map((pn) => {
        let p = jg.profile.find((x) => x.name.toLowerCase() === pn.toLowerCase());
        if (!p) { p = { id: P.uid('p'), name: pn }; jg.profile.push(p); }
        return p.id;
      });
      k.fachId = fachAusUntis(g.fach)?.id || k.fachId;
      if (fach(k.fachId)?.ohneKlausur && !k.anzahlVonHand) k.anzahl = 0;
      k.stundenplan = P.dedupSlots(g.slots);
      k.untisName = g.kurs; k.untisUnr = [...g.unr];
      if (g.lehrer) k.lehrer = g.lehrer;
      if (g.raum) k.raum = g.raum;
    }
    // früher importierte hos/UuA-Kurse entfernen
    plan.kurse = plan.kurse.filter((k) => !(k.untisName && istNicht(k.untisName.replace(/^\d{1,2}\s+/, '').split(' ')[0])));
    plan.jahrgaenge.sort((a, b) => (parseInt(a.name, 10) || 99) - (parseInt(b.name, 10) || 99));
    const v = vorgabeAnwenden(true);
    changed();
    toast(`${akt} Kurse aktualisiert, ${neu} neu angelegt (Stunden, Lehrkraft, Raum, Untis-Nummern). Klausurenanzahl nach Oberstufen-Vorgabe (${hjNr()}. Halbjahr) für ${v.gesetzt} Kurse gesetzt.${v.behalten ? ` ${v.behalten} von Hand geänderte Anzahlen behalten.` : ''}`);
  }, 'Importieren');
}
// ---------- Oberstufen-Vorgabe (Anzahl Klausuren je Fach/Profil/eA-gA/Halbjahr) ----------
function hjNr() {
  if (plan.halbjahr.nr === 1 || plan.halbjahr.nr === 2) return plan.halbjahr.nr;
  const m = plan.halbjahr.von ? +plan.halbjahr.von.slice(5, 7) : new Date().getMonth() + 1;
  return m >= 2 && m <= 7 ? 2 : 1; // Feb–Juli = 2. Halbjahr
}
// handBehalten: von Hand eingetragene Anzahlen nicht überschreiben (beim Import)
function vorgabeAnwenden(handBehalten = false) {
  const V = window.KpVorgabe; const hj = hjNr(); let gesetzt = 0, behalten = 0; const ohne = [];
  for (const k of plan.kurse) {
    const jg = byId(plan.jahrgaenge, k.jahrgangId); const jn = parseInt(jg?.name, 10);
    if (![11, 12, 13].includes(jn)) continue;
    if (handBehalten && k.anzahlVonHand) { behalten++; continue; }
    const f = fach(k.fachId);
    const z = V.zeile(k.untisName || k.name, f?.name, f?.kuerzel);
    if (!z) { ohne.push(k.name); continue; }
    const profile = (k.profile || []).map((p) => byId(jg.profile, p)?.name).filter(Boolean);
    const r = V.anzahl(jn, hj, z, profile, V.istEA(k.untisName || k.name));
    if (!r) { ohne.push(k.name); continue; }
    k.anzahl = r.n; k.vierstuendig = r.vierstuendig; k.anzahlVonHand = false; gesetzt++;
  }
  P.klausurenAbgleichen(plan);
  // eine eA-Arbeit vierstündig: die letzte Klausur des Kurses
  for (const k of plan.kurse) if (k.vierstuendig && k.anzahl > 0) {
    const last = plan.klausuren.filter((x) => x.kursId === k.id).sort((a, b) => b.nr - a.nr)[0];
    if (last && !last.dauer) last.dauer = 4;
  }
  return { gesetzt, behalten, ohne };
}
$('btnVorgabe').onclick = () => {
  const v = vorgabeAnwenden(); changed();
  toast(`Klausurenanzahl für ${v.gesetzt} Kurse (Jg. 11–13, ${hjNr()}. Halbjahr) gesetzt.${v.ohne.length ? ` Ohne Vorgabe: ${v.ohne.slice(0, 6).join(', ')}${v.ohne.length > 6 ? ' …' : ''}` : ''}`);
};
function gruppenZuordnen(gruppen) {
  for (const g of gruppen) {
    const t = g.titel.toLowerCase();
    const k = plan.kurse.find((x) => x.icalTitel && x.icalTitel.toLowerCase() === t) || plan.kurse.find((x) => x.name.toLowerCase() === t) ||
      (g.fach ? gpuKurs(g) : null);
    g.kursId = k?.id || '';
  }
  gruppen.sort((a, b) => (b.kursId ? 1 : 0) - (a.kursId ? 1 : 0));
  plan.ical.gruppen = gruppen; changed();
}
$('icalTab').addEventListener('change', (e) => {
  const tr = e.target.closest('tr[data-i]'); if (tr) plan.ical.gruppen[+tr.dataset.i].kursId = e.target.value;
});
$('btnIcalUebernehmen').onclick = () => {
  const neu = new Map();
  for (const g of plan.ical.gruppen) if (g.kursId) {
    const k = byId(plan.kurse, g.kursId); if (!k) continue;
    if (!neu.has(k.id) && g.fach) { k.untisName = g.kurs; k.untisUnr = []; }
    neu.set(k.id, [...(neu.get(k.id) || []), ...g.slots]); k.icalTitel = g.titel;
    if (g.fach) { // aus GPU001
      (g.unr || []).forEach((u) => !k.untisUnr.includes(u) && k.untisUnr.push(u));
      if (g.raum && !k.raum) k.raum = g.raum;
      if (g.lehrer && !k.lehrer) k.lehrer = g.lehrer;
    }
  }
  for (const [id, slots] of neu) byId(plan.kurse, id).stundenplan = P.dedupSlots(slots);
  changed(); toast(`Stunden für ${neu.size} Kurse übernommen.`);
};

// ================= REGELN =================
function renderRegeln() {
  $('hjN').value = plan.halbjahr.name || ''; $('hjVon').value = plan.halbjahr.von || ''; $('hjBis').value = plan.halbjahr.bis || ''; $('hjNr').value = String(hjNr());
  $('rgWoche').value = plan.regeln.maxProWoche; $('rgTag').value = plan.regeln.maxProTag;
  $('rgAbstand').value = plan.regeln.abstandStandard; $('rgUnt').checked = !!plan.regeln.nurUnterrichtstage; $('rgFach').checked = plan.regeln.fachGleicherTag !== false;
}
const bind = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target); changed(false); $('hjName').textContent = plan.halbjahr.name; });
bind('hjN', (t) => (plan.halbjahr.name = t.value.trim()));
bind('hjVon', (t) => (plan.halbjahr.von = t.value));
bind('hjBis', (t) => (plan.halbjahr.bis = t.value));
bind('hjNr', (t) => (plan.halbjahr.nr = +t.value));
bind('rgWoche', (t) => (plan.regeln.maxProWoche = Math.max(1, +t.value || 1)));
bind('rgTag', (t) => (plan.regeln.maxProTag = Math.max(1, +t.value || 1)));
bind('rgAbstand', (t) => (plan.regeln.abstandStandard = Math.max(0, +t.value || 0)));
bind('rgUnt', (t) => (plan.regeln.nurUnterrichtstage = t.checked));
bind('rgFach', (t) => (plan.regeln.fachGleicherTag = t.checked));

// ================= DATEI =================
// ältere Planungen: Sport = "Sp" (wie in Untis), Spanisch = "Spa"; hos/UuA/Sport ohne Klausuren
function faecherMigrieren() {
  if (plan.faecherV >= 1) return;
  const spa = plan.faecher.find((f) => f.name === 'Spanisch' && f.kuerzel === 'Sp');
  const spo = plan.faecher.find((f) => f.name === 'Sport' && f.kuerzel === 'Spo');
  if (spa) spa.kuerzel = 'Spa';
  if (spo) spo.kuerzel = 'Sp';
  for (const k of plan.kurse) {
    const code = String(k.untisName || '').replace(/^\d{1,2}\s+/, '').replace(/:.*$/, '').replace(/\d+$/, '').toLowerCase();
    if (spa && spo && k.fachId === spa.id && code === 'sp') k.fachId = spo.id;
  }
  for (const f of plan.faecher) if (OHNE_KLAUSUR.includes((f.kuerzel || '').toLowerCase()) || OHNE_KLAUSUR.includes(f.name.toLowerCase())) f.ohneKlausur = true;
  for (const k of plan.kurse) if (fach(k.fachId)?.ohneKlausur) k.anzahl = 0;
  plan.faecherV = 1;
}
function laden(obj) {
  const base = P.neuerPlan();
  plan = { ...base, ...obj, regeln: { ...base.regeln, ...(obj.regeln || {}) }, halbjahr: { ...base.halbjahr, ...(obj.halbjahr || {}) }, ical: { ...base.ical, ...(obj.ical || {}) } };
  if (plan.raster.length === 10 && plan.raster[0].beginn === '07:45' && plan.raster[9].ende === '16:45') plan.raster = P.standardRaster();
  faecherMigrieren();
  ui.jg = ''; changed();
}
$('btnNeu').onclick = () => {
  if (!confirm('Neue Planung beginnen? Jahrgänge, Profile, Fächer, Kurse und Stundenraster bleiben erhalten, Termine und Sperrtermine werden geleert.')) return;
  plan.klausuren = []; plan.sperren = []; plan.halbjahr = { name: '', von: '', bis: '' }; ui.tab = 'regeln'; changed();
};
$('btnOeffnen').onclick = async () => {
  const f = await call('open-file', 'Planung öffnen', ['json'], 'Klausurplanung'); if (!f) return;
  let obj = null;
  try { obj = JSON.parse(C.decode(f.bytes)); } catch { /* unten gemeldet */ }
  if (!P.istPlan(obj)) { toast(`„${f.name}“ ist keine Klausurplanung. Die aktuelle Planung bleibt unverändert.`); return; }
  await ersetzen(obj);
  toast(`Geöffnet: ${f.name} (Rückgängig mit Strg+Z)`);
};
// Planung durch eine geöffnete Datei bzw. einen Sicherungsstand ersetzen
async function ersetzen(obj) {
  if (autoAus && entsperrbar && await call('auto-entsperren')) autoAn();
  laden(obj);
}
function autoAn() { autoAus = false; $('autoWarn').hidden = true; }
$('btnStaende').onclick = async () => {
  const liste = await call('staende'); if (!liste) return;
  if (!liste.length) { toast('Noch keine Sicherungsstände vorhanden. Bei jedem Programmstart wird einer angelegt.'); return; }
  const zeit = (id) => { const [, d, h, m] = id.match(/^plan-(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})/); return `${P.fmt(d)}, ${h}:${m} Uhr`; };
  dialog(`<h2>Sicherungsstand wiederherstellen</h2><p class="muted small">Die aktuelle Planung wird ersetzt. Mit „Rückgängig“ kommst du zurück.</p>
    ${liste.map((s, i) => `<label class="check"><input type="radio" name="stand" value="${esc(s.id)}" ${i ? '' : 'checked'}> ${zeit(s.id)} <span class="muted">${esc(s.halbjahr)} · ${s.kurse} Kurse, ${s.termine} Termine</span></label>`).join('')}`,
  async (f) => {
    const obj = await call('stand-lesen', f.querySelector('input[name=stand]:checked').value); if (!obj) return;
    await ersetzen(obj); toast('Sicherungsstand wiederhergestellt.');
  }, 'Wiederherstellen');
};
$('btnSpeichern').onclick = async () => {
  const f = await call('plan-save', plan, (plan.halbjahr.name || 'Klausurenplanung').replace(/[\\/:*?"<>|]/g, '-')); if (f) toast('Gespeichert: ' + f);
};

// ================= PDF =================
$('btnPdf').onclick = () => {
  if (!plan.klausuren.some((k) => k.datum)) { toast('Noch keine Klausuren mit Termin.'); return; }
  dialog(`<h2>PDF exportieren</h2>
    <label>Jahrgang <select name="jg">${jgOptions(ui.jg, true)}</select></label>
    <label class="check"><input type="checkbox" name="kal" checked> Wochenübersicht (Kalender)</label>
    <label class="check"><input type="checkbox" name="liste" checked> Terminliste</label>
    <label class="check"><input type="checkbox" name="konf"> Konfliktliste anhängen</label>`,
  async (f) => {
    const jgs = f.jg.value ? [byId(plan.jahrgaenge, f.jg.value)] : plan.jahrgaenge;
    const html = pdfHtml(jgs, { kal: f.kal.checked, liste: f.liste.checked, konf: f.konf.checked });
    const name = `Klausurplan ${f.jg.value ? 'Jg ' + jgs[0].name + ' ' : ''}${plan.halbjahr.name || ''}`.trim().replace(/[\\/:*?"<>|]/g, '-');
    const file = await call('export-pdf', html, name, true);
    if (file) { toast('Gespeichert: ' + file); call('show-file', file); }
  }, 'Exportieren');
};

function pdfHtml(jgs, opt) {
  const kursMap = new Map(plan.kurse.map((k) => [k.id, k]));
  const stand = new Date().toLocaleDateString('de-DE');
  const titel = plan.halbjahr.name || `${P.fmt(plan.halbjahr.von)} – ${P.fmt(plan.halbjahr.bis)}`;
  let body = '';
  for (const jg of jgs) {
    const kl = plan.klausuren.filter((x) => x.datum && kursMap.get(x.kursId)?.jahrgangId === jg.id)
      .sort((a, b) => a.datum.localeCompare(b.datum) || (a.stunde || 0) - (b.stunde || 0));
    if (!kl.length) continue;
    const kopf = `<h1>Klausurplan Jahrgang ${esc(jg.name)}</h1><div class="meta">${esc(titel)} · Stand ${stand}</div>`;
    const eintrag = (x) => { const k = kursMap.get(x.kursId); return `<div class="e" style="border-color:${farbe(k)}"><b>${esc(k.name)}</b> ${x.nr}.<br><small>${stdText(x, true)}</small></div>`; };
    if (opt.kal) {
      const byDay = new Map(); kl.forEach((x) => (byDay.get(x.datum) || byDay.set(x.datum, []).get(x.datum)).push(x));
      let t = `<table class="kal"><tr><th>Woche</th>${[1, 2, 3, 4, 5].map((d) => `<th>${P.TAGE[d]}</th>`).join('')}</tr>`;
      for (let w = P.wochenStart(plan.halbjahr.von); w <= plan.halbjahr.bis; w = P.addDays(w, 7)) {
        t += `<tr><td class="kw">${P.fmt(w).slice(0, 6)}</td>`;
        for (let i = 0; i < 5; i++) {
          const d = P.addDays(w, i); const sp = P.gesperrt(plan, d, jg.id);
          t += `<td class="${sp ? 'sp' : ''}"><span class="d">${d.slice(8)}.${d.slice(5, 7)}.</span>${sp ? ` <small>${esc(sp.grund)}</small>` : ''}${(byDay.get(d) || []).map(eintrag).join('')}</td>`;
        }
        t += '</tr>';
      }
      body += `<section>${kopf}${t}</table></section>`;
    }
    if (opt.liste) {
      body += `<section>${kopf}<table class="liste"><tr><th>Datum</th><th>Tag</th><th>Stunden</th><th>Kurs</th><th>Fach</th><th>Lehrkraft</th><th>Profile</th><th>Nr.</th></tr>` +
        kl.map((x) => { const k = kursMap.get(x.kursId); return `<tr><td>${P.fmt(x.datum)}</td><td>${P.TAGE[P.wochentag(x.datum)]}</td><td>${stdText(x, true)}</td><td><b>${esc(k.name)}</b></td><td>${esc(fach(k.fachId)?.name || '')}</td><td>${esc(k.lehrer || '')}</td><td>${esc(profilNamen(k))}</td><td>${x.nr}.</td></tr>`; }).join('') + '</table></section>';
    }
  }
  if (opt.konf) {
    const ids = new Set(plan.kurse.filter((k) => jgs.some((j) => j.id === k.jahrgangId)).map((k) => k.id));
    const konf = P.pruefen(plan).filter((k) => k.art !== 'offen' && k.ids.some((id) => ids.has(byId(plan.klausuren, id)?.kursId)));
    body += `<section><h1>Konflikte und Hinweise</h1><div class="meta">${esc(titel)} · Stand ${stand}</div>${konf.length ? '<ul>' + konf.map((k) => `<li>${esc(k.text)}</li>`).join('') + '</ul>' : '<p>Keine.</p>'}</section>`;
  }
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><style>
    body{font:9.5pt/1.3 "Segoe UI",system-ui,-apple-system,sans-serif;color:#1d2433;margin:0}
    section{page-break-after:always} section:last-child{page-break-after:auto}
    h1{font-size:16pt;color:#1f4e8c;margin:0} .meta{color:#6b7587;font-size:9pt;margin:2px 0 10px}
    table{border-collapse:collapse;width:100%} th{background:#eef2f8;font-size:8.5pt;text-align:left}
    th,td{border:1px solid #c9d1de;padding:3px 5px;vertical-align:top}
    .kal td{height:48px;width:19%} .kal .kw{width:5%;color:#6b7587;font-size:8pt} .kal td.sp{background:#eceef2;color:#6b7587}
    .kal .d{font-size:7.5pt;color:#6b7587} .e{border-left:4px solid;padding:1px 4px;margin-top:2px;background:#f7f9fc;font-size:8.5pt;page-break-inside:avoid}
    .liste tr{page-break-inside:avoid} tr{page-break-inside:avoid}
  </style></head><body>${body || '<p>Keine Klausuren mit Termin.</p>'}</body></html>`;
}

// ================= START =================
(async () => {
  const r = await call('auto-load');
  if (!r || r.fehler) {
    autoAus = true; entsperrbar = !!r?.entsperrbar;
    const w = $('autoWarn'); w.textContent = '⚠ ' + (r ? r.fehler : 'Gesicherter Plan konnte nicht geladen werden. Automatisches Speichern ist ausgeschaltet.');
    if (entsperrbar) {
      w.append(' Öffne eine gespeicherte Planung oder stelle unter „Import / Export“ einen Sicherungsstand wieder her. ');
      const b = document.createElement('button'); b.id = 'btnNeuBeginnen'; b.textContent = 'Ohne alten Plan weiterarbeiten';
      b.title = 'Die unlesbare Datei wird umbenannt, nicht gelöscht. Automatisches Speichern ist danach wieder an.';
      b.onclick = async () => { if (await call('auto-entsperren')) { autoAn(); changed(); } };
      w.append(b);
    }
    w.hidden = false;
  }
  if (r && r.plan) laden(r.plan); else { ui.tab = 'regeln'; render(); }
  verlaufLeeren();
})();

// ================= DARK MODE =================
const THEMES = [['system', '◐ System'], ['light', '☀ Hell'], ['dark', '☾ Dunkel']];
function setTheme(t) {
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  localStorage.setItem('kp-theme', t);
  $('btnTheme').textContent = THEMES.find((x) => x[0] === t)[1];
}
setTheme(localStorage.getItem('kp-theme') || 'system');
$('btnTheme').onclick = () => {
  const i = THEMES.findIndex((x) => x[0] === (localStorage.getItem('kp-theme') || 'system'));
  setTheme(THEMES[(i + 1) % THEMES.length][0]);
};
