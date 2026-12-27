# Hinweise für Claude

## Modellname in der Signatur
Die Signatur nennt immer das Sprachmodell, mit dem zuletzt am Programm gearbeitet wurde (Wunsch Felix).
Bei jeder Änderung am Programm prüfen, ob dort dein eigenes Modell steht (lesbarer Name, z. B. „Claude Opus 5.6“), und es sonst im selben PR an allen drei Stellen anpassen:

- `renderer/signatur.js` (Signatur am Seitenende)
- `main.js` (`setAboutPanelOptions`, „Über“-Fenster)
- `package.json` (`build.copyright`)

`test/signatur.test.js` schlägt fehl, wenn die drei Stellen voneinander abweichen.

## Änderungen
Immer als PR auf den Standard-Branch, nie direkt pushen. Version in `package.json` höchstens einmal pro PR erhöhen.
