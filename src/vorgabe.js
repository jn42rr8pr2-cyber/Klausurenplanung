// Klausurenanzahl in der Oberstufe nach schulischer Vorgabe (Tabelle von Felix, Stand 12/2026)
// Codes je Profil-Spalte: "1", "2" = Anzahl; "1/2" = gA 1 / eA 2; "0/1" = eA 0 / gA 1 (Reihenfolge eA/gA siehe unten);
// "-" = Fach im Profil nicht belegt/keine Klausur; "E" = Klausurersatzleistung (keine Klausur);
// "*" = eine eA-Arbeit vierstündig. Pink (eine Arbeit ist gleichwertiger Leistungsnachweis) ist bereits um 1 verringert.
(function (root) {
  const PROFILE = { 11: ['BI', 'GEO', 'WP'], 12: ['BI', 'GEO', 'WP', 'KU'], 13: ['BI', 'GEO', 'GE'] };
  const r = (s) => s.split(' ');
  // Zeilen: [Halbjahr 1 Spalten…, Halbjahr 2 Spalten…]
  const T = {
    11: {
      D: [r('2 2 2'), r('1 1 1')], E: [r('1 1 1'), r('1 1 1')], FL: [r('1 1 1'), r('1 1 1')], KM: [r('1 1 1'), r('1 1 1')],
      GE: [r('1 1 1'), r('1 1 1')], GEO: [r('1 1 1'), r('1 2 1')], WIPO: [r('1 1 1'), r('1 1 2')], RE: [r('1 1 1'), r('1 1 1')], PHI: [r('1 1 1'), r('1 1 1')],
      MA: [r('1 1 1'), r('2 2 2')], BI: [r('1 1 1'), r('2 1 1')], CH: [r('1 1 1'), r('1 1 1')], PH: [r('1 1 1'), r('1 1 1')],
      BO: [r('- - -'), r('E E E')], PS: [r('- - -'), r('- - -')], SP: [r('E E E'), r('E E E')]
    },
    12: {
      D: [r('1 1 1 1'), r('1/2* 1/2* 1/2* 1/2*')], E: [r('1 1 1 1'), r('1 1 1 1')], FL: [r('1 1 1 1'), r('1 1 1 1')], KM: [r('1 1 1 2'), r('1 1 1 1')],
      GE: [r('1 1 1 1'), r('1 1 1 1')], GEO: [r('1 1 - -'), r('1 2 - -')], WIPO: [r('- - 2 1'), r('- - 1 1')], RE: [r('1 1 1 1'), r('1 1 1 1')], PHI: [r('1 1 1 1'), r('E E E E')],
      MA: [r('1 1 1 1'), r('1/2 1/2 1/2 1/2')], BI: [r('2 1 1 1'), r('1 1 1 1')], CH: [r('1 1 1 1'), r('1 1 1 1')], PH: [r('1 1 1 1'), r('1 1 1 1')],
      BO: [r('- - - -'), r('- - - -')], PS: [r('E E E E'), r('E E E E')], SP: [r('E E E E'), r('E E E E')]
    },
    13: {
      D: [r('1/2 1/2 1/2'), r('0/1 0/1 0/1')], E: [r('1/2 1/2 1/2'), r('0/1 0/1 0/1')], FL: [r('1 1 1'), r('1 1 1')], KM: [r('- - -'), r('- - -')],
      GE: [r('1 1 2'), r('1 1 -')], GEO: [r('1 2 1'), r('1 - -')], WIPO: [r('1 1 1'), r('- - 1')], RE: [r('1 1 1'), r('1 1 1')], PHI: [r('E E E'), r('1 1 1')],
      MA: [r('1/2 1/2 1/2'), r('0/1 0/1 0/1')], BI: [r('2 1 1'), r('- 1 1')], CH: [r('1 1 1'), r('1 1 1')], PH: [r('1 1 1'), r('1 1 1')],
      BO: [r('- - -'), r('- - -')], PS: [r('E E E'), r('- - -')], SP: [r('E E E'), r('E E E')]
    }
  };

  // Zeile zu einem Kurs bestimmen (Fachname/Kürzel, Profilseminar, BO)
  function zeile(kursName, fachName, fachKuerzel) {
    const n = String(kursName || ''), f = String(fachName || '').toLowerCase(), k = String(fachKuerzel || '').toLowerCase();
    if (/(^|\s|_)ps_|profilseminar/i.test(n)) return 'PS';
    if (/(^|\s)bo(\s|$|\d)/i.test(n) || f === 'bo' || /berufsorient/.test(f)) return 'BO';
    const m = [
      ['D', /^deutsch$|^de$|^d$/], ['E', /^englisch$|^en$|^e$/], ['FL', /^(französisch|latein|spanisch|dänisch)$|^(fr|la|spa|sn|dä|f|l)$/],
      ['KM', /^(kunst|musik)$|^(ku|mu)$/], ['GE', /^geschichte$|^ge$|^g$/], ['GEO', /^geographie$|^erdkunde$|^geo$|^ek$/],
      ['WIPO', /^(wirtschaft\/politik|wipo|wirtschaft-politik)$|^wp$/], ['RE', /^religion$|^re$|^rel$/], ['PHI', /^philosophie$|^phi$|^phil$/],
      ['MA', /^mathematik$|^ma$|^m$/], ['BI', /^biologie$|^bi$|^b$/], ['CH', /^chemie$|^ch$/], ['PH', /^physik$|^ph$/], ['SP', /^sport$|^sp$/]
    ];
    for (const [key, re] of m) if (re.test(f) || re.test(k)) return key;
    return null;
  }

  const istEA = (name) => /(:|\(|\s)eA\)?$/i.test(String(name || '').trim()) || /\beA\b/.test(String(name || ''));

  // Anzahl Klausuren für Kurs: profile = Profilnamen des Kurses (leer = alle)
  function anzahl(jahrgang, halbjahr, zeileKey, profile, eA) {
    const tab = T[jahrgang]?.[zeileKey]; if (!tab) return null;
    const cols = PROFILE[jahrgang]; const werte = tab[halbjahr === 2 ? 1 : 0];
    const idx = (profile && profile.length ? profile : cols).map((p) => cols.indexOf(String(p).toUpperCase())).filter((i) => i >= 0);
    if (!idx.length) return null;
    let n = 0, vier = false;
    for (const i of idx) {
      const c = werte[i];
      if (c === '-' || c === 'E') continue;
      const stern = c.endsWith('*'), v = c.replace('*', '');
      let x;
      if (v.includes('/')) { const [a, b] = v.split('/').map(Number); x = v === '0/1' ? (eA ? a : b) : (eA ? Math.max(a, b) : Math.min(a, b)); }
      else x = +v;
      if (x > n) n = x;
      if (stern && eA) vier = true;
    }
    return { n, vierstuendig: vier };
  }

  const api = { PROFILE, T, zeile, istEA, anzahl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KpVorgabe = api;
})(typeof window !== 'undefined' ? window : globalThis);
