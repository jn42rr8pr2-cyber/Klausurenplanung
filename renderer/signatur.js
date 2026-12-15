// Version und Datum werden beim Installer-Bau automatisch gesetzt (package.json bzw. letzte Änderung).
window.SIGNATUR_VERSION = '0.4.0';
window.SIGNATUR_DATUM = '2026-12-15';
// Signatur steht am Ende des scrollbaren Inhalts und ist nur ganz unten zu sehen.
(function () {
  const d = window.SIGNATUR_DATUM.split('-').reverse().join('.');
  const text = 'Felix Bartels · erstellt mit Claude Opus 5.5 · Version ' + window.SIGNATUR_VERSION + ' · Stand ' + d;
  document.querySelectorAll('main').forEach((box) => {
    const el = document.createElement('div');
    el.className = 'signatur';
    el.textContent = text;
    el.style.cssText = 'flex:none;align-self:stretch;width:100%;box-sizing:border-box;text-align:right;margin-top:28px;padding:6px 2px;font-size:11px;opacity:.55;pointer-events:none;font-family:system-ui,sans-serif';
    const ans_ende = () => { if (box.lastElementChild !== el) box.appendChild(el); };
    ans_ende();
    // Inhalte werden neu gezeichnet: Signatur danach wieder ans Ende setzen.
    new MutationObserver(ans_ende).observe(box, { childList: true });
  });
})();
