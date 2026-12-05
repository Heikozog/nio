# NIO V3.1 – Beyond the Visible

Separater Windows-11-Entwicklungsstand auf Basis von **V3.0.3** (`93b1517`). Der lokale Chat läuft wie bisher über Ollama. NIO speichert Erinnerungssterne und Gesprächsverläufe lokal und gleicht sie über den vorhandenen **privaten** OneDrive-Ordner zwischen zwei PCs ab.

- [Windows-Installationsskript](Nio-V3.1-Installieren.cmd)
- [Installation, Migration und Wiederherstellung](INSTALLATION-V3.1.md)
- [Prüfprotokoll](TESTS-V3.1.md)
- `npm`-Installation für NIO selbst ist nicht nötig. Journallogik prüfen: `node --test test/sync.test.js`.
- Nur das geprüfte, eigenständige Windows-Installationsskript ausführen. Keine Veröffentlichung des Entwicklungszweigs über GitHub Pages. Keine persönlichen Daten, Schlüssel oder Sicherungen in Git speichern.
