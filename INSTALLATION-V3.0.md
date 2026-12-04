# NIO V3.0 – Installation unter Windows 11 (lokale KI)

Stand: 04.12.2026 · Android-Anbindung zurückgestellt.

**Prinzip:** `Nio-Starten.bat` startet einen kleinen lokalen Server (`nio-server.js`, nur 127.0.0.1:8770). Er zeigt Nio an und reicht Fragen an Ollama (127.0.0.1:11434, Modell `qwen3:4b`) weiter. Es gibt keine Cloud, keinen API-Schlüssel, kein Abo, und Ollama wird nicht im Netzwerk freigegeben.

## Funktionskette

| Glied | Was passiert | Geprüft |
|---|---|---|
| 1. Starter | `Nio-Starten.bat` prüft Node, Ollama und OLLAMA_HOST, startet Ollama und den Nio-Server und öffnet Edge als App-Fenster | Ablauf geschrieben, am PC noch testen |
| 2. Nio-Server | liefert nur die Nio-Dateien aus und lehnt fremde Hosts und Seiten ab | getestet (403 bei fremdem Host/Herkunft) |
| 3. Status | Anzeige „KI: verbunden · lokal · qwen3:4b“ in Grün, sonst Rot mit Hinweis | getestet |
| 4. Frage | per Tastatur oder 🎙 Zuhören (Windows-/Browser-Spracherkennung) | Tastatur getestet, Mikrofon am PC testen |
| 5. KI | `/api/chat` mit `stream:false`, `think:false`, Systemprompt aus `nio-persona.md` + Verlauf (letzte 12) + Erinnerungssterne | mit Ollama-Simulation getestet |
| 6. Antwort | Text erscheint, Nio spricht automatisch vor (Stimmung „Sprechen“), danach „Stille“ | getestet |
| 7. Gedächtnis | Verlauf bleibt im Browser (`nio-chat`), „Gespräch vergessen“ löscht ihn | getestet |
| 8. Ohne Verbindung | ehrliche Meldung statt erfundener Antwort | getestet |

## Schritt für Schritt (PC, ca. 10 Min.)

1. **PC – Node.js prüfen:** Windows-Taste → `cmd` → Enter → `node -v` eingeben.
   - ✅ Prüfpunkt: Es erscheint eine Versionsnummer (z. B. `v22…`). Node ist durch den DesktopKumpel schon da.
   - Fehlt es: `winget install OpenJS.NodeJS.LTS`, danach das Fenster neu öffnen.
2. **PC – Ollama und Modell prüfen:** im selben Fenster `ollama list`.
   - ✅ Prüfpunkt: In der Liste steht `qwen3:4b`.
   - Fehlt es: `ollama pull qwen3:4b` (ca. 2,5 GB).
   - Ollama-Version mindestens 0.9 (wegen `think:false`): `ollama -v`.
3. **PC – Nio-Ordner anlegen:** ZIP `NIO_V3.0.zip` entpacken nach `C:\Tools\NIO`.
   - ✅ Prüfpunkt: In `C:\Tools\NIO` liegen direkt `Nio-Starten.bat`, `nio-server.js` und `index.html`.
4. **PC – Starten:** Doppelklick auf `Nio-Starten.bat`.
   - ✅ Prüfpunkt: Ein schwarzes Fenster meldet „Ollama läuft (nur lokal)“ und „Nio-Server läuft“. Danach öffnet sich Nio als eigenes Edge-Fenster, unter dem Himmel steht in Grün **„KI: verbunden · lokal · qwen3:4b“**.
5. **PC – Erste Frage tippen:** z. B. „Wer bist du?“ → Enter.
   - ✅ Prüfpunkt: Status „Nio denkt nach … x s“, danach erscheint die Antwort und Nio liest sie vor. Die erste Antwort kann 10–60 s dauern, weil das Modell erst geladen wird.
6. **PC – Mikrofon:** auf **🎙 Zuhören** klicken → Edge fragt nach dem Mikrofon → **Zulassen**.
   - ✅ Prüfpunkt: Nach dem Sprechen steht die Frage im Feld, Nio antwortet und spricht.
7. **PC – Verknüpfung:** Rechtsklick auf `Nio-Starten.bat` → **Weitere Optionen anzeigen** → **Senden an** → **Desktop (Verknüpfung erstellen)**.
8. **Beenden:** Nio-Fenster schließen und `Nio-Beenden.bat` ausführen (stoppt nur den Nio-Server, Ollama läuft weiter).

## Ergänzungen V3.0.3

- **Stimme Florian:** Der Nio-Server nutzt den vorhandenen Azure-Zugang des DesktopKumpels. Er sucht `geheim.json` zuerst in `C:\Tools\NIO`, dann unter `C:\Tools\DesktopKumpel\…\App`. Der Schlüssel bleibt im Server-Prozess, der Browser bekommt nur die fertige Tonspur. Kostenlos im Tarif F0, läuft aber über die Microsoft-Cloud (Entscheidung Heiko, 04.12.2026). Ohne Zugang oder bei einem Fehler spricht Nio automatisch mit der Windows-Stimme. Die Statuszeile zeigt, welche Stimme aktiv ist.
- **Installierte App:** Die Edge-App öffnet `http://localhost:8770` und braucht dafür den laufenden Nio-Server. `Nio-Autostart-ein.bat` startet ihn unsichtbar bei jeder Anmeldung, `Nio-Autostart-aus.bat` nimmt das wieder heraus.

## Gut zu wissen

- **Modell (V3.0.2):** `qwen3:4b` ist auf manchen PCs die „Thinking“-Fassung, die trotz `think:false` immer erst einen Gedankengang schreibt. Gemessen am 04.12.2026: 1.148 Token, 78 s. Der Nio-Server schneidet diesen Denkteil ab. Schneller ist `ollama pull qwen3:4b-instruct`: Diese Fassung denkt nie, und Nio nimmt sie automatisch, sobald sie installiert ist. Ein anderes Modell lässt sich mit der Umgebungsvariable `NIO_MODELL` erzwingen.

- **Spracherkennung:** 🎙 nutzt die Erkennung von Edge (Online-Dienst von Microsoft). Wer das nicht will, tippt einfach. Eine vollständig lokale Erkennung (z. B. Whisper) wäre ein späterer Schritt.
- **Sprachausgabe:** Es wird eine deutsche Windows-Stimme genutzt. Sie läuft lokal, braucht keinen Schlüssel und verursacht keine Kosten.
- **Persönlichkeit ändern:** `nio-persona.md` mit dem Editor bearbeiten, dann Nio neu laden (F5). Den Server muss man dafür nicht neu starten.
- **Netzwerk:** Die Umgebungsvariable `OLLAMA_HOST` nicht setzen. Der Starter warnt, falls sie auf `0.0.0.0` steht.
- **GitHub-Pages-Fassung** (heikozog.github.io/nio): Sie hat keine KI und zeigt einen ehrlichen Hinweis, dass Nio am PC gestartet werden muss.
- **Sicherung V2.7.1:** Ordner `versionen/V2.7.1/`.
