// Version und Datum werden beim Installer-Bau automatisch gesetzt (package.json bzw. letzte Änderung).
window.SIGNATUR_VERSION = '0.2.3';
window.SIGNATUR_DATUM = '2026-12-12';
(function () {
  const d = window.SIGNATUR_DATUM.split('-').reverse().join('.');
  const el = document.createElement('div');
  el.className = 'signatur';
  el.textContent = 'Felix Bartels · erstellt mit Claude Opus 5.5 · Version ' + window.SIGNATUR_VERSION + ' · Stand ' + d;
  el.style.cssText = 'position:fixed;right:10px;bottom:6px;font-size:11px;opacity:.55;pointer-events:none;z-index:9999;font-family:system-ui,sans-serif';
  document.body.appendChild(el);
})();
