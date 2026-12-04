// NIO V3.0 – lokaler Server fuer Windows (nur dieser PC)
// Liefert Nio unter http://localhost:8770 aus und reicht Fragen an Ollama weiter.
// Bindet ausschliesslich an 127.0.0.1 – nichts wird im Netzwerk freigegeben.
// Keine Zusatzpakete, kein API-Schluessel, keine Cloud.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.NIO_PORT) || 8770;
const OLLAMA = { host: '127.0.0.1', port: 11434 };
// Bevorzugt das Modell ohne Denkmodus; sonst qwen3:4b (Denkteil wird abgeschnitten)
const MODELLE = (process.env.NIO_MODELL ? [process.env.NIO_MODELL] : []).concat(['qwen3:4b-instruct', 'qwen3:4b-instruct-2507', 'qwen3:4b']);
const VERLAUF_MAX = 12;          // letzte Nachrichten, die Nio mitbekommt
const ZEIT_MAX_MS = 180000;      // CPU-Antworten koennen dauern
const DIR = __dirname;

// Nur diese Dateien werden ausgeliefert
const DATEIEN = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8']
};

const ERLAUBTE_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

function persona() {
  try { return fs.readFileSync(path.join(DIR, 'nio-persona.md'), 'utf8').trim(); }
  catch { return 'Du bist Nio, ein ruhiger, neugieriger Sternenbegleiter. Antworte auf Deutsch.'; }
}

function senden(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function ollama(methode, pfad, daten, zeit) {
  return new Promise((ok, fehler) => {
    const body = daten ? Buffer.from(JSON.stringify(daten)) : null;
    const req = http.request({
      ...OLLAMA, method: methode, path: pfad,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}
    }, (r) => {
      const teile = [];
      r.on('data', (d) => teile.push(d));
      r.on('end', () => {
        const text = Buffer.concat(teile).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* bleibt null */ }
        ok({ status: r.statusCode, json, text });
      });
    });
    req.setTimeout(zeit, () => req.destroy(new Error('Zeitueberschreitung')));
    req.on('error', fehler);
    if (body) req.write(body);
    req.end();
  });
}

function bodyLesen(req, max = 200000) {
  return new Promise((ok, fehler) => {
    let n = 0; const teile = [];
    req.on('data', (d) => { n += d.length; if (n > max) { fehler(new Error('zu gross')); req.destroy(); } else teile.push(d); });
    req.on('end', () => ok(Buffer.concat(teile).toString('utf8')));
    req.on('error', fehler);
  });
}

function sauber(text) {
  let t = String(text || '');
  // Denkteil entfernen – auch wenn nur das schliessende </think> kommt
  const ende = t.toLowerCase().lastIndexOf('</think>');
  if (ende >= 0) t = t.slice(ende + 8);
  return t.replace(/<\/?think>/gi, '').trim();
}

async function modellWaehlen() {
  const r = await ollama('GET', '/api/tags', null, 4000);
  const namen = (r.json && Array.isArray(r.json.models)) ? r.json.models.map((m) => m.name) : [];
  const da = (n) => namen.includes(n) || namen.includes(n + ':latest');
  return MODELLE.find(da) || null;
}

function nachrichtenPruefen(liste) {
  if (!Array.isArray(liste)) return [];
  return liste
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-VERLAUF_MAX);
}

async function status(res) {
  try {
    const m = await modellWaehlen();
    senden(res, 200, { ollama: true, modell: m || MODELLE[MODELLE.length - 1], modellDa: !!m });
  } catch {
    senden(res, 200, { ollama: false, modell: MODELLE[MODELLE.length - 1], modellDa: false });
  }
}

