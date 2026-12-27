const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('Modellname ist in Signatur, Über-Fenster und Copyright gleich', () => {
  const modell = (datei) => {
    const text = fs.readFileSync(path.join(__dirname, '..', datei), 'utf8');
    const treffer = text.match(/erstellt mit (Claude [A-Za-z]+ [0-9.]*[0-9])/);
    assert.ok(treffer, `Kein Modellname in ${datei}`);
    return treffer[1];
  };
  const erwartet = modell('renderer/signatur.js');
  assert.strictEqual(modell('main.js'), erwartet);
  assert.strictEqual(modell('package.json'), erwartet);
});
