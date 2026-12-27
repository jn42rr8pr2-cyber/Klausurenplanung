# Klausurenplanung

Desktop-Programm (Windows, später Mac) zur Planung von Klausuren im Schulhalbjahr.

- Jahrgänge mit Oberstufenprofilen, Fächer, Kurse (Lehrkraft, Profile, Unterrichtsstunden, Anzahl/Dauer 2–6 Std., Lage früh/spät, Priorität)
- Regeln: max. Klausuren je Schüler/in pro Woche und Tag, Mindestabstand je Fach/Kurs
- Sperrtermine: Ferien per CSV (`von;bis;Bezeichnung`), Blocktermine von Hand, optional nur für einzelne Jahrgänge
- Kurse aus WebUntis-Unterrichtsexport (Fach, Lehrkraft, Profile aus Klassen wie „11 BI“)
- Kurslisten aus Excel (ein Tabellenblatt je Kurs)
- Alle Importe/Exporte im Reiter „Import / Export“ (GPU001.TXT legt Kurse direkt an) (`Kurs;Nachname;Vorname;Profil`) – verhindert Überschneidungen bei gemeinsamen Schülern
- Stundenplan per Untis GPU001.TXT (Kurs = Jahrgang + Fach-Spalte, z. B. „11 MA1“; Sek I = Fach + Klasse), Untis-XML oder von Hand („Mo 1-2, Do 3“)
- Klausurenanzahl Jg. 11–13 nach Oberstufen-Vorgabe (Fach, Profil, eA/gA, Halbjahr; src/vorgabe.js)
- Gleiche Fächer eines Jahrgangs mit parallelem Unterricht werden gekoppelt (nur wenn alle Klausurstunden parallel liegen; abschaltbar)
- Automatischer Verteilungsvorschlag, danach Verschieben per Ziehen; Konflikte werden je Schüler/in gezählt, doppelt belegte Lehrkräfte und Räume gemeldet
- Rückgängig/Wiederholen (Strg+Z / Strg+Y), Sicherungsstände der letzten 10 Programmstarte
- PDF-Export (Wochenübersicht + Terminliste je Jahrgang)
- Untis-Export GPU017.TXT (Name; ID; Text; Datum; von; bis; Kurse; Unterrichtsnummern; Schüler; Aufsicht; Räume)

Installer: GitHub → Actions → „Installer bauen“ → Run workflow. Windows und Mac werden getrennt gebaut und freigegeben, die .exe erscheint also auch ohne Mac-Installer unter Releases. Fehlende Installer baut GitHub etwa alle 30 Minuten von selbst nach (`nachbauen.yml`), veröffentlicht wird weiterhin erst nach Freigabe.

Entwicklung: `npm install`, `npm start`, `npm test`, `npm run test:ui` (Oberfläche, braucht Chrome). Beides läuft auch bei jedem Pull Request.

## Datenschutz und Sicherheit

- Das Programm arbeitet nur lokal und baut keine Internetverbindung auf.
- Der automatisch gesicherte Plan liegt verschlüsselt im Benutzerprofil (`plan.enc`, Windows: DPAPI, macOS: Schlüsselbund). Das schützt vor anderen Benutzerkonten und vor dem Auslesen der Festplatte, nicht vor Programmen, die unter dem eigenen Konto laufen. Eine alte unverschlüsselte `plan.json` wird beim ersten Speichern ersetzt.
- `plan.enc` ist an Gerät und Benutzerkonto gebunden. Für Sicherungen und Umzüge „Speichern …“ nutzen.
- Ist die Verschlüsselung nicht verfügbar oder `plan.enc` nicht lesbar (z. B. nach einem Update der unsignierten Mac-App), speichert das Programm nicht automatisch, überschreibt nichts und zeigt oben eine Warnung. Beim Weiterarbeiten wird eine unlesbare `plan.enc` nur umbenannt.
- Sicherungsstände liegen ebenfalls verschlüsselt im Benutzerprofil (`sicherungen/`).
- Importdateien sind auf 20 MB begrenzt.
- Mit „Speichern …“ exportierte `.klausurplan.json`-Dateien sind **nicht** verschlüsselt: nur auf dienstlichen, geschützten Laufwerken ablegen.
- „Alles löschen“ (Reiter Import / Export) entfernt alle Daten samt Sicherungsständen, z. B. zum Halbjahresende.
- Installer werden nur manuell gebaut (Actions → „Installer bauen“ → Run workflow) und erst nach Freigabe in der Umgebung `release` veröffentlicht. Jedes Release enthält SHA-256-Prüfsummen (`*.sha256`). Prüfen unter Windows: `certutil -hashfile <Datei> SHA256`, macOS: `shasum -a 256 <Datei>`.

## Lizenz

MIT, © 2026 Felix Bartels (siehe LICENSE).