async function chat(req, res) {
  let eingabe;
  try { eingabe = JSON.parse(await bodyLesen(req)); }
  catch { return senden(res, 400, { fehler: 'Ungültige Anfrage.' }); }

  const verlauf = nachrichtenPruefen(eingabe.messages);
  if (!verlauf.length || verlauf[verlauf.length - 1].role !== 'user') {
    return senden(res, 400, { fehler: 'Keine Frage übermittelt.' });
  }

  let system = persona();
  const sterne = Array.isArray(eingabe.erinnerungen) ? eingabe.erinnerungen.filter((s) => typeof s === 'string').slice(-10) : [];
  if (sterne.length) system += '\n\nGemeinsame Erinnerungen (vom Nutzer gespeichert):\n- ' + sterne.map((s) => s.slice(0, 200)).join('\n- ');
  const jetzt = new Date();
  system += `\n\nHeute ist ${jetzt.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.`;

  let MODELL;
  try { MODELL = await modellWaehlen(); } catch { return senden(res, 503, { fehler: 'Keine Verbindung zu Ollama.' }); }
  if (!MODELL) return senden(res, 502, { fehler: 'Kein passendes Modell in Ollama gefunden (qwen3:4b).' });
  const denktImmer = !/instruct/i.test(MODELL);

  try {
    const r = await ollama('POST', '/api/chat', {
      model: MODELL,
      stream: false,
      think: false,
      keep_alive: '30m',
      options: denktImmer ? { temperature: 0.7, num_ctx: 4096 } : { temperature: 0.7, num_ctx: 4096, num_predict: 400 },
      messages: [{ role: 'system', content: system }, ...verlauf]
    }, ZEIT_MAX_MS);

    if (r.status !== 200 || !r.json) {
      const grund = (r.json && r.json.error) || r.text.slice(0, 200);
      const modellFehlt = /not found|pull/i.test(grund);
      return senden(res, 502, { fehler: modellFehlt ? `Das Modell ${MODELL} ist in Ollama nicht vorhanden.` : 'Ollama hat einen Fehler gemeldet.', detail: grund });
    }
    const antwort = sauber(r.json.message && r.json.message.content);
    if (!antwort) return senden(res, 502, { fehler: 'Ollama hat eine leere Antwort geliefert.' });
    senden(res, 200, { antwort, modell: MODELL });
  } catch (e) {
    const zeit = /Zeitueberschreitung/.test(e.message);
    senden(res, 503, { fehler: zeit ? 'Ollama hat zu lange gebraucht.' : 'Keine Verbindung zu Ollama.' });
  }
}

const server = http.createServer((req, res) => {
  // Schutz: nur Aufrufe ueber localhost (gegen DNS-Rebinding und fremde Seiten)
  if (!ERLAUBTE_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    res.writeHead(403); return res.end('Nur lokal erreichbar.');
  }
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/api/status' && req.method === 'GET') return status(res);
  if (url.pathname === '/api/chat') {
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    const herkunft = req.headers.origin;
    if (herkunft && !['http://localhost:' + PORT, 'http://127.0.0.1:' + PORT].includes(herkunft)) {
      res.writeHead(403); return res.end('Fremde Herkunft.');
    }
    return chat(req, res);
  }

  const eintrag = DATEIEN[url.pathname];
  if (!eintrag || req.method !== 'GET') { res.writeHead(404); return res.end('Nicht gefunden.'); }
  fs.readFile(path.join(DIR, eintrag[0]), (err, inhalt) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden.'); }
    res.writeHead(200, { 'Content-Type': eintrag[1], 'Cache-Control': 'no-cache' });
    res.end(inhalt);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.log(`NIO laeuft bereits auf http://localhost:${PORT}`);
  else console.error('NIO-Server-Fehler:', e.message);
  process.exit(e.code === 'EADDRINUSE' ? 0 : 1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`NIO V3.0 laeuft lokal: http://localhost:${PORT}  (Ollama ${OLLAMA.host}:${OLLAMA.port}, Modell: ${MODELLE.join(' oder ')})`);
  console.log('Dieses Fenster offen lassen. Beenden: Fenster schliessen oder Nio-Beenden.bat');
});
