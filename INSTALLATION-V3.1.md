# NIO V3.1 – zwei Windows-11-PCs, ein Installationsskript

**Basis:** NIO V3.0.3, Commit `93b1517fa0c546cf3d78094d376d703ee06e9ce5`. Der separate Entwicklungszweig `nio-v3.1-dev` bleibt von `main`, GitHub Pages und dem optionalen WLAN-Test getrennt.

## Start

1. Prüfe, dass auf beiden PCs das **gleiche private** OneDrive-Konto eingerichtet ist. Der NIO-Ordner darf nicht freigegeben sein. Die Synchronisierung funktioniert mit dem vorhandenen Speicherplatz; dafür sind keine zusätzliche Lizenz, keine App-Registrierung und kein API-Schlüssel erforderlich.
2. Führe auf beiden PCs dieselbe Datei **Nio-V3.1-Installieren.cmd** aus. Lasse vorhandene NIO-/Edge-Daten und den DesktopKumpel installiert. Zum späteren Öffnen gibt es „NIO starten (lokal)“ auf dem Desktop oder im Startmenü (wenn der Desktop über OneDrive synchronisiert wird). Verwende für die Übernahme das bisherige Edge-Profil mit `http://localhost:8770`. Edge trennt Browserprofile und Adressen (auch `127.0.0.1` von `localhost`).
3. Im NIO-Fenster unter **Erinnerungsbaum** steht, ob der private OneDrive-Ordner erkannt und lokal beschrieben wird. Schreibe auf PC A einen unpersönlichen Teststern, warte auf den OneDrive-Abgleich und öffne NIO auf PC B. Bei Bedarf dort den NIO-Ordner im Explorer als „Immer auf diesem Gerät behalten“ markieren. NIO erkennt die Ablage im Ordner, nicht den abgeschlossenen Cloud-Upload.

Node.js (ab Version 22) und Ollama aus dem bisherigen funktionierenden Stand werden weiterverwendet. Ohne OneDrive läuft NIO lokal weiter. Der lokale Chat über Ollama bleibt kostenlos; die bereits vorhandenen optionalen Online-Sprachfunktionen behalten ihre bisherigen Einstellungen. Der Installer bestellt nichts und installiert keine kostenpflichtigen Dienste.

## Was wird synchronisiert?

- Nur gespeicherte Erinnerungssterne, Gesprächspaare und ihre Löschmarkierungen. Keine Browserdaten, Schlüssel, Azure-Konfiguration, Prompts aus Dateien oder Programmdateien. Der OneDrive-Ordner `NIO-Daten` enthält **lesbaren Text**, nicht zusätzlich anwendungsseitig verschlüsselt.
- Jede Änderung ist eine separate, unveränderliche Datei. Gleichzeitige Ergänzungen auf beiden PCs bleiben erhalten. „Gespräch vergessen“ entfernt die diesem Fenster bekannten Gesprächseinträge, aber keine parallel anderswo hinzugefügten Einträge. Die Browseransicht zeigt wie zuvor die letzten 20 Nachrichten; V3.1 kappt das gespeicherte Journal nicht an dieser Grenze.
- Die alte V3.0.3-Historie und die Sterne werden im selben Edge-Profil beim ersten Öffnen übernommen. Übereinstimmende alte Einträge werden zusammengeführt. Die alten Browserdaten bleiben für die Rückkehr zur vorherigen Version bestehen. Ältere, bereits in V3.0.3 verworfene Nachrichten kann die Migration nicht wiederherstellen.
- Auch ohne erreichbaren OneDrive-Ordner speichert NIO lokal und gleicht später erneut ab. Änderungen bei nicht erreichbarem NIO-Datenspeicher bleiben bei bestehendem Browsercache dort vorgemerkt. Bei einem Fehler zeigt NIO einen Hinweis, statt Erfolg vorzutäuschen.

## Sicherung und Wiederherstellung

Die lokale Kopie und bis zu 14 Tagesstände liegen standardmäßig in `%LOCALAPPDATA%\NIO\data`, die Tagesstände im Unterordner `Sicherungen`. Lokale Sicherungen sind nicht Teil der OneDrive-Ablage. Zur Wiederherstellung mit beendetem NIO `node nio-sync.js --restore "PFAD_ZUR_SICHERUNG.json"` im Programmordner ausführen. Die Sicherung wird hinzugefügt, vorhandene Neuerungen und Löschmarkierungen werden nicht ausgehebelt. Für eine rein lokale Wiederherstellung ohne OneDrive zuerst den OneDrive-Abgleich für den Test vom aktiven Konto trennen oder ein bewusst isoliertes Testprofil verwenden. Eine Löschmarkierung blendet Daten auf den Geräten aus; sie löscht sie nicht physisch aus dem Journal, Sicherungsdateien oder dem OneDrive-Versionsverlauf.

## Versionswechsel

Ein Versionswechsel erfolgt ausschließlich durch erneutes Ausführen eines ausdrücklich gewählten Installationspakets. Synchronisierte Daten dürfen keine Programmaktualisierung auslösen. Keine automatische Aktualisierung von `main`, kein Merge und kein automatischer Bezug ausführbarer Dateien.

Der Doppelklick prüft Dateien und startet die neue Version zunächst isoliert. Eine vorhandene, eindeutig erkannte NIO-Installation bleibt erhalten. Der normale Installationspfad ist `%LOCALAPPDATA%\NIO\app`. In der Eingabeaufforderung prüft `Nio-V3.1-Installieren.cmd -Pruefen` das Paket ohne Installation. `Nio-V3.1-Installieren.cmd -Zurueck` aktiviert die zuvor erkannte Version, sofern vorhanden. Das schaltet Programmdateien um, nicht Gesprächs- und Erinnerungsdaten. V3.0.3 kann das neue Journal nicht lesen.

## Ausgabe 3.1.1 (05.12.2026) – NIO-Symbol

Die Verknüpfung „NIO starten (lokal)“ zeigte in 3.1.0 das PowerShell-Symbol, weil sie auf `powershell.exe` zeigt und kein eigenes Symbol gesetzt war. Ab 3.1.1 liegt das NIO-Symbol (`nio.ico`, aus `icon-512.png` erzeugt, 16–256 px) fest im Paket. Der Installer legt es als `%LOCALAPPDATA%\NIO\app\nio.ico` ab und setzt es für die Desktop- bzw. Startmenü-Verknüpfung und den Autostart. Auf beiden PCs einfach die neue `Nio-V3.1-Installieren.cmd` per Doppelklick ausführen; 3.1.0 bleibt als Rückkehrversion erhalten. Daten bleiben unverändert. Falls Windows noch das alte Symbol zeigt: einmal abmelden und wieder anmelden (Symbol-Cache).
