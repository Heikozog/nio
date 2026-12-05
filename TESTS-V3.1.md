# NIO V3.1 – Prüfprotokoll

**Basis:** GitHub NIO V3.0.3, `93b1517fa0c546cf3d78094d376d703ee06e9ce5`. Testdaten sind vollständig synthetisch. Stand: 05.12.2026.

| Prüfung | Beobachtung |
|---|---|
| Zwei getrennte Geräte-Datenordner, gemeinsame Ordner-Simulation | Beide behalten ihre lokalen Änderungen, wenn der freigegebene Ordner fehlt. Nach Rückkehr sehen beide alle neuen Sterne und Gespräche. |
| Gleichzeitige Ergänzung und „Gespräch vergessen“ | Die beobachteten Einträge werden entfernt. Eine parallele, nicht beobachtete Ergänzung bleibt; verspätete Kopien entfernter Einträge tauchen nicht wieder auf. |
| Altbestand V3.0.3 | In zwei simulierten Profilen zusammengeführt, erneuter Import macht keine zusätzlichen Kopien. Absichtlich doppelt gespeicherter Alttext eines Profils bleibt mehrfach erhalten. |
| Konfliktdatei und beschädigte Datei | Gültige Kopie mit Konfliktsuffix eingelesen. Ungültige Datei bleibt unverändert und löst Warnung aus. |
| Lokaler Tagesstand und Wiederherstellung | Tagesstand enthält spätere Änderungen des gleichen Tages. Wiederherstellung in getrenntem lokalem Profil geprüft; ungültige Sicherung vor der Übernahme abgelehnt. |
| Browser-Integration | Zwei isolierte Chromium-Profile mit separaten NIO-Servern. Übernahme aus echtem Browser-Speicher, neuen Stern speichern, Ollama-Testantwort im Verlauf, Abgleich an zweites Profil und Löschmarkierung zurück an erstes Profil geprüft. Keine JS-Seitenfehler. |
| Lokale API | Ohne den erwarteten Header und bei fremder Herkunft abgewiesen; Schreibzugriff ohne korrekte Herkunft abgewiesen. Journalmodul wird nicht über HTTP ausgeliefert. |

Reproduktion: `node --test test/sync.test.js` auf Node 24 (6 Tests). Mit Testabhängigkeit Playwright, Chromium und freiem lokalem Port 11434 zusätzlich `NIO_CHROMIUM=/pfad/zu/chromium node --test test/browser.test.js` (1 End-to-End-Test; Ollama-Stub, keine echten Sprach-/Cloudaufrufe).

Nicht geprüft: ein echter Upload/Download im privaten OneDrive-Konto zwischen den beiden konkreten Windows-11-PCs, der auf den Geräten vorhandene Ollama-Modellstand und das Mikrofon. Ein gemeinsamer Ordner im Test ist kein Nachweis für die Cloud-Synchronisation.

## Windows-Installationspaket

Mit PowerShell 7 auf Linux geprüft: derselbe eingebettete Bootstrap wie in der CMD-Datei, alle zehn Laufzeitdateien (ab 3.1.1 mit `nio.ico`) bytegenau per SHA-256, JavaScript-Syntax, Start eines isolierten NIO-Servers auf einem freien Loopback-Port, Ablehnung eines mutwillig beschädigten Pakets und der Wechsel/Rückwechsel des Versionszeigers. Bestehende Testdaten blieben unberührt. Bauen: `node installer/build-installer.cjs`; prüfen: `PWSH=/pfad/zu/pwsh node installer/test-installer.cjs`.

Nicht ausgeführt: Doppelklick im Windows-11-Explorer, Aktualisierung echter Windows-Verknüpfungen und Wechsel eines bereits laufenden NIO-Servers auf einem der beiden Ziel-PCs.

Zusätzlich wurde mit isolierten Windows-Systemattrappen getestet: Versionswechsel erfolgreich; bei einem simulierten Fehler beim Anlegen der Verknüpfung wurden der alte Startzustand, die Zeiger und Verknüpfungen wiederhergestellt; ausdrücklicher Rückwechsel erfolgreich. Das ersetzt keinen Test der echten Windows-Aufrufe.

SHA-256 des Windows-Skripts (Ausgabe 3.1.1): `94c63c9c91c7890c625a19f38be73062b2408b5813ab0d2de63a0d0e57d59905`.
